import express from 'express';
import multer from 'multer';
import mammoth from 'mammoth';
import { extractText, getDocumentProxy } from 'unpdf';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openDb } from './db.js';
import { createAuth, loadSecret } from './auth.js';
import { bad, limit } from './http.js';
import { razorpay } from './payments.js';
import { smtp } from './mail.js';
import { googleSignIn } from './google.js';
import { polly } from './polly.js';
import { billingRoutes, PRICE_PAISE } from './routes/billing.js';
import { studyRoutes } from './routes/study.js';
import { mockRoutes } from './routes/mocks.js';
import { mentorRoutes } from './routes/mentors.js';
import { demoRoutes } from './routes/demo.js';
import { adminRoutes } from './routes/admin.js';
import { aiEnabled, explainTopics, extractTopics } from './ai.js';
import { buildPlan, fromMin, rankTopics, reschedule, toMin, MAX_DAYS } from './scheduler.js';

const TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const validTime = (s) => TIME.test(s ?? '') && !Number.isNaN(toMin(s));
// Study and break minutes a student can choose.
const PACES = { '45/10': [45, 10], '25/5': [25, 5], '50/10': [50, 10] };

// Checks the interview time and study hours, and returns the hours as a number.
function checkSchedule(b) {
  const hours = Number(b.hoursPerDay);
  if (!validTime(b.interviewAt) || !validTime(b.now)) throw bad('Choose the interview date and time');
  const gap = toMin(b.interviewAt) - toMin(b.now);
  if (gap <= 0) throw bad('The interview time must be in the future');
  if (gap > MAX_DAYS * 24 * 60) throw bad(`Choose a date within ${MAX_DAYS} days`);
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(b.dailyStart ?? '')) throw bad('Choose your daily start time');
  if (!(hours >= 0.5 && hours <= 12)) throw bad('Free hours must be between 0.5 and 12');
  return hours;
}

async function readResume(file) {
  const name = file.originalname.toLowerCase();
  if (!/\.(pdf|docx|txt)$/.test(name)) throw bad('Upload a PDF, DOCX or TXT file');
  try {
    if (name.endsWith('.pdf')) {
      const pdf = await getDocumentProxy(new Uint8Array(file.buffer));
      // Page by page keeps line breaks, which the basic-mode parser needs.
      const { text } = await extractText(pdf, { mergePages: false });
      return text.join('\n');
    }
    if (name.endsWith('.docx')) return (await mammoth.extractRawText({ buffer: file.buffer })).value;
    return file.buffer.toString('utf8');
  } catch {
    throw bad('Could not read that file. Paste the resume text instead.');
  }
}

