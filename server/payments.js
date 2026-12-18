import { createHmac, timingSafeEqual } from 'node:crypto';

// Razorpay Standard Checkout. Returns null until both keys are set.
export function razorpay(keyId = process.env.RAZORPAY_KEY_ID, secret = process.env.RAZORPAY_KEY_SECRET) {
  if (!keyId || !secret) return null;
  return {
    keyId,
    async createOrder(amount, receipt) {
      const res = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: {
          Authorization: `Basic ${Buffer.from(`${keyId}:${secret}`).toString('base64')}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ amount, currency: 'INR', receipt }),
      });
      if (!res.ok) throw new Error(`Razorpay order failed: ${res.status}`);
      return (await res.json()).id;
    },
    verify(orderId, paymentId, signature) {
      const expected = createHmac('sha256', secret).update(`${orderId}|${paymentId}`).digest('hex');
      const given = Buffer.from(String(signature));
      return given.length === expected.length && timingSafeEqual(given, Buffer.from(expected));
    },
  };
}
