import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { createApp } from '../server/app.js';
import { offlineExtract } from '../server/offline.js';
import { extractTopics } from '../server/ai.js';
import { razorpay } from '../server/payments.js';
import { localNow } from '../web/src/api.js';

delete process.env.USE_BEDROCK;
delete process.env.USE_POLLY;
delete process.env.GEMINI_API_KEY;
delete process.env.ANTHROPIC_API_KEY;
delete process.env.ANTHROPIC_AUTH_TOKEN;
delete process.env.USE_CLAUDE;
delete process.env.JWT_SECRET;

async function start(t, options = {}) {
  const sent = {};
  const mailer = { sendCode: async (to, code) => { sent[to] = code; } };
  const app = createApp({ dbFile: ':memory:', payments: null, paywall: false, freeTesting: false, mailer, google: null, devCodes: false, ...options });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.on('listening', r));
  t.after(() => server.close());
  const url = `http://127.0.0.1:${server.address().port}/api`;
  const client = () => {
    const jar = {};
    const call = async (path, method = 'GET', body, cookies) => {
      const json = body && !(body instanceof FormData);
      const res = await fetch(url + path, {
        method,
        headers: {
          cookie: cookies ?? Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; '),
          ...(json ? { 'Content-Type': 'application/json' } : {}),
        },
        body: json ? JSON.stringify(body) : body,
      });
      for (const line of res.headers.getSetCookie()) {
        const [name, value] = line.split(';')[0].split('=');
        if (value) jar[name] = value; else delete jar[name];
      }
      const sound = res.headers.get('content-type')?.startsWith('audio/');
      return { status: res.status, data: sound ? await res.text() : await res.json() };
    };
    call.jar = jar;
    return call;
  };
  const signup = async (email) => {
    const c = client();
    const res = await c('/auth/signup', 'POST', { email, password: 'test-pass-123', consent: true });
    assert.equal(res.status, 200);
    assert.equal((await c('/auth/verify', 'POST', { code: sent[email] })).status, 200);
    return c;
  };
  return { client, signup, sent, db: app.locals.db };
}

const RESUME = `Test Student
Skills
Java, SQL, React
Projects
Library Manager
- Built a REST API with Java and SQL
Experience
Acme Internship
- Fixed bugs in a React app`;

const interviewForm = (fields = {}) => {
  const form = new FormData();
  const all = {
    interviewAt: `${localNow(3).slice(0, 10)}T10:00`, now: localNow(), dailyStart: '18:00', hoursPerDay: '4',
    jd: 'Java developer with SQL', resumeText: RESUME, ...fields,
  };
  for (const [k, v] of Object.entries(all)) form.set(k, v);
  return form;
};
const build = async (c) => {
  const created = (await c('/interviews', 'POST', interviewForm())).data;
  return c(`/interviews/${created.id}/build`, 'POST', { topics: created.topics, now: localNow() });
};

test('plan, miss a block, keep data private, delete account', async (t) => {
  const { signup, db } = await start(t);
  const me = await signup('a@example.test');
  const form = interviewForm();
  form.delete('resumeText');
  form.set('resume', new Blob([RESUME]), 'resume.txt');
  const created = (await me('/interviews', 'POST', form)).data;
  const names = created.topics.map((x) => x.name);
  for (const expected of ['Project: Library Manager', 'Experience: Acme Internship', 'Java', 'SQL', 'React']) {
    assert.ok(names.includes(expected), `${expected} missing from ${names}`);
  }
  const built = (await me(`/interviews/${created.id}/build`, 'POST', { topics: created.topics, now: localNow() })).data;
  assert.ok(built.built && built.blocks.length > 0);
  const path = `/interviews/${created.id}/blocks/${built.blocks.find((b) => b.kind === 'study').id}`;
  assert.match((await me(path, 'POST', { status: 'missed', now: localNow() })).data.message, /Moved/);
  assert.equal((await me(path, 'POST', { status: 'done', now: localNow() })).status, 400);

  const other = await signup('b@example.test');
  assert.equal((await other(`/interviews/${created.id}`)).status, 404);
  assert.equal((await me('/me', 'DELETE')).status, 200);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM blocks').get().n, 0);
});

