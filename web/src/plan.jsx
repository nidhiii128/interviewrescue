import { useEffect, useState } from 'react';
import { api, localNow } from './api.js';
import { Mock } from './mock.jsx';
import { Unlock } from './unlock.jsx';
import { studyUrl } from './study.jsx';
import { Flake, Loader } from './winter.jsx';

export function Review({ data, me, onChange, onBuilt }) {
  const [topics, setTopics] = useState(data.topics);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const edit = (id, patch) => setTopics(topics.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  const build = async () => {
    setBusy(true); setError('');
    try {
      onBuilt(await api(`/interviews/${data.id}/build`, { method: 'POST', body: { topics, now: localNow() } }));
    } catch (e) { setError(e.message); setBusy(false); }
  };
  return (
    <div className="card">
      <h2>Check your topics</h2>
      <p>Remove what is wrong, add what is missing, and say how confident you are.</p>
      {topics.map((t) => (
        <div key={t.id} className="topic">
          <div className="row">
            <input aria-label="Topic name" value={t.name} onChange={(e) => edit(t.id, { name: e.target.value })} />
            <select aria-label={`Confidence in ${t.name}`} value={t.confidence} onChange={(e) => edit(t.id, { confidence: Number(e.target.value) })}>
              <option value="1">1 · No idea</option><option value="2">2 · Weak</option><option value="3">3 · Okay</option>
              <option value="4">4 · Good</option><option value="5">5 · Very sure</option>
            </select>
            <button className="link" onClick={() => setTopics(topics.filter((x) => x.id !== t.id))}>Remove</button>
          </div>
        </div>
      ))}
      <button className="link" onClick={() => setTopics([...topics, { id: Date.now(), name: 'New topic', confidence: 3, questions: [] }])}>+ Add topic</button>
      {data.locked && <Unlock interviewId={data.id} me={me} onDone={(x) => onChange({ ...x, topics })} />}
      {data.built && <p className="notice">Rebuilding replaces your schedule and clears done/missed marks.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {busy && <Loader steps={['Reading your topics…', 'Writing your notes…', 'Filling your timetable…']} />}
      <button onClick={build} disabled={busy}>{busy ? 'Writing notes and scheduling…' : 'Build my plan'}</button>
    </div>
  );
}

const LABEL = { buffer: 'Catch-up / free time', revision: 'Final revision: intro and projects' };

export function Plan({ data, me, onChange, onEdit, onBook }) {
  const [message, setMessage] = useState(data.message ?? '');
  const [mocking, setMocking] = useState(false);
  const topic = new Map(data.topics.map((t) => [t.id, t]));
  const days = Object.groupBy(data.blocks, (b) => b.start.slice(0, 10));
  const study = data.blocks.filter((b) => b.kind === 'study');
  const done = study.filter((b) => b.status === 'done').length;
  const planned = study.filter((b) => b.status !== 'missed').length;
  const now = localNow();
  const dates = Object.keys(days);
  const [picked, setPicked] = useState(null);
  const next = data.blocks.find((b) => b.status === 'active') ?? data.blocks.find((b) => b.status === 'pending' && b.end >= now);
  const day = days[picked] ? picked : next?.start.slice(0, 10) ?? dates[0];
  const daysLeft = Math.max(0, Math.ceil((new Date(data.interviewAt) - Date.now()) / 86400000));
  // Blocks can be finished on the study page, so catch up when this tab is looked at again.
  useEffect(() => {
    const sync = () => document.visibilityState === 'visible' && api(`/interviews/${data.id}`).then(onChange).catch(() => {});
    document.addEventListener('visibilitychange', sync);
    return () => document.removeEventListener('visibilitychange', sync);
  }, [data.id]);
  // Opened before the request, or the browser would block the new tab.
  const openStudy = (b) => window.open(studyUrl(data.id, b.topicId, b.id), '_blank');
  const begin = (b) => { if (b.topicId) openStudy(b); mark(b, 'start'); };
  const mark = async (b, status) => {
    try {
      const next = await api(`/interviews/${data.id}/blocks/${b.id}`, { method: 'POST', body: { status, now: localNow() } });
      setMessage(next.message); onChange(next);
    } catch (e) { setMessage(e.message); }
  };
  const running = data.blocks.some((b) => b.status === 'active');
  const replan = async (pace) => {
    try {
      const next = await api(`/interviews/${data.id}/replan`, { method: 'POST', body: { pace, now: localNow() } });
      setMessage(next.message); onChange(next);
    } catch (e) { setMessage(e.message); }
  };
  const names = (ids) => ids.map((id) => topic.get(id)?.name).join(', ');

  const closeMock = async () => { setMocking(false); onChange(await api(`/interviews/${data.id}`)); };
  if (mocking) return <Mock interviewId={data.id} onClose={closeMock} />;

  return (
    <>
      <div className="card">
        <Flake size={90} className="deco" />
        <h1>{data.title}</h1>
        <p className="sub">{new Date(data.interviewAt).toLocaleString(undefined, { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' })}</p>
        <div className="stats">
          <div><b>{daysLeft}</b>{daysLeft === 1 ? 'day left' : 'days left'}</div>
          <div><b>{done}/{planned}</b>blocks done</div>
          <div><b>{data.topics.length}</b>topics</div>
        </div>
        <div className="meter" role="progressbar" aria-label="Plan progress" aria-valuenow={done} aria-valuemin="0" aria-valuemax={planned}><i style={{ width: `${(100 * done) / (planned || 1)}%` }} /></div>
        {data.skipped.length > 0 && <p className="notice"><b>Left out, not enough time:</b> {names(data.skipped)}. Skim their notes if you can.</p>}
        {data.partial.length > 0 && <p className="notice"><b>Cut short:</b> {names(data.partial)}.</p>}
        <div className="row">
          {!data.locked && <button onClick={() => setMocking(true)}>Practise with AI</button>}
          <button className="ghost" onClick={onBook}>Book a real interviewer</button>
          <button className="link" onClick={onEdit}>Edit topics and rebuild</button>
        </div>
        {data.locked && <Unlock interviewId={data.id} me={me} onDone={onChange} />}
      </div>
      {message && <p className="toast" role="status">{message}</p>}
      <div className="card">
        <h2>Schedule</h2>
        {!data.locked && (
          <div className="row">
            <label>Study / break minutes
              <select value={data.pace} onChange={(e) => replan(e.target.value)}>
                <option value="45/10">45 / 10</option>
                <option value="25/5">25 / 5 (Pomodoro)</option>
                <option value="50/10">50 / 10</option>
              </select>
            </label>
            <button className="ghost" onClick={() => replan(data.pace)}>I'm late: move it to now</button>
          </div>
        )}
        {!data.locked && data.skipped.length > 0 && data.pace !== '25/5' && (
          <p className="notice">{data.skipped.length} topics do not fit. <button className="link" onClick={() => replan('25/5')}>Use shorter blocks to cover more</button></p>
        )}
        <div className="days">
          {dates.map((d) => (
            <button key={d} type="button" className={`day ${d === day ? 'on' : ''}`} aria-pressed={d === day} onClick={() => setPicked(d)}>
              {new Date(`${d}T00:00`).toLocaleDateString(undefined, { weekday: 'short' })}<b>{Number(d.slice(8))}</b>
              {new Date(`${d}T00:00`).toLocaleDateString(undefined, { month: 'short' })}
            </button>
          ))}
        </div>
        {(days[day] ?? []).map((b) => {
          const open = b.status === 'pending' || b.status === 'active';
          return (
            <div key={b.id} className={`block ${b.kind} ${b.status}`}>
              <time>{b.start.slice(11)}–{b.end.slice(11)}</time>
              <span className="name">{b.kind === 'study' ? topic.get(b.topicId)?.name : LABEL[b.kind]}
                {b.status === 'pending' && b.end < now && <small> · overdue</small>}</span>
              <span className="acts">
                {open && b.kind !== 'buffer' && (
                  <>
                    {b.status === 'pending' && !running && <button onClick={() => begin(b)}>Start</button>}
                    {b.kind === 'study' && (running || b.status === 'active') && <button className={b.status === 'active' ? '' : 'ghost'} onClick={() => openStudy(b)}>{b.status === 'active' ? 'Continue' : 'Study'}</button>}
                    <button className="ghost" onClick={() => mark(b, 'done')}>{b.status === 'active' ? 'Finish' : 'Done'}</button>
                    <button className="ghost" onClick={() => mark(b, 'missed')}>Missed</button>
                  </>
                )}
                {!open && <span className={`badge ${b.status === 'done' ? 'good' : 'weak'}`}>{b.status}</span>}
                {!open && b.kind === 'study' && <button className="ghost" onClick={() => openStudy(b)}>Review</button>}
              </span>
            </div>
          );
        })}
        <p>Breaks of {data.pace.split('/')[1]} minutes separate the blocks.</p>
      </div>
      <div className="card">
        <h2>All topics, most important first</h2>
        <p className="sub">Open any topic to learn it, practise questions and find resources.</p>
        <div className="tiles">
          {data.topics.map((t) => (
            <a key={t.id} className="tile" href={studyUrl(data.id, t.id)} target="_blank" rel="noreferrer">
              <b>{t.name}</b>
              <span>{t.notes?.keyPoints.slice(0, 2).join(' · ').slice(0, 90)}</span>
              {t.confidence <= 2 && <span className="badge weak">Weak area</span>}
              {t.inJD && <span className="badge">In job description</span>}
            </a>
          ))}
        </div>
      </div>
    </>
  );
}
