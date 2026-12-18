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

export function Unlock({ interviewId, me, onDone }) {
  const [error, setError] = useState('');
  const pay = async () => {
    setError('');
    try {
      const order = await api(`/interviews/${interviewId}/order`, { method: 'POST' });
      await loadCheckout();
      new window.Razorpay({
        key: order.keyId, order_id: order.orderId, amount: order.amount, currency: 'INR', name: 'Interview Rescue',
        handler: (reply) => api(`/interviews/${interviewId}/verify`, { method: 'POST', body: reply })
          .then(onDone).catch((e) => setError(e.message)),
      }).open();
    } catch (e) { setError(e.message); }
  };
  const free = async () => {
    setError('');
    try { onDone(await api(`/interviews/${interviewId}/free`, { method: 'POST' })); } catch (e) { setError(e.message); }
  };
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
          {!me.payments && <small> Add Razorpay keys to switch this on.</small>}
        </div>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}
