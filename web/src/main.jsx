import { createRoot } from 'react-dom/client';
import { useEffect, useState } from 'react';
import { api } from './api.js';
import { Review, Plan } from './plan.jsx';
import { Account, Admin, Mentors } from './pages.jsx';
import { Auth, Verify } from './auth.jsx';
import { Assistant } from './assistant.jsx';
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

function App() {
  const [me, setMe] = useState(undefined);
  const [list, setList] = useState([]);
  const [current, setCurrent] = useState(null);
  const [editing, setEditing] = useState(false);
  const [page, setPage] = useState('home');
  const [adding, setAdding] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const refresh = () => api('/interviews').then((x) => { setList(x); setLoaded(true); }).catch(() => {});
  const load = (reply) => api('/auth/me').then((m) => { setMe({ ...m, testCode: reply?.testCode }); if (m.verified) refresh(); }).catch(() => setMe(null));
  useEffect(() => { load(); }, []);

  if (me === undefined) return null;
  if (!me) return <Auth onDone={load} />;
  if (!me.verified) return <Verify me={me} onDone={load} onLogout={() => api('/auth/logout', { method: 'POST' }).then(() => setMe(null))} />;
  const open = (id) => api(`/interviews/${id}`).then((x) => { setCurrent(x); setEditing(false); });
  const home = () => { setPage('home'); setCurrent(null); setAdding(false); refresh(); };
  const signedOut = () => { setMe(null); setCurrent(null); setPage('home'); setList([]); setLoaded(false); };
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
      {page === 'home' && !current && loaded && (
        <>
          {list.length > 0 && !adding && (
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
          {list.length === 0 || adding
            ? <Assistant me={me} onDone={(x) => { setCurrent(x); setAdding(false); refresh(); }} />
            : <button onClick={() => setAdding(true)}>Prepare for a new interview</button>}
        </>
      )}
      {page === 'home' && current && (!current.built || editing
        ? <Review key={current.id} data={current} me={me} onChange={setCurrent} onBuilt={(x) => { setCurrent(x); setEditing(false); }} />
        : <Plan data={current} me={me} onChange={setCurrent} onEdit={() => setEditing(true)} />)}
    </main>
  );
}

createRoot(document.getElementById('root')).render(<App />);
