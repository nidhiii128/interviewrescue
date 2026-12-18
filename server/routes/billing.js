import { bad } from '../http.js';

export const PRICE_PAISE = 5000;

export function billingRoutes(app, { db, user, own, view, payments, paywall, freeTesting }) {
  // Testing only: unlocks without money and records no payment. paid = 2 marks it.
  app.post('/api/interviews/:id/free', user, (req, res) => {
    const row = own(req);
    if (!freeTesting) throw bad('Free testing is switched off', 403);
    if (!row.paid) db.prepare('UPDATE interviews SET paid = 2 WHERE id = ?').run(row.id);
    res.json(view(own(req)));
  });

  app.post('/api/interviews/:id/order', user, async (req, res) => {
    const row = own(req);
    if (!paywall || row.paid) throw bad('This interview is already unlocked');
    if (!payments) throw bad('Payments are not set up yet', 503);
    const orderId = await payments.createOrder(PRICE_PAISE, `interview-${row.id}`);
    db.prepare("INSERT INTO payments (user_id, interview_id, order_id, amount, status, created) VALUES (?,?,?,?,'created',?)")
      .run(req.userId, row.id, orderId, PRICE_PAISE, Date.now());
    res.json({ orderId, amount: PRICE_PAISE, keyId: payments.keyId });
  });

  app.post('/api/interviews/:id/verify', user, (req, res) => {
    const row = own(req);
    const { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: signature } = req.body ?? {};
    const order = db.prepare('SELECT * FROM payments WHERE order_id = ? AND user_id = ? AND interview_id = ?')
      .get(String(orderId), req.userId, row.id);
    if (!payments || !order || !payments.verify(orderId, paymentId, signature)) throw bad('Payment could not be verified');
    db.prepare("UPDATE payments SET status = 'paid', payment_id = ? WHERE id = ?").run(String(paymentId), order.id);
    db.prepare('UPDATE interviews SET paid = 1 WHERE id = ?').run(row.id);
    res.json(view(own(req)));
  });
}