test('rejects a past interview date and an empty resume', async (t) => {
  const { signup } = await start(t);
  const me = await signup('c@example.test');
  assert.equal((await me('/interviews', 'POST', interviewForm({ interviewAt: localNow(-1) }))).status, 400);
  assert.equal((await me('/interviews', 'POST', interviewForm({ resumeText: 'hi' }))).status, 400);
});

test('JWT: forged tokens fail, refresh rotates, reuse ends every session', async (t) => {
  const { client, signup, db } = await start(t);
  const me = await signup('d@example.test');
  assert.equal(jwt.decode(me.jar.at).typ, 'access');
  const forged = jwt.sign({ sub: '1', ver: 0, typ: 'access' }, 'x'.repeat(32));
  const unsigned = jwt.sign({ sub: '1', ver: 0, typ: 'access' }, null, { algorithm: 'none' });
  for (const token of [forged, unsigned, me.jar.rt]) {
    assert.equal((await client()('/auth/me', 'GET', undefined, `at=${token}`)).status, 401);
  }
  const oldRefresh = me.jar.rt;
  assert.equal((await me('/auth/refresh', 'POST')).status, 200);
  assert.notEqual(me.jar.rt, oldRefresh);
  db.prepare('UPDATE refresh_tokens SET used_at = used_at - 60000 WHERE used_at IS NOT NULL').run();
  assert.equal((await client()('/auth/refresh', 'POST', undefined, `rt=${oldRefresh}`)).status, 401);
  assert.equal((await me('/auth/me')).status, 401);
});

test('changing the password ends other sessions; logout revokes refresh', async (t) => {
  const { client, signup } = await start(t);
  const me = await signup('e@example.test');
  const laptop = client();
  await laptop('/auth/login', 'POST', { email: 'e@example.test', password: 'test-pass-123' });
  assert.equal((await me('/auth/password', 'POST', { current: 'test-pass-123', next: 'test-pass-456' })).status, 200);
  assert.equal((await me('/auth/me')).status, 200);
  assert.equal((await laptop('/auth/me')).status, 401);
  assert.equal((await laptop('/auth/refresh', 'POST')).status, 401);
  const refresh = me.jar.rt;
  await me('/auth/logout', 'POST');
  assert.equal((await client()('/auth/refresh', 'POST', undefined, `rt=${refresh}`)).status, 401);
});

test('repeated logins are rate limited', async (t) => {
  const { client } = await start(t);
  const c = client();
  let last;
  for (let i = 0; i < 21; i++) last = await c('/auth/login', 'POST', { email: 'z@example.test', password: 'wrong-pass-1' });
  assert.equal(last.status, 429);
});

test('mock interview lowers confidence in weak topics', async (t) => {
  const { signup } = await start(t);
  const me = await signup('f@example.test');
  const plan = (await build(me)).data;
  const base = `/interviews/${plan.id}/mocks`;
  const mock = (await me(base, 'POST')).data;
  assert.equal(mock.questions.length, 6);
  const sent = (await me(`${base}/${mock.id}/answers`, 'POST', { answers: ['I am a student'] })).data;
  assert.equal(sent.selfCheck.length, 6);
  const scored = (await me(`${base}/${mock.id}/scores`, 'POST', { scores: [1, 1, 1, 1, 1, 1] })).data;
  assert.equal(scored.average, 1);
  const after = (await me(`/interviews/${plan.id}`)).data;
  assert.equal(after.topics.find((x) => x.name === mock.questions[1].topic).confidence, 1);
});

