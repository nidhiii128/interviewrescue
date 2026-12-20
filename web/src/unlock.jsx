import { useState } from 'react';
import { api } from './api.js';

const loadCheckout = () => new Promise((resolve, reject) => {
  if (window.Razorpay) return resolve();
  const script = document.createElement('script');
  script.src = 'https://checkout.razorpay.com/v1/checkout.js';
  script.onload = resolve;
  script.onerror = () => reject(new Error('Could not load the payment window'));
  document.body.append(script);
});

// Opens the Razorpay window for an order made by our server, then passes on its signed reply.
export async function checkout(order, onPaid) {
  await loadCheckout();
  new window.Razorpay({ key: order.keyId, order_id: order.orderId, amount: order.amount, currency: 'INR', name: 'FrostPrep', handler: onPaid }).open();
}

export function Unlock({ interviewId, me, onDone }) {
  const [error, setError] = useState('');
  const pay = async () => {
    setError('');
    try {
      const order = await api(`/interviews/${interviewId}/order`, { method: 'POST' });
      await checkout(order, (reply) => api(`/interviews/${interviewId}/verify`, { method: 'POST', body: reply })
        .then(onDone).catch((e) => setError(e.message)));
    } catch (e) { setError(e.message); }
  };
  const free = async () => {
    setError('');
    try { onDone(await api(`/interviews/${interviewId}/free`, { method: 'POST' })); } catch (e) { setError(e.message); }
  };
  // With no payment account connected, a price would be a dead end.
  if (me.freeTesting && !me.payments) {
    return (
      <div className="plan">
        <h3>Everything is free right now</h3>
        <p>Full answers, follow-up questions, a timetable that moves with you, and mock interviews. No payment needed.</p>
        <button onClick={free}>Use free</button>
        {error && <p className="error" role="alert">{error}</p>}
      </div>
    );
  }
  return (
    <div>
      <div className="plans">
        <div className="plan">
          <h3>Free</h3>
          {me.freeTesting ? (
            <>
              <p>Testing access: everything unlocked, no payment.</p>
              <button className="ghost" onClick={free}>Use free</button>
            </>
          ) : <p>Schedule, ranked topics and key points. You already have this.</p>}
        </div>
        <div className="plan paid">
          <h3>Premium · ₹{me.price}</h3>
          <p>Full sample answers, follow-up questions, automatic rescheduling and mock interviews for this interview.</p>
          <button onClick={pay} disabled={!me.payments}>Pay ₹{me.price}</button>
          {!me.payments && <small> Payments are not open yet.</small>}
        </div>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}
