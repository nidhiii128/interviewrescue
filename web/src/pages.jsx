import { useEffect, useState } from 'react';
import { api } from './api.js';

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

export function Mentors({ admin }) {
  const [mentors, setMentors] = useState([]);
  const [bookings, setBookings] = useState([]);
  const [message, act] = useAction();
  const load = async () => { setMentors(await api('/mentors')); setBookings(await api('/bookings')); };
  useEffect(() => { act(load); }, []);
  const send = (path, method, body, done, form) => act(async () => {
    await api(path, { method, body });
    form?.reset();
    await load();
  }, done);

  return (
    <>
      {message && <p className="toast" role="status">{message}</p>}
      <div className="card">
        <h2>Mock interview with a person</h2>
        {mentors.length === 0 && <p>No mentors are listed yet.</p>}
        {mentors.map((m) => (
          <div key={m.id} className="topic">
            <b>{m.name}</b> · {m.expertise} · ₹{m.price}
            {admin && <> <button className="link" onClick={() => send(`/mentors/${m.id}`, 'DELETE')}>Remove</button></>}
          </div>
        ))}
        {mentors.length > 0 && (
          <form onSubmit={submit((f, form) => send('/bookings', 'POST', f, 'Request sent. Watch this page for the reply.', form))}>
            <label>Mentor<select name="mentorId">{mentors.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
            <label>Preferred date and time<input name="preferred" type="datetime-local" required /></label>
            <label>What do you want to practise?<textarea name="note" rows="2" /></label>
            <button>Request a slot</button>
          </form>
        )}
      </div>
      <div className="card">
        <h2>{admin ? 'All requests' : 'My requests'}</h2>
        {bookings.length === 0 && <p>None yet.</p>}
        {bookings.map((b) => (
          <div key={b.id} className="topic">
            <b>{b.mentor}</b> · {b.preferred.replace('T', ' ')} · {b.status}
            {admin && <div>{b.email}: {b.note}</div>}
            {b.reply && <div>Reply: {b.reply}</div>}
            {admin && (
              <form className="row" onSubmit={submit((f) => send(`/bookings/${b.id}`, 'PATCH', f, 'Saved'))}>
                <select name="status" defaultValue={b.status}>
                  {['requested', 'confirmed', 'declined', 'completed'].map((s) => <option key={s}>{s}</option>)}
                </select>
                <input name="reply" defaultValue={b.reply} placeholder="Meeting link or message" />
                <button>Save</button>
              </form>
            )}
          </div>
        ))}
      </div>
      {admin && (
        <form className="card" onSubmit={submit((f, form) => send('/mentors', 'POST', f, 'Mentor added', form))}>
          <h2>Add a mentor</h2>
          <label>Name<input name="name" required /></label>
          <label>Expertise<input name="expertise" placeholder="Java, DSA, HR" /></label>
          <label>Price in ₹<input name="price" type="number" min="0" required /></label>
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