test('paywall: free plan is limited, a verified payment unlocks it', async (t) => {
  const real = razorpay('test_key', 'test_secret');
  const payments = { ...real, createOrder: async () => 'order_test_1' };
  const { signup, db } = await start(t, { paywall: true, payments });
  const me = await signup('g@example.test');
  const plan = (await build(me)).data;
  assert.ok(plan.locked);
  assert.ok(plan.topics.every((x) => !x.notes.sampleAnswer && x.notes.keyPoints.length));
  assert.equal((await me(`/interviews/${plan.id}/mocks`, 'POST')).status, 402);
  assert.equal((await build(me)).status, 402);

  await me(`/interviews/${plan.id}/order`, 'POST');
  const reply = { razorpay_order_id: 'order_test_1', razorpay_payment_id: 'pay_test_1' };
  const verify = (signature) => me(`/interviews/${plan.id}/verify`, 'POST', { ...reply, razorpay_signature: signature });
  assert.equal((await verify('bad')).status, 400);
  const good = createHmac('sha256', 'test_secret').update('order_test_1|pay_test_1').digest('hex');
  const unlocked = (await verify(good)).data;
  assert.equal(unlocked.locked, false);
  assert.ok(unlocked.topics[0].notes.sampleAnswer);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM payments WHERE status = 'paid'").get().n, 1);
});

test('free testing unlocks without payment, only while switched on', async (t) => {
  const on = await start(t, { paywall: true, freeTesting: true });
  const me = await on.signup('i@example.test');
  const plan = (await build(me)).data;
  assert.ok(plan.locked);
  assert.equal((await build(me)).status, 200);
  const free = (await me(`/interviews/${plan.id}/free`, 'POST')).data;
  assert.equal(free.locked, false);
  assert.equal(on.db.prepare('SELECT COUNT(*) AS n FROM payments').get().n, 0);

  const off = await start(t, { paywall: true });
  const other = await off.signup('j@example.test');
  const locked = (await build(other)).data;
  assert.equal((await other(`/interviews/${locked.id}/free`, 'POST')).status, 403);
});

test('only admins see stats; students report problems', async (t) => {
  const { signup, db } = await start(t);
  const boss = await signup('boss@example.test');
  const student = await signup('h@example.test');
  assert.equal((await student('/admin/stats')).status, 403);
  db.prepare("UPDATE users SET role = 'admin' WHERE email = 'boss@example.test'").run();
  const plan = (await build(student)).data;
  await student(`/interviews/${plan.id}/reports`, 'POST', { topic: 'Java', comment: 'Wrong point' });
  const stats = (await boss('/admin/stats')).data;
  assert.equal(stats.users, 2);
  assert.equal(stats.plansBuilt, 1);
  assert.equal(stats.reports.length, 1);
});

test('a new account can do nothing until the emailed code is entered', async (t) => {
  const { client, sent } = await start(t);
  const c = client();
  const res = await c('/auth/signup', 'POST', { email: 'k@example.test', password: 'test-pass-123', consent: true });
  assert.equal(res.data.verified, false);
  assert.equal(res.data.testCode, undefined);
  assert.equal((await c('/interviews')).status, 403);
  const wrong = sent['k@example.test'] === '000000' ? '111111' : '000000';
  for (let i = 0; i < 5; i++) assert.equal((await c('/auth/verify', 'POST', { code: wrong })).status, 400);
  assert.equal((await c('/auth/verify', 'POST', { code: sent['k@example.test'] })).status, 400);
  await c('/auth/resend', 'POST');
  assert.equal((await c('/auth/verify', 'POST', { code: sent['k@example.test'] })).data.verified, true);
  assert.equal((await c('/interviews')).status, 200);
});

test('testing mode shows the code; without any mail setup signup is refused', async (t) => {
  const body = { email: 'l@example.test', password: 'test-pass-123', consent: true };
  const dev = await start(t, { mailer: null, devCodes: true });
  assert.match((await dev.client()('/auth/signup', 'POST', body)).data.testCode, /^\d{6}$/);
  const none = await start(t, { mailer: null });
  assert.equal((await none.client()('/auth/signup', 'POST', body)).status, 503);
});

