import { bad, limit } from '../http.js';

const STATUS = ['requested', 'confirmed', 'declined', 'completed'];
const text = (value, max) => String(value ?? '').trim().slice(0, max);

export function mentorRoutes(app, { db, user, admin }) {
  app.get('/api/mentors', user, (req, res) => {
    res.json(db.prepare('SELECT id, name, expertise, price FROM mentors WHERE active = 1 ORDER BY name').all());
  });
  app.post('/api/mentors', admin, (req, res) => {
    const name = text(req.body?.name, 80);
    const price = Math.round(Number(req.body?.price));
    if (!name || !(price >= 0)) throw bad('Enter a name and a price');
    db.prepare('INSERT INTO mentors (name, expertise, price) VALUES (?,?,?)').run(name, text(req.body?.expertise, 200), price);
    res.json({ ok: true });
  });
  app.delete('/api/mentors/:id', admin, (req, res) => {
    db.prepare('UPDATE mentors SET active = 0 WHERE id = ?').run(Number(req.params.id));
    res.json({ ok: true });
  });

  const list = (where, ...args) => db.prepare(
    `SELECT b.id, m.name AS mentor, m.price, b.preferred, b.note, b.status, b.reply, u.email
     FROM bookings b JOIN mentors m ON m.id = b.mentor_id JOIN users u ON u.id = b.user_id ${where} ORDER BY b.id DESC`,
  ).all(...args);

  app.get('/api/bookings', user, (req, res) => {
    res.json(req.user.role === 'admin' ? list('') : list('WHERE b.user_id = ?', req.userId));
  });
  app.post('/api/bookings', user, limit(5, 60 * 60 * 1000, (req) => req.userId), (req, res) => {
    const mentor = db.prepare('SELECT id FROM mentors WHERE id = ? AND active = 1').get(Number(req.body?.mentorId));
    const preferred = text(req.body?.preferred, 40);
    if (!mentor || !preferred) throw bad('Choose a mentor and a time');
    db.prepare('INSERT INTO bookings (user_id, mentor_id, preferred, note) VALUES (?,?,?,?)')
      .run(req.userId, mentor.id, preferred, text(req.body?.note, 500));
    res.json({ ok: true });
  });
  app.patch('/api/bookings/:id', admin, (req, res) => {
    if (!STATUS.includes(req.body?.status)) throw bad('Unknown status');
    db.prepare('UPDATE bookings SET status = ?, reply = ? WHERE id = ?')
      .run(req.body.status, text(req.body.reply, 500), Number(req.params.id));
    res.json({ ok: true });
  });
}
