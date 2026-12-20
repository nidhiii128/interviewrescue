import { bad, limit } from '../http.js';

const STATUS = ['requested', 'confirmed', 'declined', 'completed'];
const text = (value, max) => String(value ?? '').trim().slice(0, max);

export function mentorRoutes(app, { db, user, admin, payments }) {
  app.get('/api/mentors', user, (req, res) => {
    res.json(db.prepare('SELECT id, name, expertise, about, price FROM mentors WHERE active = 1 ORDER BY name').all());
  });
  app.post('/api/mentors', admin, (req, res) => {
    const name = text(req.body?.name, 80);
    const price = Math.round(Number(req.body?.price));
    if (!name || !(price >= 0)) throw bad('Enter a name and a price');
    // Without a payment account, a student could never pay this price.
    if (price > 0 && !payments) throw bad('Add your Razorpay keys first, or set the price to 0');
    db.prepare('INSERT INTO mentors (name, expertise, about, price) VALUES (?,?,?,?)')
      .run(name, text(req.body?.expertise, 200), text(req.body?.about, 400), price);
    res.json({ ok: true });
  });
  app.delete('/api/mentors/:id', admin, (req, res) => {
    db.prepare('UPDATE mentors SET active = 0 WHERE id = ?').run(Number(req.params.id));
    res.json({ ok: true });
  });

  const list = (where, ...args) => db.prepare(
    `SELECT b.id, m.name AS mentor, b.price, b.paid, b.link, b.preferred, b.note, b.status, b.reply, u.email
     FROM bookings b JOIN mentors m ON m.id = b.mentor_id JOIN users u ON u.id = b.user_id ${where} ORDER BY b.id DESC`,
  ).all(...args);

  app.get('/api/bookings', user, (req, res) => {
    if (req.user.role === 'admin') return res.json(list(''));
    // The meeting link stays hidden until the session is paid for.
    res.json(list('WHERE b.user_id = ?', req.userId).map(({ link, ...b }) =>
      ({ ...b, link: b.status === 'confirmed' && (b.paid || !b.price) ? link : '' })));
  });
  app.post('/api/bookings', user, limit(5, 60 * 60 * 1000, (req) => req.userId), (req, res) => {
    const mentor = db.prepare('SELECT id, price FROM mentors WHERE id = ? AND active = 1').get(Number(req.body?.mentorId));
    const preferred = text(req.body?.preferred, 40);
    if (!mentor || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(preferred)) throw bad('Choose a mentor and a time');
    db.prepare('INSERT INTO bookings (user_id, mentor_id, price, preferred, note) VALUES (?,?,?,?,?)')
      .run(req.userId, mentor.id, mentor.price, preferred, text(req.body?.note, 500));
    res.json({ ok: true });
  });
  app.patch('/api/bookings/:id', admin, (req, res) => {
    if (!STATUS.includes(req.body?.status)) throw bad('Unknown status');
    const link = text(req.body.link, 300);
    if (link && !/^https:\/\/\S+$/.test(link)) throw bad('The meeting link must start with https://');
    if (req.body.status === 'confirmed' && !link) throw bad('Add the meeting link before confirming');
    db.prepare('UPDATE bookings SET status = ?, reply = ?, link = ? WHERE id = ?')
      .run(req.body.status, text(req.body.reply, 500), link, Number(req.params.id));
    res.json({ ok: true });
  });

  // A student pays only after the mentor has agreed to the time.
  const mine = (req) => {
    const booking = db.prepare('SELECT * FROM bookings WHERE id = ? AND user_id = ?').get(Number(req.params.id), req.userId);
    if (!booking) throw bad('Not found', 404);
    return booking;
  };
  app.post('/api/bookings/:id/order', user, limit(20, 60 * 60 * 1000, (req) => req.userId), async (req, res) => {
    const booking = mine(req);
    if (booking.status !== 'confirmed' || booking.paid || !booking.price) throw bad('This session does not need a payment');
    if (!payments) throw bad('Payments are not set up yet', 503);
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
    db.prepare('UPDATE bookings SET paid = 1 WHERE id = ?').run(booking.id);
    res.json({ ok: true });
  });
}