test('Google sign-in creates accounts and takes over unverified ones safely', async (t) => {
  const google = {
    clientId: 'test-client',
    verify: async (token) => {
      if (!token.includes('@')) throw new Error('bad token');
      return { sub: 'g-' + token, email: token, email_verified: true };
    },
  };
  const { client, db } = await start(t, { google });
  const c = client();
  assert.equal((await c('/auth/config')).data.google, 'test-client');
  assert.equal((await c('/auth/google', 'POST', { credential: 'forged' })).status, 401);
  assert.equal((await c('/auth/google', 'POST', { credential: 'm@example.test' })).status, 400);
  const made = (await c('/auth/google', 'POST', { credential: 'm@example.test', consent: true })).data;
  assert.equal(made.verified, true);
  assert.equal(made.hasPassword, false);
  assert.equal((await c('/interviews')).status, 200);

  const squatter = client();
  await squatter('/auth/signup', 'POST', { email: 'n@example.test', password: 'test-pass-123', consent: true });
  assert.equal((await client()('/auth/google', 'POST', { credential: 'n@example.test' })).status, 200);
  assert.equal((await squatter('/auth/me')).status, 401);
  assert.equal((await squatter('/auth/login', 'POST', { email: 'n@example.test', password: 'test-pass-123' })).status, 401);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM users').get().n, 2);
});

test('long titles, role lines and wrapped bullets give the right topics', () => {
  const resume = [
    'Experience',
    'Open Source Program 2026: Example Banking Platform (Example Foundation) May 2026 to Aug 2026',
    'Contributor | Java, Spring Boot, PostgreSQL',
    '• Moved six modules to typed requests with validation, so wrong data is rejected before it reaches',
    'The database is only written after checks pass.',
    'Example Lab, Example Institute: Desktop Assistant Feb 2026 to May 2026',
    'Software Engineering Intern | Python',
    '• Streamed answers word by word.',
    'Projects',
    'PayProof: an assistant that records work days for people who have no other proof of them | Python, FastAPI',
    '• Built evals and a REST API',
    'Answer Checker: agents that review each other | LangChain, RAG',
    '• Shows sources',
    'Skills',
    'Java, Python, FastAPI, System design',
  ].join('\n');
  const names = offlineExtract(resume, '').map((x) => x.name);
  assert.deepEqual(names.filter((n) => /^(Project|Experience):/.test(n)), [
    'Project: PayProof', 'Project: Answer Checker',
    'Experience: Open Source Program 2026: Example Banking Platform',
    'Experience: Example Lab, Example Institute: Desktop Assistant',
  ]);
  for (const skill of ['FastAPI', 'PostgreSQL', 'REST APIs', 'RAG', 'LangChain', 'LLM evals', 'System design']) {
    assert.ok(names.includes(skill), skill);
  }
});

test('building keeps every topic, even more than twenty', async (t) => {
  const { signup } = await start(t);
  const me = await signup('many@example.test');
  const created = (await me('/interviews', 'POST', interviewForm())).data;
  const topics = [...created.topics, ...Array.from({ length: 20 }, (_, i) => ({ id: 100 + i, name: `Extra ${i}`, confidence: 3 }))];
  const built = (await me(`/interviews/${created.id}/build`, 'POST', { topics, now: localNow() })).data;
  assert.equal(built.topics.length, topics.length);
});

const study = (plan) => plan.blocks.filter((b) => b.kind === 'study');
const later = (stamp, minutes) => new Date(Date.parse(stamp + ':00Z') + minutes * 60000).toISOString().slice(0, 16);

