import { useState } from 'react';
import { api, localNow } from './api.js';
import { Unlock } from './unlock.jsx';
import { Flake, Loader } from './winter.jsx';
import { SAMPLE_JD, SAMPLE_RESUME } from '../../server/sample.js';
import { buildSlots, toMin, MAX_DAYS } from '../../server/scheduler.js';

const TIMES = [['Morning, 6 am', '06:00'], ['Afternoon, 2 pm', '14:00'], ['Evening, 6 pm', '18:00'], ['Night, 9 pm', '21:00']];
const HOURS = [1, 2, 3, 4, 5, 6, 7, 8];
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

const Say = ({ children }) => <p className="say">{children}</p>;

// A question stands out as a heading, so it cannot be mistaken for something to tap.
const Ask = ({ hint, children }) => (
  <div className="ask">
    <Flake size={30} />
    <div><h2>{children}</h2>{hint && <p>{hint}</p>}</div>
  </div>
);

// What the chosen times really give, worked out by the same code that makes the timetable.
function TimeLeft({ when, ready }) {
  if (!ready) return <p className="notice">Choose your interview date and time to see how long you have.</p>;
  const now = localNow();
  const gap = toMin(when.interviewAt) - toMin(now);
  if (gap <= 0) return <p className="notice">That time has already passed. Choose a later one.</p>;
  if (gap > MAX_DAYS * 1440) return <p className="notice">Choose a date within {MAX_DAYS} days.</p>;
  if (!(when.hoursPerDay >= 0.5 && when.hoursPerDay <= 12)) return <p className="notice">Choose between 0.5 and 12 hours a day.</p>;
  const slots = buildSlots({ ...when, now });
  const study = slots.reduce((sum, s) => sum + toMin(s.end) - toMin(s.start), 0);
  const [h, m] = when.dailyStart.split(':').map(Number);
  const late = 24 - h - m / 60;
  return (
    <>
      <div className="stats" aria-live="polite">
        <div><b>{Math.floor(gap / 1440)}d {Math.floor((gap % 1440) / 60)}h</b>until your interview</div>
        <div><b>{Math.floor(study / 60)}h {study % 60}m</b>of study time, breaks removed</div>
        <div><b>{slots.length}</b>{slots.length === 1 ? 'block' : 'blocks'} over {plural(new Set(slots.map((s) => s.day)).size, 'day')}</div>
      </div>
      {slots.length === 0 && <p className="notice">No study time fits before the interview. Choose an earlier start time.</p>}
      {slots.length > 0 && late < when.hoursPerDay && <p className="notice">Each day's plan stops at midnight, so this start time gives about {plural(Math.round(late * 10) / 10, 'hour')} a day. Start earlier to fit all {when.hoursPerDay}.</p>}
    </>
  );
}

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
  const [date, setDate] = useState('');
  const [time, setTime] = useState('10:00');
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
  // The upload comes before the date question, so until then three days from now is saved.
  const when = () => ({ interviewAt: `${date || localNow(3).slice(0, 10)}T${time || '10:00'}`, dailyStart: start || '18:00', hoursPerDay: Number(hours) });
  const ready = Boolean(date && time && start);
  const canBuild = ready && hours >= 0.5 && hours <= 12 && buildSlots({ ...when(), now: localNow() }).length > 0;

  const upload = (file, job = jd) => run(async () => {
    const form = new FormData();
    form.set('resume', file);
    form.set('jd', job);
    form.set('now', localNow());
    Object.entries(when()).forEach(([k, v]) => form.set(k, v));
    setData(await api('/interviews', { method: 'POST', form }));
    setRemoved(new Set()); setWeak(new Set()); setExtra([]); setStep('found');
  });
  const trySample = () => {
    setJd(SAMPLE_JD); setDate(localNow(3).slice(0, 10));
    upload(new File([SAMPLE_RESUME], 'sample-resume.txt', { type: 'text/plain' }), SAMPLE_JD);
  };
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
      {step === 'upload' && <p><button type="button" className="ghost" disabled={busy} onClick={trySample}>No resume here? Try with a sample</button></p>}
      {step === 'upload' && (
        <details>
          <summary>Add a job description (optional)</summary>
          <textarea rows="4" value={jd} aria-label="Job description" onChange={(e) => setJd(e.target.value)} />
        </details>
      )}

      {data && (
        <>
          <Ask hint="Everything with a tick is in your plan. Tap one to leave it out.">Is this right?</Ask>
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
          <Ask hint="Tap all that apply. I will put them earlier and give them more time.">Which ones are you unsure about?</Ask>
          <Chips options={chipsFor(['experience', 'project', 'skill', 'fundamentals'])} isOn={(id) => weak.has(id)} onTap={flip(weak, setWeak)} />
          {step === 'weak' && <button onClick={() => setStep('time')}>{weak.size ? 'Continue' : 'None, continue'}</button>}
        </>
      )}

      {data && step === 'time' && (
        <>
          <Ask hint="Choose the exact date and time.">When is the interview?</Ask>
          <div className="row">
            <label>Date<input type="date" value={date} min={localNow().slice(0, 10)} max={localNow(MAX_DAYS).slice(0, 10)} onChange={(e) => setDate(e.target.value)} /></label>
            <label>Time<input type="time" value={time} onChange={(e) => setTime(e.target.value)} /></label>
          </div>
          <Ask hint="Tap a usual time, or set your own.">When can you start studying each day?</Ask>
          <Chips options={TIMES} isOn={(v) => start === v} onTap={setStart} />
          <label className="own">Or your exact time<input type="time" value={start} onChange={(e) => setStart(e.target.value)} /></label>
          <Ask hint="Tap one, or type your own. Breaks are included.">How many hours a day?</Ask>
          <Chips options={HOURS.map((h) => [plural(h, 'hour'), h])} isOn={(v) => Number(hours) === v} onTap={setHours} />
          <label className="own">Or your own number<input type="number" min="0.5" max="12" step="0.5" value={hours} onChange={(e) => setHours(e.target.value)} /></label>
          <Ask>Your time</Ask>
          <TimeLeft when={when()} ready={ready} />
          <button onClick={build} disabled={busy || !canBuild}>{busy ? 'Making your plan…' : 'Make my plan'}</button>
        </>
      )}
      {busy && <Loader steps={step === 'time' ? ['Ranking your topics…', 'Writing notes from your resume…', 'Filling your timetable…', 'Nearly there…'] : ['Reading your resume…', 'Finding your projects and experience…', 'Listing your skills…']} />}
      {error && <p className="error" role="alert">{error}</p>}
      {data?.locked && error.includes('Unlock') && <Unlock interviewId={data.id} me={me} onDone={(x) => { setData(x); setError(''); }} />}
    </div>
  );
}
