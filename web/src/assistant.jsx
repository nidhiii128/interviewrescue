import { useState } from 'react';
import { api, localNow } from './api.js';
import { Unlock } from './unlock.jsx';
import { Flake, Loader } from './winter.jsx';

const DATES = [['Tomorrow', 1], ['In 3 days', 3], ['In 1 week', 7], ['In 2 weeks', 14]];
const TIMES = [['Morning, 6 am', '06:00'], ['Afternoon, 2 pm', '14:00'], ['Evening, 6 pm', '18:00'], ['Night, 9 pm', '21:00']];
const HOURS = [1, 2, 4, 6];

const Say = ({ children }) => <div className="say">{children}</div>;

function Chips({ options, isOn, onTap }) {
  return (
    <div className="chips">
      {options.map(([label, value]) => (
        <button key={value} type="button" className={`chip ${isOn(value) ? 'on' : ''}`} aria-pressed={isOn(value)} onClick={() => onTap(value)}>{label}</button>
      ))}
    </div>
  );
}

// A guided chat: upload, check what was found, tap weak areas, pick a time. Nothing has to be typed.
export function Assistant({ me, onDone }) {
  const [data, setData] = useState(null);
  const [step, setStep] = useState('upload');
  const [removed, setRemoved] = useState(new Set());
  const [weak, setWeak] = useState(new Set());
  const [days, setDays] = useState(3);
  const [start, setStart] = useState('18:00');
  const [hours, setHours] = useState(4);
  const [jd, setJd] = useState('');
  const [extra, setExtra] = useState([]);
  const [skill, setSkill] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const flip = (set, update) => (id) => {
    const next = new Set(set);
    if (!next.delete(id)) next.add(id);
    update(next);
  };
  const run = async (fn) => {
    setBusy(true); setError('');
    try { await fn(); } catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  const when = () => ({ interviewAt: `${localNow(days).slice(0, 10)}T10:00`, dailyStart: start, hoursPerDay: hours });

  const upload = (file) => run(async () => {
    const form = new FormData();
    form.set('resume', file);
    form.set('jd', jd);
    form.set('now', localNow());
    Object.entries(when()).forEach(([k, v]) => form.set(k, v));
    setData(await api('/interviews', { method: 'POST', form }));
    setRemoved(new Set()); setWeak(new Set()); setExtra([]); setStep('found');
  });
  const all = [...(data?.topics ?? []), ...extra];
  const kept = all.filter((t) => !removed.has(t.id));
  // Skills the reader missed. Negative ids mark them as new; the server numbers them.
  const addSkill = () => {
    const name = skill.trim();
    if (!name) return;
    if (!all.some((t) => t.name.toLowerCase() === name.toLowerCase())) setExtra([...extra, { id: -(extra.length + 1), name, category: 'skill' }]);
    setSkill('');
  };
  const build = () => run(async () => {
    const topics = kept.map((t) => ({ ...t, confidence: weak.has(t.id) ? 1 : 3 }));
    onDone(await api(`/interviews/${data.id}/build`, { method: 'POST', body: { topics, schedule: when(), now: localNow() } }));
  });

  const chipsFor = (categories) => kept.filter((t) => categories.includes(t.category))
    .map((t) => [t.name.replace(/^(Project|Experience): /, ''), t.id]);
  const found = [['Experience', ['experience']], ['Projects', ['project']], ['Skills', ['skill']]];

  return (
    <div className="card assistant">
      <Flake size={90} className="deco" />
      <h1>Let's get you ready</h1>
      <Say>Hi! Upload your resume and I will plan your preparation. You only need to tap after this.</Say>
      <label className="upload">
        <span>{data ? 'Upload a different resume' : 'Upload resume (PDF, DOCX or TXT)'}</span>
        <input type="file" accept=".pdf,.docx,.txt" disabled={busy} onChange={(e) => e.target.files[0] && upload(e.target.files[0])} />
      </label>
      {step === 'upload' && (
        <details>
          <summary>Add a job description (optional)</summary>
          <textarea rows="4" value={jd} aria-label="Job description" onChange={(e) => setJd(e.target.value)} />
        </details>
      )}

      {data && (
        <>
          <Say>Here is what I found. Tap anything you do not want to prepare.</Say>
          {found.map(([title, categories]) => (
            <div key={title}>
              <h3>{title}</h3>
              {all.some((t) => categories.includes(t.category)) ? (
                <Chips
                  options={all.filter((t) => categories.includes(t.category)).map((t) => [t.name.replace(/^(Project|Experience): /, ''), t.id])}
                  isOn={(id) => !removed.has(id)} onTap={flip(removed, setRemoved)}
                />
              ) : <p><small>Nothing found here. Check that your resume has this heading.</small></p>}
            </div>
          ))}
          <div className="add">
            <input value={skill} maxLength="100" placeholder="Missed a skill? Type it here" aria-label="Add a skill"
              onChange={(e) => setSkill(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addSkill()} />
            <button type="button" className="ghost" onClick={addSkill} disabled={!skill.trim()}>Add</button>
          </div>
          <p><small>I will also cover your introduction, core subjects and HR questions.</small></p>
          {step === 'found' && <button onClick={() => setStep('weak')}>Looks right</button>}
        </>
      )}

      {data && (step === 'weak' || step === 'time') && (
        <>
          <Say>Which ones are you unsure about? I will put them earlier and give them more weight.</Say>
          <Chips options={chipsFor(['experience', 'project', 'skill', 'fundamentals'])} isOn={(id) => weak.has(id)} onTap={flip(weak, setWeak)} />
          {step === 'weak' && <button onClick={() => setStep('time')}>{weak.size ? 'Continue' : 'None, continue'}</button>}
        </>
      )}

      {data && step === 'time' && (
        <>
          <Say>When is the interview?</Say>
          <Chips options={DATES} isOn={(v) => days === v} onTap={setDays} />
          <Say>When can you start studying each day?</Say>
          <Chips options={TIMES} isOn={(v) => start === v} onTap={setStart} />
          <Say>How many hours a day?</Say>
          <Chips options={HOURS.map((h) => [`${h} h`, h])} isOn={(v) => hours === v} onTap={setHours} />
          <button onClick={build} disabled={busy}>{busy ? 'Making your plan…' : 'Make my plan'}</button>
        </>
      )}
      {busy && <Loader steps={step === 'time' ? ['Ranking your topics…', 'Writing notes from your resume…', 'Filling your timetable…', 'Nearly there…'] : ['Reading your resume…', 'Finding your projects and experience…', 'Listing your skills…']} />}
      {error && <p className="error" role="alert">{error}</p>}
      {data?.locked && error.includes('Unlock') && <Unlock interviewId={data.id} me={me} onDone={(x) => { setData(x); setError(''); }} />}
    </div>
  );
}