test('the timetable follows the real start and finish, and keeps finished work', async (t) => {
  const { signup } = await start(t);
  const me = await signup('move@example.test');
  const plan = (await build(me)).data;
  const first = study(plan)[0];
  const url = (b) => `/interviews/${plan.id}/blocks/${b.id}`;
  const startedAt = later(first.start, 30);
  const running = (await me(url(first), 'POST', { status: 'start', now: startedAt })).data;
  const active = running.blocks.find((b) => b.status === 'active');
  assert.equal(active.start, startedAt);
  const upcoming = running.blocks.filter((b) => b.status === 'pending');
  assert.ok(upcoming.every((b) => b.start >= later(active.end, 10)));
  assert.equal((await me(url(upcoming.find((b) => b.kind === 'study')), 'POST', { status: 'start', now: startedAt })).status, 400);

  const finishedAt = later(startedAt, 60);
  const after = (await me(url(active), 'POST', { status: 'done', now: finishedAt })).data;
  const done = after.blocks.find((b) => b.status === 'done');
  assert.deepEqual([done.start, done.end], [startedAt, finishedAt]);
  assert.ok(after.blocks.filter((b) => b.status === 'pending').every((b) => b.start >= later(finishedAt, 10)));

  // A topic needing one block never returns once it is done.
  const intro = after.topics.find((x) => x.category === 'intro').id;
  assert.equal(done.topicId, intro);
  assert.ok(!study(after).some((b) => b.status === 'pending' && b.topicId === intro));

  const short = (await me(`/interviews/${plan.id}/replan`, 'POST', { pace: '25/5', now: finishedAt })).data;
  assert.equal(short.pace, '25/5');
  assert.ok(study(short).length > study(after).length);
  const rebuilt = (await me(`/interviews/${plan.id}/build`, 'POST', { topics: short.topics, now: finishedAt })).data;
  assert.equal(rebuilt.blocks.filter((b) => b.status === 'done').length, 1);
});

test('project notes and follow-ups come from the resume, and the schedule can be set at build', async (t) => {
  const { signup } = await start(t);
  const me = await signup('guide@example.test');
  const created = (await me('/interviews', 'POST', interviewForm())).data;
  const interviewAt = `${localNow(7).slice(0, 10)}T10:00`;
  const built = (await me(`/interviews/${created.id}/build`, 'POST', {
    topics: created.topics, now: localNow(), schedule: { interviewAt, dailyStart: '06:00', hoursPerDay: 2 },
  })).data;
  assert.equal(built.interviewAt, interviewAt);
  const project = built.topics.find((x) => x.category === 'project');
  assert.deepEqual(project.notes.keyPoints, ['Built a REST API with Java and SQL']);
  assert.match(project.notes.followUps[0], /Built a REST API with Java and SQL/);
  assert.ok(built.topics.find((x) => x.name === 'Java').notes.followUps.length >= 3);
  assert.ok(built.blocks.every((b) => b.start.slice(11) >= '06:00'));
  const bad = await me(`/interviews/${created.id}/build`, 'POST', { topics: built.topics, now: localNow(), schedule: { interviewAt: localNow(-1), dailyStart: '06:00', hoursPerDay: 2 } });
  assert.equal(bad.status, 400);
});

test('with a Gemini key the reply is read, and busy models fall back', async (t) => {
  process.env.GEMINI_API_KEY = 'test-key';
  t.after(() => { delete process.env.GEMINI_API_KEY; });
  const topic = { name: 'Java', category: 'skill', inJD: false, onResume: true, blocks: 9, questions: [] };
  let sent;
  const reply = (status, body) => new Response(JSON.stringify(body), { status });
  const stub = t.mock.method(globalThis, 'fetch', async (url, options) => {
    sent = { url, body: JSON.parse(options.body), key: options.headers['x-goog-api-key'] };
    return reply(200, { status: 'completed', model: 'm', usage: {}, steps: [{ type: 'model_output', content: [{ type: 'text', text: JSON.stringify({ topics: [topic] }) }] }] });
  });
  const result = await extractTopics('resume text', '');
  assert.equal(result.mode, 'ai');
  assert.equal(result.topics[0].blocks, 3);
  assert.equal(sent.key, 'test-key');
  assert.equal(sent.body.store, false);
  assert.equal(sent.body.response_format.schema.type, 'object');
  stub.mock.mockImplementation(async () => reply(429, {}));
  // Every model failing still gives a plan, from the built-in templates.
  stub.mock.resetCalls();
  stub.mock.mockImplementation(async () => reply(503, {}));
  assert.equal((await extractTopics(RESUME, '')).mode, 'basic');
  assert.ok(stub.mock.callCount() > 1, 'other models were tried');
});

