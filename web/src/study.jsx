import { useEffect, useState } from 'react';
import { api, localNow } from './api.js';
import { Unlock } from './unlock.jsx';
import { Blanket } from './blanket.jsx';
import { Flake, Loader } from './winter.jsx';

// The address of a study page, which opens in its own tab.
export const studyUrl = (interviewId, topicId, blockId) =>
  `/?interview=${interviewId}&topic=${topicId}${blockId ? `&block=${blockId}` : ''}`;

const steps = (name) => [
  `Opening ${name}…`, 'Writing your lesson…', 'Picking the questions interviewers ask most…', 'Writing the answers…', 'Nearly there, polishing the ice…',
];

export function Study({ interviewId, topicId, blockId, me }) {
  const [guide, setGuide] = useState(null);
  const [plan, setPlan] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [sections, setSections] = useState([]);
  const [known, setKnown] = useState([]);
  const [open, setOpen] = useState(0);
  const [at, setAt] = useState(0);
  const [shown, setShown] = useState(false);
  const [blanket, setBlanket] = useState(false);
  const base = `/interviews/${interviewId}`;

  const load = async () => {
    setGuide(null); setError('');
    try {
      const g = await api(`${base}/study/${topicId}`);
      const first = g.sections.findIndex((_, i) => !g.progress.sections.includes(i));
      setSections(g.progress.sections); setKnown(g.progress.known); setOpen(first); setGuide(g);
      document.title = `${g.topic.name} · FrostPrep`;
    } catch (e) { setError(e.message); }
  };
  useEffect(() => { load(); api(base).then(setPlan).catch(() => {}); }, []);

  if (error) return <div className="card center"><h2>{error}</h2><button onClick={load}>Try again</button></div>;
  if (!guide) return <Loader steps={steps(plan?.topics.find((t) => t.id === topicId)?.name ?? 'your topic')} />;

  const save = (s, k) => {
    setSections(s); setKnown(k);
    if (!guide.basic) api(`${base}/study/${topicId}`, { method: 'PUT', body: { sections: s, known: k } }).catch((e) => setMessage(e.message));
  };
  const toggle = (i) => {
    const next = sections.includes(i) ? sections.filter((x) => x !== i) : [...sections, i];
    save(next, known);
    if (next.includes(i)) setOpen(guide.sections.findIndex((_, n) => !next.includes(n)));
  };
  const go = (i) => { setAt(i); setShown(false); };
  const rate = (knew) => {
    save(sections, knew ? [...new Set([...known, at])] : known.filter((x) => x !== at));
    go((at + 1) % guide.questions.length);
  };
  const block = plan?.blocks.find((b) => b.id === blockId);
  const finish = async () => {
    try {
      const next = await api(`${base}/blocks/${blockId}`, { method: 'POST', body: { status: 'done', now: localNow() } });
      setPlan(next); setMessage('Block finished. Your timetable is updated.');
    } catch (e) { setMessage(e.message); }
  };
  const report = async () => {
    const comment = prompt('What is wrong on this page?');
    if (!comment) return;
    try {
      await api(`${base}/reports`, { method: 'POST', body: { topic: guide.topic.name, comment } });
      setMessage('Thanks, the problem was reported.');
    } catch (e) { setMessage(e.message); }
  };
  const q = guide.questions[at];
  const percent = Math.round((100 * (sections.length + known.length)) / (guide.sections.length + guide.questions.length));

  return (
    <div className="study">
      <section className="card hero">
        <Flake size={110} className="deco" />
        <span className="badge">{guide.topic.category}</span>
        <h1>{guide.topic.name}</h1>
        <p className="lead">{guide.overview}</p>
        {guide.whyAsked && <p><b>What interviewers check:</b> {guide.whyAsked}</p>}
        <div className="meter" role="progressbar" aria-label="Topic progress" aria-valuenow={percent} aria-valuemin="0" aria-valuemax="100"><i style={{ width: `${percent}%` }} /></div>
        <div className="row spread">
          <span>{percent}% ready · {sections.length}/{guide.sections.length} parts · {known.length}/{guide.questions.length} questions</span>
          {block?.status === 'active' && <button onClick={finish}>Finish this block ({block.end.slice(11)})</button>}
          {block?.status === 'done' && <span className="badge good">Block done</span>}
        </div>
      </section>
      <section className="card cosy">
        <div><h2>Too cold to type?</h2><p>Blanket Mode reads each question aloud, waits while you answer, then tells you the answer. Hands stay warm.</p></div>
        <button onClick={() => setBlanket(true)}>Start Blanket Mode</button>
      </section>
      {blanket && <Blanket path={`${base}/study/${topicId}`} questions={guide.questions} first={at} onClose={() => setBlanket(false)} />}
      {message && <p className="toast" role="status">{message}</p>}
      {guide.basic && <p className="notice">The AI is busy, so this is a short version. <button className="link" onClick={load}>Try the full lesson again</button></p>}
      <nav className="jump"><a href="#learn">Learn</a><a href="#practise">Practise</a>{guide.deeper.length > 0 && <a href="#deeper">Go deeper</a>}<a href="#resources">Resources</a></nav>

      <section className="card" id="learn">
        <h2>Learn it, one part at a time</h2>
        {guide.sections.map((s, i) => {
          const done = sections.includes(i);
          return (
            <div key={i} className={`part ${done ? 'done' : ''}`}>
              <button type="button" className="part-head" aria-expanded={open === i} onClick={() => setOpen(open === i ? -1 : i)}>
                <span className="num">{done ? '✓' : i + 1}</span><span>{s.title}</span><span className="caret">{open === i ? '−' : '+'}</span>
              </button>
              {open === i && (
                <div className="part-body">
                  <p>{s.explanation}</p>
                  {s.points.length > 0 && <ul>{s.points.map((p, n) => <li key={n}>{p}</li>)}</ul>}
                  {s.code && <pre><code>{s.code}</code></pre>}
                  {s.tip && <p className="tip"><b>Interview tip:</b> {s.tip}</p>}
                  <button onClick={() => toggle(i)}>{done ? 'Mark as not done' : 'Done, next part'}</button>
                </div>
              )}
            </div>
          );
        })}
        {guide.tools.length > 0 && (
          <>
            <h3>Libraries and features to know</h3>
            <div className="tiles">{guide.tools.map((t, i) => <div key={i} className="tile"><b>{t.name}</b><span>{t.use}</span></div>)}</div>
          </>
        )}
      </section>

      <section className="card" id="practise">
        <h2>Practise: {guide.total} commonly asked questions</h2>
        <div className="dots">
          {guide.questions.map((_, i) => (
            <button key={i} type="button" aria-label={`Question ${i + 1}${known.includes(i) ? ', known' : ''}`} aria-current={i === at}
              className={`dot ${known.includes(i) ? 'known' : ''} ${i === at ? 'now' : ''}`} onClick={() => go(i)}>{i + 1}</button>
          ))}
        </div>
        <div className="quiz" key={at}>
          <span className={`badge ${q.level}`}>{q.level}</span>
          <h3>{q.question}</h3>
          {!shown ? (
            <>
              <p>Think about it, say your answer aloud, then check.</p>
              <button onClick={() => setShown(true)}>Reveal answer</button>
            </>
          ) : (
            <>
              <p className="answer reveal">{q.answer}</p>
              <div className="row">
                <button onClick={() => rate(true)}>I knew it</button>
                <button className="ghost" onClick={() => rate(false)}>Ask me again later</button>
              </div>
            </>
          )}
        </div>
        {guide.locked && (
          <>
            <p className="notice">You can see {guide.questions.length} of {guide.total} questions. Unlock the rest and the deeper follow-ups here.</p>
            <Unlock interviewId={interviewId} me={me} onDone={load} />
          </>
        )}
      </section>

      {guide.deeper.length > 0 && (
        <section className="card" id="deeper">
          <h2>Go deeper: follow-up questions</h2>
          {guide.deeper.map((d, i) => <details key={i}><summary>{d.question}</summary><p>{d.hint}</p></details>)}
        </section>
      )}
      <section className="card" id="resources">
        <h2>Resources, if you want more</h2>
        <div className="tiles">
          {guide.resources.map((r) => <a key={r.url} className="tile" href={r.url} target="_blank" rel="noreferrer"><b>{r.title} ↗</b><span>{new URL(r.url).hostname.replace('www.', '')}</span></a>)}
        </div>
        <p><small>Lessons and answers are written by AI, so check anything important. <button className="link" onClick={report}>Report a problem</button></small></p>
      </section>
    </div>
  );
}