export function createApp({ dbFile = 'rescue.db', paywall = process.env.PAYWALL !== '0', payments = razorpay(),
  freeTesting = process.env.FREE_TESTING ? process.env.FREE_TESTING === '1' : process.env.NODE_ENV !== 'production',
  mailer = smtp(), google = googleSignIn(), speak = polly(), devCodes = !mailer && process.env.NODE_ENV !== 'production' } = {}) {
  const db = openDb(dbFile);
  const app = express();
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 3 * 1024 * 1024 } });
  app.disable('x-powered-by');
  // Behind the HTTPS proxy on the same server, rate limits still need each visitor's own address.
  app.set('trust proxy', 'loopback');
  app.use((req, res, next) => {
    res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', // Google's sign-in button needs to see which site it is on.
      'Referrer-Policy': process.env.NODE_ENV === 'production' ? 'strict-origin-when-cross-origin' : 'no-referrer-when-downgrade' });
    next();
  });
  app.use(express.json({ limit: '200kb' }));
  const auth = createAuth(db, loadSecret(dbFile), { mailer, google, devCodes });
  const user = auth.requireUser;
  const admin = auth.requireAdmin;
  app.use('/api/auth', auth.router);
  const costly = limit(20, 60 * 60 * 1000, (req) => req.userId);

  app.get('/api/auth/me', auth.requireLogin, (req, res) => {
    res.json({ ...auth.me(req.user), ai: aiEnabled(), paywall, payments: Boolean(payments), testPayments: Boolean(payments?.keyId?.startsWith('rzp_test_')), freeTesting, price: PRICE_PAISE / 100 });
  });
  app.delete('/api/me', auth.requireLogin, (req, res) => {
    db.prepare("UPDATE mentors SET active = 0, name = 'Former interviewer', about = '', email = '', link = '' WHERE email = ?").run(req.user.email);
    db.prepare('DELETE FROM users WHERE id = ?').run(req.userId);
    auth.clear(res);
    res.json({ ok: true });
  });

  const own = (req) => {
    const row = db.prepare('SELECT * FROM interviews WHERE id = ? AND user_id = ?').get(Number(req.params.id), req.userId);
    if (!row) throw bad('Not found', 404);
    return row;
  };
  const getBlocks = (id) =>
    db.prepare('SELECT id, start, "end", kind, topic_id AS topicId, status FROM blocks WHERE interview_id = ? ORDER BY start').all(id);
  const unlocked = (row) => !paywall || Boolean(row.paid);
  // Free plans show key points only; full answers come with the unlock.
  const visible = (row) => JSON.parse(row.topics).map((t) =>
    (unlocked(row) || !t.notes ? t : { ...t, notes: { keyPoints: t.notes.keyPoints, sampleAnswer: '', followUps: [] } }));
  const view = (row) => ({
    id: row.id, title: row.title, interviewAt: row.interview_at, mode: row.mode, built: Boolean(row.built),
    locked: !unlocked(row), topics: visible(row), skipped: JSON.parse(row.skipped), partial: JSON.parse(row.partial),
    blocks: getBlocks(row.id), pace: `${row.study_min}/${row.break_min}`,
  });

  const insertBlock = db.prepare('INSERT INTO blocks (interview_id, start, "end", kind, topic_id, status) VALUES (?,?,?,?,?,?)');
  // Plans the time that is left. Done, missed and running blocks stay as they are.
  const planFrom = (row, topics, from) => {
    const done = new Map();
    for (const b of getBlocks(row.id)) {
      if ((b.status === 'done' || b.status === 'active') && b.kind === 'study') done.set(b.topicId, (done.get(b.topicId) ?? 0) + 1);
    }
    return buildPlan({
      now: from, interviewAt: row.interview_at, dailyStart: row.daily_start, hoursPerDay: row.hours,
      studyMin: row.study_min, breakMin: row.break_min, topics, done,
    });
  };
  const savePlan = (row, plan) => {
    db.prepare("DELETE FROM blocks WHERE interview_id = ? AND status = 'pending'").run(row.id);
    for (const b of plan.blocks) insertBlock.run(row.id, b.start, b.end, b.kind, b.topicId, b.status);
    db.prepare('UPDATE interviews SET skipped = ?, partial = ? WHERE id = ?')
      .run(JSON.stringify(plan.skipped), JSON.stringify(plan.partial), row.id);
  };
  // Where the next block may begin: after the running block, or now, plus a break if one just ended.
  const nextStart = (row, now) => {
    const blocks = getBlocks(row.id);
    const running = blocks.find((b) => b.status === 'active');
    const lastEnd = Math.max(0, ...blocks.filter((b) => b.status === 'done').map((b) => toMin(b.end)));
    const free = running ? Math.max(toMin(running.end), toMin(now)) + row.break_min
      : Math.max(toMin(now), lastEnd ? lastEnd + row.break_min : 0);
    return fromMin(free);
  };
  const replan = (row, now) => savePlan(row, planFrom(row, JSON.parse(row.topics), nextStart(row, now)));

  app.get('/api/interviews', user, (req, res) => {
    res.json(db.prepare('SELECT id, title, interview_at AS interviewAt FROM interviews WHERE user_id = ? ORDER BY id DESC').all(req.userId));
  });
  app.get('/api/interviews/:id', user, (req, res) => res.json(view(own(req))));
  app.delete('/api/interviews/:id', user, (req, res) => {
    db.prepare('DELETE FROM interviews WHERE id = ?').run(own(req).id);
    res.json({ ok: true });
  });

  app.post('/api/interviews', user, costly, upload.single('resume'), async (req, res) => {
    const b = req.body ?? {};
    const hours = checkSchedule(b);
    const resume = (req.file ? await readResume(req.file) : String(b.resumeText ?? '')).trim().slice(0, 20000);
    if (resume.length < 80) throw bad('The resume looks empty. Paste its text instead.');
    const jd = String(b.jd ?? '').trim().slice(0, 8000);
    const { mode, topics } = await extractTopics(resume, jd);
    const withIds = topics.map((t, i) => ({ ...t, id: i + 1, confidence: 3, answers: [] }));
    const { lastInsertRowid } = db.prepare(
      'INSERT INTO interviews (user_id, title, resume, jd, interview_at, daily_start, hours, mode, topics) VALUES (?,?,?,?,?,?,?,?,?)',
    ).run(req.userId, String(b.title || 'My interview').slice(0, 80), resume, jd, b.interviewAt, b.dailyStart, hours, mode, JSON.stringify(withIds));
    req.params.id = lastInsertRowid;
    res.json(view(own(req)));
  });

  // Save the student's corrections, write notes for every topic, then schedule.
  app.post('/api/interviews/:id/build', user, costly, async (req, res) => {
    let row = own(req);
    const now = req.body?.now;
    const free = req.user.free_interview;
    if (!unlocked(row) && !freeTesting && free && free !== row.id) throw bad('Your free plan is used. Unlock this interview to build it.', 402);
    if (!validTime(now)) throw bad('Missing current time');
    if (req.body.schedule) {
      const s = { ...req.body.schedule, now };
      const hours = checkSchedule(s);
      db.prepare('UPDATE interviews SET interview_at = ?, daily_start = ?, hours = ? WHERE id = ?').run(s.interviewAt, s.dailyStart, hours, row.id);
      row = own(req);
    }
    const sent = Array.isArray(req.body.topics) ? req.body.topics.slice(0, 50) : [];
    const before = new Map(JSON.parse(row.topics).map((t) => [t.id, t]));
    let nextId = Math.max(0, ...before.keys());
    const topics = sent
      .filter((t) => String(t?.name ?? '').trim())
      .map((t) => {
        const old = before.get(t.id) ?? { id: ++nextId, category: 'skill', blocks: 2, questions: [], inJD: false, onResume: false };
        return {
          ...old,
          name: String(t.name).trim().slice(0, 100),
          confidence: Math.min(5, Math.max(1, Number(t.confidence) || 3)),
          answers: old.questions.map((_, i) => String(t.answers?.[i] ?? '').slice(0, 1000)),
        };
      });
    if (!topics.length) throw bad('Keep at least one topic');
    const plan = planFrom(row, topics, nextStart(row, now));
    if (!plan.blocks.length && !getBlocks(row.id).some((b) => b.status === 'done')) throw bad('No free study time is left before the interview. Change the hours or start time.');
    const notes = await explainTopics(topics, row.resume, row.jd);
    const ranked = rankTopics(topics.map((t, i) => ({ ...t, notes: notes[i] }))).map(({ order, ...t }) => t);

    savePlan(row, plan);
    db.prepare('UPDATE interviews SET topics = ?, built = 1 WHERE id = ?').run(JSON.stringify(ranked), row.id);
    if (!unlocked(row)) db.prepare('UPDATE users SET free_interview = ? WHERE id = ?').run(row.id, req.userId);
    res.json({ ...view(own(req)), ...(notes.fallback && { message: 'The AI was busy, so these are basic notes. Use "Edit topics and rebuild" later to try again.' }) });
  });

  // Change the study and break length, or just move the timetable to start from now.
  app.post('/api/interviews/:id/replan', user, (req, res) => {
    const row = own(req);
    const { pace, now } = req.body ?? {};
    if (!Object.hasOwn(PACES, pace) || !validTime(now)) throw bad('Bad request');
    if (!row.built) throw bad('Build the plan first');
    if (!unlocked(row)) throw bad('Unlock this interview to move the timetable', 402);
    const [study, rest] = PACES[pace];
    db.prepare('UPDATE interviews SET study_min = ?, break_min = ? WHERE id = ?').run(study, rest, row.id);
    replan(own(req), now);
    res.json({ ...view(own(req)), message: 'Timetable updated from now.' });
  });

  app.post('/api/interviews/:id/blocks/:blockId', user, (req, res) => {
    const row = own(req);
    const { status, now } = req.body ?? {};
    if (!['start', 'done', 'missed'].includes(status) || !validTime(now)) throw bad('Bad request');
    const blocks = getBlocks(row.id);
    const block = blocks.find((b) => b.id === Number(req.params.blockId));
    if (!block) throw bad('Not found', 404);
    if (!['pending', 'active'].includes(block.status) || (status === 'start' && block.status === 'active')) {
      throw bad('That block is already marked');
    }
    const length = toMin(block.end) - toMin(block.start);
    const setTimes = db.prepare('UPDATE blocks SET start = ?, "end" = ?, status = ? WHERE id = ?');
    let message = 'Marked done. Nice work.';
    if (status === 'start') {
      if (block.kind === 'buffer') throw bad('Catch-up time needs no start');
      if (blocks.some((b) => b.status === 'active')) throw bad('Finish the running block first');
      setTimes.run(now, fromMin(toMin(now) + length), 'active', block.id);
      if (unlocked(row)) replan(row, now);
      message = 'Started. The rest of your timetable now follows this time.';
    } else if (status === 'done') {
      // Record when it really ended, so the break and the next block follow from there.
      if (unlocked(row)) {
        const began = block.status === 'active' ? block.start : fromMin(toMin(now) - length);
        setTimes.run(began, now, 'done', block.id);
        replan(row, now);
      } else {
        db.prepare('UPDATE blocks SET status = ? WHERE id = ?').run('done', block.id);
      }
    } else if (!unlocked(row)) {
      db.prepare('UPDATE blocks SET status = ? WHERE id = ?').run('missed', block.id);
      message = 'Marked missed. Unlock this interview to reschedule automatically.';
    } else {
      const topics = JSON.parse(row.topics);
      const result = reschedule(blocks.map((b) => (b.id === block.id ? { ...b, status: 'pending' } : b)), topics, block.id, now);
      const update = db.prepare('UPDATE blocks SET kind = ?, topic_id = ?, status = ? WHERE id = ?');
      for (const b of result.blocks) update.run(b.kind, b.topicId, b.status, b.id);
      const name = (id) => topics.find((t) => t.id === id)?.name;
      const when = result.movedTo?.replace('T', ' at ');
      message = {
        noted: 'Marked missed.',
        moved: `Moved to your catch-up time on ${when}.`,
        replaced: `Moved to ${when}, replacing "${name(result.droppedTopicId)}".`,
        dropped: `No time left, so "${name(result.droppedTopicId)}" was dropped. Skim its key points if you can.`,
      }[result.outcome];
    }
    db.prepare('INSERT INTO history (block_id, status, at) VALUES (?,?,?)').run(block.id, status, now);
    res.json({ ...view(own(req)), message });
  });

  app.post('/api/interviews/:id/reports', user, limit(10, 60 * 60 * 1000, (req) => req.userId), (req, res) => {
    own(req);
    const comment = String(req.body?.comment ?? '').trim().slice(0, 500);
    if (!comment) throw bad('Tell us what is wrong');
    db.prepare('INSERT INTO reports (user_id, topic, comment, created) VALUES (?,?,?,?)')
      .run(req.userId, String(req.body?.topic ?? '').slice(0, 100), comment, Date.now());
    res.json({ ok: true });
  });

  const ctx = { db, user, admin, own, view, unlocked, payments, paywall, freeTesting, speak, mailer };
  billingRoutes(app, ctx);
  mockRoutes(app, ctx);
  studyRoutes(app, ctx);
  mentorRoutes(app, ctx);
  demoRoutes(app, ctx);
  adminRoutes(app, ctx);

  const dist = fileURLToPath(new URL('../web/dist', import.meta.url));
  if (existsSync(dist)) app.use(express.static(dist));

  app.use((err, req, res, next) => {
    const status = err.status ?? (err.code === 'LIMIT_FILE_SIZE' ? 413 : 500);
    if (status >= 500) console.error(err);
    const message = status === 413 ? 'The upload is too large (files must be under 3 MB)'
      : status >= 500 ? 'Something went wrong on our side. Please try again in a minute.' : err.message;
    res.status(status).json({ error: message });
  });
  app.locals.db = db;
  return app;
}