test('a study page is written once, shared for skills, and keeps progress', async (t) => {
  const { signup } = await start(t);
  const me = await signup('study@example.test');
  const created = (await me('/interviews', 'POST', interviewForm())).data;
  const java = created.topics.find((x) => x.name === 'Java');
  const path = `/interviews/${created.id}/study/${java.id}`;
  const basic = (await me(path)).data;
  assert.equal(basic.basic, true);
  assert.ok(basic.sections.length && basic.resources.some((r) => r.url === 'https://dev.java/learn/'));

  const lesson = { overview: 'o', whyAsked: 'w', tools: [], sections: Array.from({ length: 4 }, (_, i) => ({ title: `S${i}`, explanation: 'e', points: [], code: '', tip: '' })) };
  const practice = { deeper: [], questions: Array.from({ length: 25 }, (_, i) => ({ question: `Q${i}`, answer: 'a', level: 'easy' })) };
  process.env.GEMINI_API_KEY = 'test-key';
  t.after(() => { delete process.env.GEMINI_API_KEY; });
  const real = globalThis.fetch;
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (!String(url).includes('googleapis')) return real(url, options);
    calls++;
    const body = JSON.parse(options.body).response_format.schema.properties.sections ? lesson : practice;
    return new Response(JSON.stringify({ status: 'completed', steps: [{ type: 'model_output', content: [{ type: 'text', text: JSON.stringify(body) }] }] }));
  });
  const [a, b] = await Promise.all([me(path), me(path)]);
  assert.equal(a.data.questions.length, 25);
  assert.equal(b.data.basic, undefined);
  assert.equal(calls, 2, 'two tabs share one lesson and one question set');
  await me(path, 'PUT', { sections: [0, 0, 2, 'x'], known: [1] });
  assert.deepEqual((await me(path)).data.progress, { sections: [0, 2], known: [1] });

  const other = await signup('study2@example.test');
  assert.equal((await other(path)).status, 404);
  const mine = (await other('/interviews', 'POST', interviewForm())).data;
  calls = 0;
  const reused = (await other(`/interviews/${mine.id}/study/${mine.topics.find((x) => x.name.toLowerCase() === 'java')?.id ?? java.id}`)).data;
  assert.ok(reused.questions);
});

test('Blanket Mode speaks only the student\'s own questions, and pays for each clip once', async (t) => {
  const spoken = [];
  const speak = async (text) => { spoken.push(text); return Buffer.from(`mp3 ${text}`); };
  const { signup, db } = await start(t, { paywall: true, speak });
  const me = await signup('blanket@example.test');
  const created = (await me('/interviews', 'POST', interviewForm())).data;
  const java = created.topics.find((x) => x.name === 'Java');
  const path = `/interviews/${created.id}/study/${java.id}/speech`;
  assert.equal((await me(`${path}/0/question`)).status, 404, 'no guide yet');
  const guide = { questions: Array.from({ length: 25 }, (_, i) => ({ question: `Q${i}`, answer: `A${i}` })) };
  db.prepare('INSERT INTO study (interview_id, topic_id, name, guide) VALUES (?,?,?,?)').run(created.id, java.id, 'Java', JSON.stringify(guide));
  assert.deepEqual(await me(`${path}/0/question`), { status: 200, data: 'mp3 Q0' });
  assert.equal((await me(`${path}/0/question`)).data, 'mp3 Q0');
  assert.equal((await me(`${path}/4/answer`)).data, 'mp3 A4');
  assert.deepEqual(spoken, ['Q0', 'A4']);
  for (const bad of ['5/answer', '99/question', '0/level', 'length/question']) assert.equal((await me(`${path}/${bad}`)).status, 404, bad);
  assert.equal((await (await signup('blanket2@example.test'))(`${path}/0/question`)).status, 404);

  const silent = await start(t, { speak: null });
  const other = await silent.signup('blanket@example.test');
  const mine = (await other('/interviews', 'POST', interviewForm())).data;
  assert.equal((await other(`/interviews/${mine.id}/study/${mine.topics[0].id}/speech/0/question`)).status, 404);
});

