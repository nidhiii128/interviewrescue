import { useEffect, useState } from 'react';
import { api, localNow } from './api.js';
import { checkout } from './unlock.jsx';
import { Flake, Loader } from './winter.jsx';

function useAction() {
  const [message, setMessage] = useState('');
  const act = async (fn, done) => {
    try { await fn(); setMessage(done ?? ''); } catch (e) { setMessage(e.message); }
  };
  return [message, act];
}
const submit = (fn) => (e) => {
  e.preventDefault();
  fn(Object.fromEntries(new FormData(e.target)), e.target);
};

const rupees = (n) => (n ? `₹${n}` : 'Free');
const when = (s) => new Date(s).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const STAGE = { requested: 'Waiting for the mentor', confirmed: 'Confirmed', declined: 'Declined', completed: 'Completed' };

// A mock interview with a real person: request a time, the mentor confirms, pay, get the link.
export function Mentors({ me }) {
  const admin = me.role === 'admin';
  const [mentors, setMentors] = useState(null);
  const [bookings, setBookings] = useState([]);
  const [chosen, setChosen] = useState(null);
  const [message, act] = useAction();
  const load = async () => { setMentors(await api('/mentors')); setBookings(await api('/bookings')); };
  useEffect(() => { act(load); }, []);
  const send = (path, method, body, done, form) => act(async () => {
    await api(path, { method, body });
    form?.reset();
    await load();
  }, done);
  const pay = (b) => act(async () => {
    const order = await api(`/bookings/${b.id}/order`, { method: 'POST' });
    await checkout(order, (reply) => send(`/bookings/${b.id}/verify`, 'POST', reply, 'Payment received. Your meeting link is below.'));
  });
  if (!mentors) return message ? <p className="error" role="alert">{message}</p> : <Loader />;
  const mentor = mentors.find((m) => m.id === chosen);

  return (
    <>
      {message && <p className="toast" role="status">{message}</p>}
      <div className="card">
        <Flake size={90} className="deco" />
        <h1>Practise with a real person</h1>
        <p className="sub">Choose a mentor and a time. You pay only after they confirm, then you get the meeting link.</p>
        {mentors.length === 0 && <p>No mentors are listed yet.</p>}
        <div className="tiles">
          {mentors.map((m) => (
            <div key={m.id} className={`tile mentor ${m.id === chosen ? 'picked' : ''}`}>
              <b>{m.name}</b>
              <span>{m.expertise}</span>
              {m.about && <p>{m.about}</p>}
              <div className="row spread">
                <strong>{rupees(m.price)}</strong>
                {admin
                  ? <button className="link" onClick={() => confirm(`Remove ${m.name}?`) && send(`/mentors/${m.id}`, 'DELETE')}>Remove</button>
                  : <button aria-pressed={m.id === chosen} onClick={() => setChosen(m.id)}>{m.id === chosen ? 'Chosen' : 'Choose'}</button>}
              </div>
            </div>
          ))}
        </div>
        {mentor && !admin && (
          <form key={mentor.id} onSubmit={submit((f, form) => send('/bookings', 'POST', { ...f, mentorId: mentor.id }, 'Request sent. The reply will show on this page.', form))}>
            <h2 className="gap">Book {mentor.name}</h2>
            <label>Date and time you prefer<input name="preferred" type="datetime-local" min={localNow()} required /></label>
            <label>What do you want to practise?<textarea name="note" rows="2" maxLength="500" placeholder="Java and my project, for a backend role" /></label>
            <button>Request this slot</button>
          </form>
        )}
      </div>
      <div className="card">
        <h2>{admin ? 'All requests' : 'My sessions'}</h2>
        {bookings.length === 0 && <p>None yet.</p>}
        {bookings.map((b) => (
          <div key={b.id} className="topic">
            <div className="row spread">
              <span><b>{b.mentor}</b> · {when(b.preferred)} · {rupees(b.price)}</span>
              <span className={`badge ${b.status === 'confirmed' || b.status === 'completed' ? 'good' : ''}`}>{STAGE[b.status]}{b.paid ? ', paid' : ''}</span>
            </div>
            {admin && <p>{b.email}{b.note && `: ${b.note}`}</p>}
            {!admin && b.reply && <p>{b.reply}</p>}
            {!admin && b.status === 'confirmed' && b.price > 0 && !b.paid && (
              <p><button onClick={() => pay(b)}>Pay {rupees(b.price)} to get the meeting link</button>
                {me.testPayments && <small> Test payment: no real money moves.</small>}</p>
            )}
            {!admin && b.link && <p><a href={b.link} target="_blank" rel="noreferrer">Join the meeting ↗</a></p>}
            {admin && (
              <form className="row" onSubmit={submit((f) => send(`/bookings/${b.id}`, 'PATCH', f, 'Saved'))}>
                <select name="status" aria-label="Status" defaultValue={b.status}>{Object.keys(STAGE).map((s) => <option key={s}>{s}</option>)}</select>
                <input name="link" type="url" aria-label="Meeting link" defaultValue={b.link} placeholder="Meeting link, https://..." />
                <input name="reply" aria-label="Message" defaultValue={b.reply} placeholder="Message to the student" />
                <button>Save</button>
              </form>
            )}
          </div>
        ))}
      </div>
      {admin && (
        <form className="card" onSubmit={submit((f, form) => send('/mentors', 'POST', f, 'Mentor added', form))}>
          <h2>Add a mentor</h2>
          <p className="sub">Add only real people who agreed to be listed.</p>
          <label>Name<input name="name" maxLength="80" required /></label>
          <label>Expertise<input name="expertise" maxLength="200" placeholder="Java, DSA, HR" /></label>
          <label>About<textarea name="about" rows="2" maxLength="400" placeholder="What they do and how they can help" /></label>
          <label>Price in ₹ {!me.payments && '(0 until Razorpay keys are added)'}<input name="price" type="number" min="0" max="10000" defaultValue={me.payments ? '' : 0} required /></label>
          <button>Add</button>
        </form>
      )}
    </>
  );
}

