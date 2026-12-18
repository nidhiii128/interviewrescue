import { createRoot } from 'react-dom/client';
import { useEffect, useState } from 'react';
import { api, localNow } from './api.js';
import { Review, Plan } from './plan.jsx';
import { Account, Admin, Mentors } from './pages.jsx';
import { Auth, Verify } from './auth.jsx';
import './styles.css';

function useSubmit() {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async (fn) => {
    setBusy(true); setError('');
    try { await fn(); } catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  return { error, busy, run };
}

function NewInterview({ onCreated }) {
  const { error, busy, run } = useSubmit();
  const submit = (e) => {
    e.preventDefault();
    const form = new FormData(e.target);
    if (!form.get('resume')?.size) form.delete('resume');
    form.set('now', localNow());
    run(async () => onCreated(await api('/interviews', { method: 'POST', form })));
  };
  return (
    <form onSubmit={submit} className="card">
      <h2>New interview</h2>
      <label>Company or role<input name="title" placeholder="TCS Digital" /></label>
      <label>Resume (PDF, DOCX or TXT)<input name="resume" type="file" accept=".pdf,.docx,.txt" /></label>
      <label>…or paste its text<textarea name="resumeText" rows="6" /></label>
      <label>Job description (optional)<textarea name="jd" rows="4" /></label>
      <div className="row">
        <label>Interview date and time<input name="interviewAt" type="datetime-local" min={localNow()} defaultValue={`${localNow(3).slice(0, 10)}T10:00`} required /></label>
        <label>I can start studying at<input name="dailyStart" type="time" defaultValue="18:00" required /></label>
        <label>Free hours a day<input name="hoursPerDay" type="number" min="0.5" max="12" step="0.5" defaultValue="4" required /></label>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <button disabled={busy}>{busy ? 'Reading your resume…' : 'Find my topics'}</button>
    </form>
  );
}

function App() {
  const [me, setMe] = useState(undefined);
  const [list, setList] = useState([]);
  const [current, setCurrent] = useState(null);
  const [editing, setEditing] = useState(false);
  const [page, setPage] = useState('home');
  const refresh = () => api('/interviews').then(setList).catch(() => {});
  const load = (reply) => api('/auth/me').then((m) => { setMe({ ...m, testCode: reply?.testCode }); if (m.verified) refresh(); }).catch(() => setMe(null));
  useEffect(() => { load(); }, []);

  if (me === undefined) return null;
  if (!me) return <Auth onDone={load} />;
  if (!me.verified) return <Verify me={me} onDone={load} onLogout={() => api('/auth/logout', { method: 'POST' }).then(() => setMe(null))} />;
  const open = (id) => api(`/interviews/${id}`).then((x) => { setCurrent(x); setEditing(false); });
  const home = () => { setPage('home'); setCurrent(null); refresh(); };
  const signedOut = () => { setMe(null); setCurrent(null); setPage('home'); setList([]); };
  const logout = () => api('/auth/logout', { method: 'POST' }).then(signedOut);
  const remove = (id) => confirm('Delete this interview and its plan?')
    && api(`/interviews/${id}`, { method: 'DELETE' }).then(refresh);
  const tab = (id, label) => <button className={`link ${page === id ? 'on' : ''}`} onClick={() => setPage(id)}>{label}</button>;

  return (
    <main>
      <header>
        <button className="link brand" onClick={home}>Interview Rescue</button>
        <nav>{tab('mentors', 'Mentors')}{tab('account', 'Account')}{me.role === 'admin' && tab('admin', 'Admin')}<button className="link" onClick={logout}>Log out</button></nav>
      </header>
      {!me.ai && <p className="notice">Basic mode: topics and notes come from built-in templates. Add an AI key for notes written from your resume.</p>}
      {page === 'mentors' && <Mentors admin={me.role === 'admin'} />}
      {page === 'account' && <Account me={me} onGone={signedOut} />}
      {page === 'admin' && <Admin />}
      {page === 'home' && !current && (
        <>
          {list.length > 0 && (
            <div className="card">
              <h2>My interviews</h2>
              {list.map((i) => (
                <div key={i.id} className="row">
                  <button className="link" onClick={() => open(i.id)}>{i.title} — {i.interviewAt.replace('T', ' ')}</button>
                  <button className="link" aria-label={`Delete ${i.title}`} onClick={() => remove(i.id)}>✕</button>
                </div>
              ))}
            </div>
          )}
          <NewInterview onCreated={setCurrent} />
        </>
      )}
      {page === 'home' && current && (!current.built || editing
        ? <Review key={current.id} data={current} me={me} onChange={setCurrent} onBuilt={(x) => { setCurrent(x); setEditing(false); }} />
        : <Plan data={current} me={me} onChange={setCurrent} onEdit={() => setEditing(true)} />)}
    </main>
  );
}

createRoot(document.getElementById('root')).render(<App />);
