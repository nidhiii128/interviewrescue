import { createRoot } from 'react-dom/client';
import { useEffect, useState } from 'react';
import { api } from './api.js';
import { Review, Plan } from './plan.jsx';
import { Account, Admin } from './pages.jsx';
import { Mentors } from './mentors.jsx';
import { Auth, Verify } from './auth.jsx';
import { Assistant } from './assistant.jsx';
import { Landing } from './landing.jsx';
import { Study } from './study.jsx';
import { Flake, Loader, Scene } from './winter.jsx';
import '@fontsource-variable/outfit';
import './styles.css';

// A study page opens in its own tab, with the topic in the address.
const link = Object.fromEntries([...new URLSearchParams(location.search)].map(([k, v]) => [k, Number(v)]));

function App() {
  const [me, setMe] = useState(undefined);
  const [list, setList] = useState([]);
  const [current, setCurrent] = useState(null);
  const [editing, setEditing] = useState(false);
  const [page, setPage] = useState('home');
  const [gate, setGate] = useState(null); // null = landing page, then true for sign up or false for log in
  const [adding, setAdding] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const refresh = () => api('/interviews').then((x) => { setList(x); setLoaded(true); }).catch(() => {});
  const load = (reply) => api('/auth/me').then((m) => { setMe({ ...m, testCode: reply?.testCode }); if (m.verified) refresh(); }).catch(() => setMe(null));
  useEffect(() => { load(); }, []);

  if (me === undefined) return <Loader />;
  if (!me && gate === null && !link.topic) return <Landing onStart={setGate} />;
  if (!me) return <Auth startWithSignup={gate === true} onBack={() => setGate(null)} onDone={load} />;
  if (!me.verified) return <Verify me={me} onDone={load} onLogout={() => api('/auth/logout', { method: 'POST' }).then(() => setMe(null))} />;
  if (link.interview && link.topic) {
    return (
      <main>
        <header>
          <a className="back" href="/"><Flake size={26} /> FrostPrep</a>
          <button className="ghost" onClick={() => { window.close(); location.href = '/'; }}>Back to my plan</button>
        </header>
        <Study interviewId={link.interview} topicId={link.topic} blockId={link.block} me={me} />
      </main>
    );
  }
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
        <button className="link brand" onClick={home}><Flake size={28} /> FrostPrep</button>
        <nav>{tab('mentors', 'Interviewers')}{tab('account', 'Account')}{me.role === 'admin' && tab('admin', 'Admin')}<button className="link" onClick={logout}>Log out</button></nav>
      </header>
      {!me.ai && <p className="notice">Basic mode: topics and notes come from built-in templates. Add an AI key for notes written from your resume.</p>}
      {page === 'mentors' && <Mentors me={me} plans={list} planId={current?.id} />}
      {page === 'account' && <Account me={me} onGone={signedOut} />}
      {page === 'admin' && <Admin />}
      {page === 'home' && !current && !loaded && <Loader />}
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
        : <Plan data={current} me={me} onChange={setCurrent} onEdit={() => setEditing(true)} onBook={() => { setPage('mentors'); window.scrollTo(0, 0); }} />)}
    </main>
  );
}

createRoot(document.getElementById('root')).render(<><Scene /><App /></>);