const PROFILE = { name: 'Test Person', expertise: 'Java', about: '', price: 0, minutes: 30, link: 'https://meet.example.test/x' };
const tomorrow = { date: localNow(1).slice(0, 10), from: '18:00', to: '19:30' };

test('interviewers: apply, get approved, open times, and receive topics and a shared resume', async (t) => {
  const { signup, db } = await start(t);
  const boss = await signup('boss3@example.test');
  db.prepare("UPDATE users SET role = 'admin' WHERE email = 'boss3@example.test'").run();
  const pro = await signup('pro@example.test');
  const student = await signup('n1@example.test');
  const other = await signup('n2@example.test');

  assert.equal((await pro('/mentors', 'POST', { ...PROFILE, link: 'javascript:alert(1)' })).status, 400);
  assert.equal((await pro('/mentors', 'POST', { ...PROFILE, price: 99 })).status, 400, 'no price without a payment account');
  assert.equal((await pro('/mentors', 'POST', PROFILE)).status, 200);
  assert.deepEqual((await student('/mentors')).data, [], 'not listed before approval');
  assert.equal((await student('/mentors/1/approve', 'POST')).status, 403);
  await boss('/mentors/1/approve', 'POST');
  assert.equal((await student('/interviewer/slots', 'POST', tomorrow)).status, 403);
  assert.equal((await pro('/interviewer/slots', 'POST', { ...tomorrow, to: '17:00' })).status, 400);
  assert.equal((await pro('/interviewer/slots', 'POST', tomorrow)).data.added, 3);
  assert.equal((await pro('/interviewer/slots', 'POST', tomorrow)).status, 400, 'the same times are not added twice');
  const [listed] = (await student('/mentors')).data;
  assert.equal(listed.slots.length, 3);
  assert.ok(!('link' in listed) && !('email' in listed));

  const plan = (await student('/interviews', 'POST', interviewForm())).data;
  const java = plan.topics.find((x) => x.name === 'Java');
  const ask = { slotId: listed.slots[0].id, interviewId: plan.id, topics: ['Java', 'Not mine'], note: 'Backend role' };
  assert.equal((await pro('/bookings', 'POST', ask)).status, 400, 'cannot book yourself');
  assert.equal((await student('/bookings', 'POST', { ...ask, share: true })).status, 200);
  assert.equal((await other('/bookings', 'POST', { slotId: ask.slotId, note: 'x' })).status, 409, 'one student per time');
  const [booking] = (await student('/bookings')).data;
  assert.deepEqual([booking.status, booking.link], ['confirmed', PROFILE.link]);

  const kit = (await pro(`/interviewer/bookings/${booking.id}`)).data;
  assert.deepEqual(kit.questions.map((q) => q.name), [java.name]);
  assert.ok(kit.questions[0].questions.length);
  assert.match(kit.resume, /Library Manager/);
  assert.equal(kit.email, 'n1@example.test');
  for (const who of [student, other, boss]) assert.equal((await who(`/interviewer/bookings/${booking.id}`)).status, 403);

  await other('/bookings', 'POST', { slotId: listed.slots[1].id, interviewId: plan.id, note: 'hello', share: true });
  const second = (await other('/bookings')).data[0];
  assert.equal((await pro(`/interviewer/bookings/${second.id}`)).data.resume, '', 'nobody can share another student\'s resume');
  await other(`/bookings/${second.id}/cancel`, 'POST');
  assert.equal((await student('/mentors')).data[0].slots.length, 2, 'a cancelled time opens again');

  await pro(`/interviewer/bookings/${booking.id}/feedback`, 'POST', { reply: 'Good start. Revise threads.' });
  assert.deepEqual([(await student('/bookings')).data[0].status, (await student('/bookings')).data[0].reply], ['completed', 'Good start. Revise threads.']);
});

