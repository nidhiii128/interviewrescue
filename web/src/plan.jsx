import { Fragment } from 'react';
import { useState } from 'react';
import { api, localNow } from './api.js';
import { Mock } from './mock.jsx';
import { Unlock } from './unlock.jsx';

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
      <button onClick={build} disabled={busy}>{busy ? 'Writing notes and scheduling…' : 'Build my plan'}</button>
    </div>
  );
}

const LABEL = { buffer: 'Catch-up / free time', revision: 'Final revision: intro and projects' };

// What to do inside one study block.
function Cover({ topic, locked, studying }) {
  return (
    <details className="cover" open={studying}>
      <summary>What to cover</summary>
      <b>Revise</b>
      <ul>{topic.notes.keyPoints.map((k) => <li key={k}>{k}</li>)}</ul>
      {!locked && topic.notes.sampleAnswer && (
        <>
          <b>How to explain it</b>
          <p className="answer">{topic.notes.sampleAnswer}</p>
        </>
      )}
      <b>Then answer these aloud (last third of the block)</b>
      {locked ? <p><i>Unlock to see the follow-up questions.</i></p> : <ul>{topic.notes.followUps.map((k) => <li key={k}>{k}</li>)}</ul>}
    </details>
  );
}

export function Plan({ data, me, onChange, onEdit }) {
  const [message, setMessage] = useState(data.message ?? '');
  const [mocking, setMocking] = useState(false);
  const topic = new Map(data.topics.map((t) => [t.id, t]));
  const days = Object.groupBy(data.blocks, (b) => b.start.slice(0, 10));
  const study = data.blocks.filter((b) => b.kind === 'study');
  const done = study.filter((b) => b.status === 'done').length;
  const planned = study.filter((b) => b.status !== 'missed').length;
  const now = localNow();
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

  const report = async (name) => {
    const comment = prompt(`What is wrong in the notes for "${name}"?`);
    if (!comment) return;
    try {
      await api(`/interviews/${data.id}/reports`, { method: 'POST', body: { topic: name, comment } });
      setMessage('Thanks, the problem was reported.');
    } catch (e) { setMessage(e.message); }
  };
  const closeMock = async () => { setMocking(false); onChange(await api(`/interviews/${data.id}`)); };
  if (mocking) return <Mock interviewId={data.id} onClose={closeMock} />;

  return (
    <>
      <div className="card">
        <h2>{data.title}</h2>
        <p>Interview: {data.interviewAt.replace('T', ' ')} · {done} of {planned} study blocks done</p>
        <progress value={done} max={planned || 1} />
        {data.skipped.length > 0 && <p className="notice"><b>Left out, not enough time:</b> {names(data.skipped)}. Skim their notes if you can.</p>}
        {data.partial.length > 0 && <p className="notice"><b>Cut short:</b> {names(data.partial)}.</p>}
        <div className="row">
          {!data.locked && <button onClick={() => setMocking(true)}>Take a mock interview</button>}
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
        {Object.entries(days).map(([day, blocks]) => (
          <section key={day}>
            <h3>{new Date(`${day}T00:00`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' })}</h3>
            {blocks.map((b) => (
              <Fragment key={b.id}>
              <div className={`block ${b.kind} ${b.status}`}>
                <time>{b.start.slice(11)}–{b.end.slice(11)}</time>
                <span>{b.kind === 'study' ? topic.get(b.topicId)?.name : LABEL[b.kind]}
                  {b.status === 'pending' && b.end < now && <em> · overdue</em>}</span>
                {(b.status === 'pending' || b.status === 'active') && b.kind !== 'buffer' ? (
                  <span>
                    {b.status === 'pending' && !running && <button onClick={() => mark(b, 'start')}>Start</button>}{' '}
                    <button className={b.status === 'active' ? '' : 'ghost'} onClick={() => mark(b, 'done')}>{b.status === 'active' ? 'Finish' : 'Done'}</button>{' '}
                    <button className="ghost" onClick={() => mark(b, 'missed')}>Missed</button>
                  </span>
                ) : <small>{b.status === 'pending' ? '' : b.status}</small>}
              </div>
              {b.kind === 'study' && topic.get(b.topicId)?.notes && (
                <Cover topic={topic.get(b.topicId)} locked={data.locked} studying={b.status === 'active'} />
              )}
              </Fragment>
            ))}
          </section>
        ))}
        <p>Breaks of {data.pace.split('/')[1]} minutes separate the blocks.</p>
      </div>
      <div className="card">
        <h2>Notes, most important first</h2>
        {data.topics.map((t) => (
          <details key={t.id}>
            <summary>{t.name} <small>{t.inJD ? '· in job description' : ''} {t.confidence <= 2 ? '· weak area' : ''} {t.category === 'intro' ? '· asked first' : ''}</small></summary>
            <ul>{t.notes?.keyPoints.map((k) => <li key={k}>{k}</li>)}</ul>
            {data.locked ? <p><i>Unlock to see the sample answer and follow-ups.</i></p> : (
              <>
                <p className="answer">{t.notes?.sampleAnswer}</p>
                <b>Likely follow-ups</b>
                <ul>{t.notes?.followUps.map((k) => <li key={k}>{k}</li>)}</ul>
              </>
            )}
            <button className="link" onClick={() => report(t.name)}>Report a problem</button>
          </details>
        ))}
      </div>
    </>
  );
}