export function Account({ me, onGone }) {
  const [message, act] = useAction();
  return (
    <>
      {message && <p className="toast" role="status">{message}</p>}
      {!me.hasPassword && <div className="card"><h2>{me.email}</h2><p>You sign in with Google.</p></div>}
      {me.hasPassword && <form className="card" onSubmit={submit((f, form) => act(async () => {
        await api('/auth/password', { method: 'POST', body: f });
        form.reset();
      }, 'Password changed. Other devices are logged out.'))}>
        <h2>Change password</h2>
        <p>{me.email}</p>
        <label>Current password<input name="current" type="password" required /></label>
        <label>New password<input name="next" type="password" minLength="8" required /></label>
        <button>Change</button>
      </form>}
      <div className="card">
        <h2>Delete my data</h2>
        <p>Removes your account, resumes, plans and mocks. Payment records are kept without your account.</p>
        <button className="ghost" onClick={() => confirm('Delete everything for good?')
          && act(async () => { await api('/me', { method: 'DELETE' }); onGone(); })}>Delete account</button>
      </div>
    </>
  );
}

const STATS = {
  users: 'Users', activeThisWeek: 'Active this week', returningUsers: 'Came back for another interview',
  plansBuilt: 'Plans built', doneShare: 'Marked blocks done (%)', mocksTaken: 'Mocks taken',
  payingUsers: 'Paying users', revenueRupees: 'Revenue (₹)',
};

export function Admin() {
  const [stats, setStats] = useState(null);
  const [message, act] = useAction();
  useEffect(() => { act(async () => setStats(await api('/admin/stats'))); }, []);
  if (!stats) return <p>{message || 'Loading…'}</p>;
  return (
    <>
      <div className="card">
        <h2>Growth and revenue</h2>
        <div className="stats">
          {Object.entries(STATS).map(([key, label]) => <div key={key}><b>{stats[key]}</b><small>{label}</small></div>)}
        </div>
      </div>
      <div className="card">
        <h2>Reported problems</h2>
        {stats.reports.length === 0 && <p>None.</p>}
        {stats.reports.map((r) => <div key={r.id} className="topic"><b>{r.topic}</b>: {r.comment}</div>)}
      </div>
    </>
  );
}