test('a priced interview is booked only after a verified payment, and an unpaid hold runs out', async (t) => {
  let orders = 0;
  const payments = { ...razorpay('test_key', 'test_secret'), createOrder: async () => `order_m_${++orders}` };
  const { signup, db } = await start(t, { payments });
  const pro = await signup('pro2@example.test');
  db.prepare("UPDATE users SET role = 'admin' WHERE email = 'pro2@example.test'").run();
  await pro('/mentors', 'POST', { ...PROFILE, price: 199 });
  await pro('/interviewer/slots', 'POST', tomorrow);
  const a = await signup('p1@example.test');
  const b = await signup('p2@example.test');
  const [slot] = (await a('/mentors')).data[0].slots;
  const { id } = (await a('/bookings', 'POST', { slotId: slot.id, note: 'Java' })).data;
  const mine = async () => (await a('/bookings')).data[0];
  assert.deepEqual([(await mine()).status, (await mine()).link], ['unpaid', '']);
  assert.equal((await pro('/interviewer')).data.bookings.length, 0);
  assert.equal((await b('/bookings', 'POST', { slotId: slot.id, note: 'x' })).status, 409, 'held while paying');
  assert.equal((await b(`/bookings/${id}/order`, 'POST')).status, 404);

  const pay = async (who, booking, signature) => {
    const order = (await who(`/bookings/${booking}/order`, 'POST')).data;
    const good = createHmac('sha256', 'test_secret').update(`${order.orderId}|pay_m`).digest('hex');
    return () => who(`/bookings/${booking}/verify`, 'POST', { razorpay_order_id: order.orderId, razorpay_payment_id: 'pay_m', razorpay_signature: signature ?? good });
  };
  assert.equal((await (await pay(a, id, 'bad'))()).status, 400);
  const late = await pay(a, id);
  db.prepare('UPDATE bookings SET created = 0 WHERE id = ?').run(id);
  const next = (await b('/bookings', 'POST', { slotId: slot.id, note: 'x' })).data;
  assert.equal((await late()).status, 409);
  assert.equal((await mine()).status, 'refund', 'a late payment is not lost');
  assert.equal((await (await pay(b, next.id))()).status, 200);
  const [booked] = (await b('/bookings')).data;
  assert.deepEqual([booked.status, booked.paid, booked.link], ['confirmed', 1, PROFILE.link]);
});

test('demo data: admins only, clearly marked, repeatable and removable', async (t) => {
  const { signup, db } = await start(t);
  const boss = await signup('boss4@example.test');
  const student = await signup('d1@example.test');
  assert.equal((await student('/demo', 'POST')).status, 403);
  db.prepare("UPDATE users SET role = 'admin' WHERE email = 'boss4@example.test'").run();
  await boss('/mentors', 'POST', PROFILE);
  for (let i = 0; i < 2; i++) assert.equal((await boss('/demo', 'POST')).data.booked, true);
  const demo = (await student('/mentors')).data.filter((m) => m.name.startsWith('Demo: '));
  assert.equal(demo.length, 6);
  assert.ok(demo.every((m) => m.slots.length === 12 && /not a real person/.test(m.about)));
  const { bookings } = (await boss('/interviewer')).data;
  assert.equal(bookings.length, 1);
  const kit = (await boss(`/interviewer/bookings/${bookings[0].id}`)).data;
  assert.ok(kit.questions.length >= 4 && kit.questions.every((q) => q.questions.length));
  assert.match(kit.resume, /Campus Cart/);
  assert.equal((await student('/bookings', 'POST', { slotId: demo[0].slots[0].id, note: 'Java' })).status, 200);
  assert.equal((await boss('/demo', 'DELETE')).status, 200);
  assert.deepEqual((await student('/mentors')).data.map((m) => m.name), [PROFILE.name]);
  assert.equal((await boss('/interviewer')).data.bookings.length, 0);
});
