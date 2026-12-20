import { bad, limit } from '../http.js';
import { offlineStudy } from '../offline.js';
import { fromMin, toMin } from '../scheduler.js';

// Mock interviews with real people. An interviewer lists open times; a student books one,
// says what to cover, and can share their resume so the interviewer arrives prepared.
const HOLD = 15 * 60 * 1000; // an unpaid booking keeps its time this long
const LIVE = 1, PENDING = 2; // mentors.active; 0 = removed
const TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const text = (value, max) => String(value ?? '').trim().slice(0, max);
const httpsLink = (value) => {
  const link = text(value, 300);
  if (!/^https:\/\/\S+$/.test(link)) throw bad('The meeting link must start with https://');
  return link;
};
// Interview times are in Indian time, wherever the server runs.
export const indiaNow = () => new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(0, 16);

export function mentorRoutes(app, { db, user, admin, payments, mailer }) {
  const often = limit(30, 60 * 60 * 1000, (req) => req.userId);
  const tell = (to, subject, body) => !to.endsWith('.invalid') && mailer?.sendNote?.(to, subject, body)?.catch((e) => console.error('Booking email failed:', e.message));
  const mentorOf = (u) => db.prepare('SELECT * FROM mentors WHERE email = ? AND active != 0').get(u.email);
  // A time is open when nobody holds it, or the holder never paid.
  const OPEN = `(s.booking_id IS NULL OR EXISTS (SELECT 1 FROM bookings b WHERE b.id = s.booking_id AND b.status = 'unpaid' AND b.created < ?))`;

  app.get('/api/mentors', user, (req, res) => {
    const slots = db.prepare(`SELECT s.id, s.start FROM slots s WHERE s.mentor_id = ? AND s.start > ? AND ${OPEN} ORDER BY s.start LIMIT 200`);
    res.json(db.prepare('SELECT id, name, expertise, about, price, minutes FROM mentors WHERE active = ? ORDER BY name').all(LIVE)
      .map((m) => ({ ...m, slots: slots.all(m.id, indiaNow(), Date.now() - HOLD) })));
  });

  // Anyone can apply to interview others; an admin approves them before they are listed.
  app.post('/api/mentors', user, often, (req, res) => {
    const b = req.body ?? {};
    const name = text(b.name, 80);
    const price = Math.round(Number(b.price));
    const minutes = Number(b.minutes);
    if (!name || !(price >= 0 && price <= 10000)) throw bad('Enter a name and a price up to ₹10,000');
    if (![15, 30, 45, 60].includes(minutes)) throw bad('Choose how long a session is');
    // Without a payment account, a student could never pay this price.
    if (price > 0 && !payments) throw bad('Payments are not open yet, so set the price to 0');
    if (mentorOf(req.user)) throw bad('You already have an interviewer profile');
    db.prepare('INSERT INTO mentors (name, expertise, about, price, minutes, link, email, active) VALUES (?,?,?,?,?,?,?,?)')
      .run(name, text(b.expertise, 200), text(b.about, 400), price, minutes, httpsLink(b.link), req.user.email, req.user.role === 'admin' ? LIVE : PENDING);
    res.json({ ok: true });
  });
  app.get('/api/mentors/pending', admin, (req, res) => {
    res.json(db.prepare('SELECT id, name, expertise, about, price, email FROM mentors WHERE active = ?').all(PENDING));
  });
  app.post('/api/mentors/:id/approve', admin, (req, res) => {
    db.prepare('UPDATE mentors SET active = ? WHERE id = ? AND active = ?').run(LIVE, Number(req.params.id), PENDING);
    res.json({ ok: true });
  });
  app.delete('/api/mentors/:id', admin, (req, res) => {
    db.prepare('UPDATE mentors SET active = 0 WHERE id = ?').run(Number(req.params.id));
    res.json({ ok: true });
  });

  // The interviewer's own side: open times and the people they will meet.
  const asMentor = [...user, (req, res, next) => {
    req.mentor = mentorOf(req.user);
    return req.mentor ? next() : res.status(403).json({ error: 'You do not have an interviewer profile' });
  }];
  app.get('/api/interviewer', user, (req, res) => {
    const m = mentorOf(req.user);
    if (!m) return res.json(null);
    res.json({
      name: m.name, minutes: m.minutes, price: m.price, live: m.active === LIVE,
      slots: db.prepare(`SELECT s.id, s.start FROM slots s WHERE s.mentor_id = ? AND s.start > ? AND ${OPEN} ORDER BY s.start`).all(m.id, indiaNow(), Date.now() - HOLD),
      bookings: db.prepare(`SELECT b.id, b.preferred AS start, b.status, b.price, b.paid, b.reply, b.topics, u.email FROM bookings b JOIN users u ON u.id = b.user_id
        WHERE b.mentor_id = ? AND b.status IN ('confirmed', 'completed') ORDER BY b.preferred`).all(m.id).map((b) => ({ ...b, topics: JSON.parse(b.topics) })),
    });
  });
  // "Free from 18:00 to 20:00" becomes one open time per session.
  app.post('/api/interviewer/slots', asMentor, often, (req, res) => {
    const { date, from, to } = req.body ?? {};
    const [start, end] = [`${date}T${from}`, `${date}T${to}`];
    if (!TIME.test(start) || !TIME.test(end) || !(toMin(end) > toMin(start))) throw bad('Choose a date, a start time and a later end time');
    const { id, minutes } = req.mentor;
    const taken = db.prepare('SELECT start FROM slots WHERE mentor_id = ?').all(id).map((s) => toMin(s.start));
    const add = db.prepare('INSERT INTO slots (mentor_id, start) VALUES (?,?)');
    let added = 0;
    for (let t = toMin(start); t + minutes <= toMin(end); t += minutes) {
      if (fromMin(t) <= indiaNow() || taken.some((x) => Math.abs(x - t) < minutes)) continue;
      add.run(id, fromMin(t));
      added++;
    }
    if (!added) throw bad(`No new ${minutes}-minute session fits there. Choose a later or longer time.`);
    res.json({ added });
  });
  app.delete('/api/interviewer/slots/:id', asMentor, (req, res) => {
    const { changes } = db.prepare('DELETE FROM slots WHERE id = ? AND mentor_id = ? AND booking_id IS NULL').run(Number(req.params.id), req.mentor.id);
    if (!changes) throw bad('That time is already booked');
    res.json({ ok: true });
  });
  const theirs = (req) => {
    const booking = db.prepare("SELECT * FROM bookings WHERE id = ? AND mentor_id = ? AND status IN ('confirmed', 'completed')").get(Number(req.params.id), req.mentor.id);
    if (!booking) throw bad('Not found', 404);
    return booking;
  };
  // Everything the interviewer needs to start. The resume is here only if the student shared it.
  app.get('/api/interviewer/bookings/:id', asMentor, (req, res) => {
    const b = theirs(req);
    const plan = b.interview_id && db.prepare('SELECT * FROM interviews WHERE id = ? AND user_id = ?').get(b.interview_id, b.user_id);
    const all = plan ? JSON.parse(plan.topics) : [];
    const questions = JSON.parse(b.topics).map(({ name, weak }) => {
      const topic = all.find((t) => t.name === name);
      const guide = topic && db.prepare('SELECT guide FROM study WHERE interview_id = ? AND topic_id = ? AND name = ?').get(plan.id, topic.id, name);
      const ready = guide ? JSON.parse(guide.guide).questions.filter((q) => q.level !== 'easy').slice(0, 5) : [];
      const basic = [...(topic?.notes?.followUps ?? []), ...(topic?.questions ?? [])].slice(0, 5).map((question) => ({ question, answer: '' }));
      return { name, weak, questions: ready.length ? ready : basic.length ? basic : topic ? offlineStudy(topic).questions : [] };
    });
    res.json({
      id: b.id, start: b.preferred, note: b.note, status: b.status, reply: b.reply, questions,
      email: db.prepare('SELECT email FROM users WHERE id = ?').get(b.user_id).email,
      interviewAt: plan?.interview_at ?? null, resume: b.share ? plan?.resume ?? '' : '', jd: b.share ? plan?.jd ?? '' : '', shared: Boolean(b.share),
    });
  });
  app.post('/api/interviewer/bookings/:id/feedback', asMentor, (req, res) => {
    const b = theirs(req);
    const reply = text(req.body?.reply, 2000);
    if (!reply) throw bad('Write a few words of feedback');
    db.prepare("UPDATE bookings SET status = 'completed', reply = ? WHERE id = ?").run(reply, b.id);
    res.json({ ok: true });
  });

  // The student's side.
  app.get('/api/bookings', user, (req, res) => {
    const all = req.user.role === 'admin' && req.query.all === '1';
    res.json(db.prepare(`SELECT b.id, m.name AS mentor, m.link, m.minutes, b.price, b.paid, b.share, b.preferred AS start, b.topics, b.note, b.status, b.reply, u.email
      FROM bookings b JOIN mentors m ON m.id = b.mentor_id JOIN users u ON u.id = b.user_id
      ${all ? '' : 'WHERE b.user_id = ?'} ORDER BY b.id DESC`).all(...(all ? [] : [req.userId])).map(({ link, ...b }) =>
      // The meeting link stays hidden until the session is confirmed.
      ({ ...b, topics: JSON.parse(b.topics), link: b.status === 'confirmed' ? link : '' })));
  });
  const confirmed = (booking) => {
    const m = db.prepare('SELECT * FROM mentors WHERE id = ?').get(booking.mentor_id);
    const at = `${booking.preferred.replace('T', ' at ')} IST`;
    tell(m.email, 'New FrostPrep mock interview', `You have a mock interview on ${at}.\n\nOpen FrostPrep and choose Interviewers to see the topics and the student's details.`);
    const student = db.prepare('SELECT email FROM users WHERE id = ?').get(booking.user_id);
    tell(student.email, 'Your FrostPrep mock interview is booked', `Your mock interview with ${m.name} is on ${at}.\n\nJoin here: ${m.link}`);
  };
  app.post('/api/bookings', user, limit(10, 60 * 60 * 1000, (req) => req.userId), (req, res) => {
    const b = req.body ?? {};
    const slot = db.prepare(`SELECT s.*, m.price, m.email FROM slots s JOIN mentors m ON m.id = s.mentor_id
      WHERE s.id = ? AND m.active = ? AND s.start > ? AND ${OPEN}`).get(Number(b.slotId), LIVE, indiaNow(), Date.now() - HOLD);
    if (!slot) throw bad('That time was just taken. Choose another one.', 409);
    if (slot.email === req.user.email) throw bad('You cannot book yourself');
    const plan = b.interviewId ? db.prepare('SELECT * FROM interviews WHERE id = ? AND user_id = ?').get(Number(b.interviewId), req.userId) : null;
    const wanted = new Set(Array.isArray(b.topics) ? b.topics : []);
    const topics = plan ? JSON.parse(plan.topics).filter((t) => wanted.has(t.name)).slice(0, 12).map((t) => ({ name: t.name, weak: t.confidence <= 2 })) : [];
    const note = text(b.note, 500);
    if (!topics.length && !note) throw bad('Choose a topic or write what you want to practise');
    if (slot.booking_id) db.prepare("UPDATE bookings SET status = 'cancelled' WHERE id = ?").run(slot.booking_id);
    const { lastInsertRowid: id } = db.prepare(`INSERT INTO bookings (user_id, mentor_id, price, preferred, note, status, topics, interview_id, share, created)
      VALUES (?,?,?,?,?,?,?,?,?,?)`).run(req.userId, slot.mentor_id, slot.price, slot.start, note, slot.price ? 'unpaid' : 'confirmed',
      JSON.stringify(topics), plan?.id ?? null, plan && b.share === true ? 1 : 0, Date.now());
    db.prepare('UPDATE slots SET booking_id = ? WHERE id = ?').run(id, slot.id);
    if (!slot.price) confirmed(db.prepare('SELECT * FROM bookings WHERE id = ?').get(id));
    res.json({ id: Number(id), price: slot.price });
  });
  const mine = (req) => {
    const booking = db.prepare('SELECT * FROM bookings WHERE id = ? AND user_id = ?').get(Number(req.params.id), req.userId);
    if (!booking) throw bad('Not found', 404);
    return booking;
  };
  app.post('/api/bookings/:id/cancel', user, (req, res) => {
    const booking = mine(req);
    if (booking.paid || !['unpaid', 'confirmed'].includes(booking.status)) throw bad('This session cannot be cancelled here');
    db.prepare("UPDATE bookings SET status = 'cancelled' WHERE id = ?").run(booking.id);
    db.prepare('UPDATE slots SET booking_id = NULL WHERE booking_id = ?').run(booking.id);
    res.json({ ok: true });
  });
  app.post('/api/bookings/:id/order', user, often, async (req, res) => {
    const booking = mine(req);
    if (booking.status !== 'unpaid') throw bad('This session does not need a payment');
    if (!payments) throw bad('Payments are not set up yet', 503);
    db.prepare('UPDATE bookings SET created = ? WHERE id = ?').run(Date.now(), booking.id); // keep the time while paying
    const amount = booking.price * 100;
    const orderId = await payments.createOrder(amount, `booking-${booking.id}`);
    db.prepare("INSERT INTO payments (user_id, booking_id, order_id, amount, status, created) VALUES (?,?,?,?,'created',?)")
      .run(req.userId, booking.id, orderId, amount, Date.now());
    res.json({ orderId, amount, keyId: payments.keyId });
  });
  app.post('/api/bookings/:id/verify', user, (req, res) => {
    const booking = mine(req);
    const { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: signature } = req.body ?? {};
    const order = db.prepare('SELECT * FROM payments WHERE order_id = ? AND user_id = ? AND booking_id = ?').get(String(orderId), req.userId, booking.id);
    if (!payments || !order || !payments.verify(orderId, paymentId, signature)) throw bad('Payment could not be verified');
    db.prepare("UPDATE payments SET status = 'paid', payment_id = ? WHERE id = ?").run(String(paymentId), order.id);
    if (booking.paid) return res.json({ ok: true });
    const held = db.prepare('SELECT 1 FROM slots WHERE booking_id = ?').get(booking.id);
    db.prepare('UPDATE bookings SET paid = 1, status = ? WHERE id = ?').run(held ? 'confirmed' : 'refund', booking.id);
    if (!held) throw bad('Someone took this time before your payment finished. It is marked for a refund.', 409);
    confirmed(booking);
    res.json({ ok: true });
  });
}
