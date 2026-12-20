import { useEffect, useState } from 'react';
import { api } from './api.js';
import { checkout } from './unlock.jsx';
import { submit, useAction } from './pages.jsx';
import { Calendar, googleCalendar, indiaNow, timeUntil } from './calendar.jsx';
import { Flake, Loader } from './winter.jsx';

const rupees = (n) => (n ? `₹${n}` : 'Free');
const show = (s, options) => new Date(s).toLocaleString(undefined, options);
const when = (s) => `${show(s, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })} IST`;
const clock = (s) => show(s, { hour: 'numeric', minute: '2-digit' });
const STAGE = { unpaid: 'Waiting for payment', confirmed: 'Confirmed', completed: 'Completed', cancelled: 'Cancelled', refund: 'Refund due' };
const clean = (name) => name.replace(/^(Project|Experience): /, '');

const Ask = ({ hint, children }) => <div className="ask"><Flake size={28} /><div><h2>{children}</h2>{hint && <p>{hint}</p>}</div></div>;
const Chip = ({ on, onClick, children }) => <button type="button" className={`chip ${on ? 'on' : ''}`} aria-pressed={on} onClick={onClick}>{children}</button>;

function Book({ mentor, plans, first, onBooked, act }) {
  const days = Object.groupBy(mentor.slots, (s) => s.start.slice(0, 10));
  const [day, setDay] = useState(Object.keys(days)[0]);
  const [slot, setSlot] = useState(null);
  const [planId, setPlanId] = useState(first ?? plans[0]?.id ?? null);
  const [plan, setPlan] = useState(null);
  const [topics, setTopics] = useState([]);
  const [share, setShare] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (planId) act(async () => {
      const p = await api(`/interviews/${planId}`);
      setPlan(p); setTopics(p.topics.filter((t) => t.confidence <= 2).map((t) => t.name).slice(0, 12));
    });
  }, [planId]);
  const flip = (name) => setTopics(topics.includes(name) ? topics.filter((x) => x !== name) : [...topics, name].slice(0, 12));
  const book = async () => {
    setBusy(true);
    await act(async () => onBooked(await api('/bookings', { method: 'POST', body: { slotId: slot, interviewId: planId, topics, note, share } })));
    setBusy(false);
  };
  return (
    <section className="card" id="book">
      <h1>Book {mentor.name}</h1>
      <p className="sub">{mentor.minutes} minutes · {rupees(mentor.price)}</p>
      <Ask hint="Times are in Indian time.">Choose a time</Ask>
      <div className="days">
        {Object.keys(days).map((d) => (
          <button key={d} type="button" className={`day ${d === day ? 'on' : ''}`} aria-pressed={d === day} onClick={() => { setDay(d); setSlot(null); }}>
            {show(`${d}T00:00`, { weekday: 'short' })}<b>{Number(d.slice(8))}</b>{show(`${d}T00:00`, { month: 'short' })}
          </button>
        ))}
      </div>
      <div className="chips">{(days[day] ?? []).map((s) => <Chip key={s.id} on={slot === s.id} onClick={() => setSlot(s.id)}>{clock(s.start)}</Chip>)}</div>
      {plan && (
        <>
          <Ask hint="Your weak areas are already ticked. Tap to add or remove.">What should they ask you about?</Ask>
          {plans.length > 1 && (
            <label>From this plan<select value={planId} onChange={(e) => setPlanId(Number(e.target.value))}>{plans.map((p) => <option key={p.id} value={p.id}>{p.title}, {when(p.interviewAt)}</option>)}</select></label>
          )}
          <div className="chips">{plan.topics.map((t) => <Chip key={t.id} on={topics.includes(t.name)} onClick={() => flip(t.name)}>{clean(t.name)}{t.confidence <= 2 && <small>weak</small>}</Chip>)}</div>
        </>
      )}
      <Ask hint={plan ? 'Optional.' : 'For example: Java and my project, for a backend role.'}>Anything else they should know?</Ask>
      <textarea rows="2" maxLength="500" aria-label="Note for the interviewer" value={note} onChange={(e) => setNote(e.target.value)} />
      {plan && <p><label className="check"><input type="checkbox" checked={share} onChange={(e) => setShare(e.target.checked)} />Share my resume and job description with {mentor.name}, so the interview fits me (recommended)</label></p>}
      <p><small>{mentor.name} will see your email address, topics and note.</small></p>
      <button disabled={busy || !slot || (!topics.length && !note.trim())} onClick={book}>{mentor.price ? `Continue to pay ${rupees(mentor.price)}` : 'Book appointment'}</button>
    </section>
  );
}

// What the interviewer reads before and during the call.
function Brief({ id, onClose }) {
  const [b, setB] = useState(null);
  const [message, act] = useAction();
  const load = () => act(async () => setB(await api(`/interviewer/bookings/${id}`)));
  useEffect(() => { load(); }, [id]);
  if (!b) return message ? <p className="error" role="alert">{message}</p> : <Loader steps={['Getting the student’s details…']} />;
  return (
    <>
      {message && <p className="toast" role="status">{message}</p>}
      <section className="card">
        <button className="link" onClick={onClose}>← All sessions</button>
        <h1>Interview kit</h1>
        <p className="sub">{when(b.start)} · {b.email}{b.interviewAt && ` · their real interview: ${when(b.interviewAt)}`}</p>
        {b.note && <p className="tip"><b>They said:</b> {b.note}</p>}
        <h2 className="gap">Ask about these</h2>
        {b.questions.length === 0 && <p>No topics were picked. Use their note.</p>}
        {b.questions.map((t) => (
          <div key={t.name} className="kit">
            <h3>{clean(t.name)} {t.weak && <span className="badge weak">Weak area</span>}</h3>
            {t.questions.map((q, i) => (q.answer
              ? <details key={i}><summary>{q.question}</summary><p>{q.answer}</p></details>
              : <p key={i}>{q.question}</p>))}
          </div>
        ))}
      </section>
      <section className="card">
        <h2>Resume</h2>
        {b.resume ? <pre className="resume">{b.resume}</pre> : <p>{b.shared ? 'The student has deleted this plan.' : 'The student did not share a resume.'}</p>}
        {b.jd && <><h2>Job description</h2><pre className="resume">{b.jd}</pre></>}
      </section>
      <form className="card" onSubmit={submit((f) => act(async () => { await api(`/interviewer/bookings/${id}/feedback`, { method: 'POST', body: f }); setB({ ...b, status: 'completed', reply: f.reply }); }, 'Feedback sent.'))}>
        <h2>Feedback for the student</h2>
        <label>What went well, and what to fix<textarea name="reply" rows="4" maxLength="2000" required defaultValue={b.reply} /></label>
        <button>{b.status === 'completed' ? 'Update feedback' : 'Send feedback and finish'}</button>
      </form>
    </>
  );
}

function MySide({ mine, reload, act, onOpen }) {
  const today = indiaNow().slice(0, 10);
  return (
    <>
      {!mine.live && <p className="notice">Your profile is waiting for approval. You can add your times now.</p>}
      <section className="card">
        <h2>Students you will interview</h2>
        {mine.bookings.length === 0 && <p>None yet.</p>}
        {mine.bookings.map((b) => (
          <div key={b.id} className="topic row spread">
            <span><b>{when(b.start)}</b> · {b.email}<br /><small>{b.topics.map((t) => clean(t.name)).join(', ')}</small></span>
            <span className="row"><span className="badge good">{STAGE[b.status]}</span><button onClick={() => onOpen(b.id)}>Open interview kit</button></span>
          </div>
        ))}
      </section>
      <section className="card">
        <h2>Your open times</h2>
        <p className="sub">Say when you are free. It is split into {mine.minutes}-minute sessions.</p>
        <form className="row" onSubmit={submit((f) => act(async () => { await api('/interviewer/slots', { method: 'POST', body: f }); await reload(); }, 'Times added.'))}>
          <label>Date<input type="date" name="date" min={today} defaultValue={today} required /></label>
          <label>From<input type="time" name="from" defaultValue="18:00" required /></label>
          <label>To<input type="time" name="to" defaultValue="20:00" required /></label>
          <button>Add times</button>
        </form>
        <div className="chips">
          {mine.slots.map((s) => <button key={s.id} type="button" className="ghost small" aria-label={`Remove ${when(s.start)}`} onClick={() => act(async () => { await api(`/interviewer/slots/${s.id}`, { method: 'DELETE' }); await reload(); })}>{when(s.start)} ✕</button>)}
        </div>
      </section>
    </>
  );
}

export function Mentors({ me, plans, planId }) {
  const admin = me.role === 'admin';
  const [data, setData] = useState(null);
  const [chosen, setChosen] = useState(null);
  const [kit, setKit] = useState(null);
  const [fresh, setFresh] = useState(null); // the booking just made
  const [message, act] = useAction();
  const load = async () => {
    const [mentors, sessions, mine, pending] = await Promise.all([api('/mentors'), api('/bookings'), api('/interviewer'), admin ? api('/mentors/pending') : []]);
    setData({ mentors, sessions, mine, pending });
  };
  useEffect(() => { act(load); }, []);
  useEffect(() => { if (chosen) document.querySelector('#book')?.scrollIntoView(); }, [chosen]);
  const send = (path, method, body, done) => act(async () => { await api(path, { method, body }); await load(); }, done);
  const pay = (id) => act(async () => {
    const order = await api(`/bookings/${id}/order`, { method: 'POST' });
    await checkout(order, (reply) => send(`/bookings/${id}/verify`, 'POST', reply, 'Payment received. Your session is booked.'));
  });
  const booked = async ({ id, price }) => { setChosen(null); setFresh(id); await load(); if (price) await pay(id); window.scrollTo(0, 0); };

  if (!data) return message ? <p className="error" role="alert">{message}</p> : <Loader />;
  if (kit) return <Brief id={kit} onClose={() => { setKit(null); act(load); }} />;
  const { mentors, sessions, mine, pending } = data;
  const mentor = mentors.find((m) => m.id === chosen);

  const google = (b) => googleCalendar({ title: `Mock interview with ${b.mentor}`, start: b.start, minutes: b.minutes, link: b.link });
  const booking = sessions.find((b) => b.id === fresh && b.status === 'confirmed');
  const live = (b) => b.status === 'confirmed' && b.start > indiaNow();
  const onCalendar = (b) => ['confirmed', 'completed'].includes(b.status);
  const events = [
    ...sessions.filter(onCalendar).map((b) => ({ key: `s${b.id}`, start: b.start, title: `Your interview with ${b.mentor}`, live: live(b) })),
    ...(mine?.bookings ?? []).map((b) => ({ key: `i${b.id}`, start: b.start, title: `You interview ${b.email}`, live: live(b) })),
  ];

  return (
    <>
      {message && <p className="toast" role="status">{message}</p>}
      {booking && (
        <section className="card booked" role="status">
          <Flake size={90} className="deco" />
          <h1>Interview booked!</h1>
          <p className="sub">{booking.mentor} · {when(booking.start)} · {timeUntil(booking.start)}</p>
          {booking.topics.length > 0 && <p><b>They will cover:</b> {booking.topics.map((t) => clean(t.name)).join(', ')}</p>}
          <div className="row">
            <a className="join" href={google(booking)} target="_blank" rel="noreferrer">Add to Google Calendar ↗</a>
            <button className="ghost" onClick={() => setFresh(null)}>Done</button>
          </div>
        </section>
      )}
      {(events.length > 0 || mine) && <Calendar key={events.length} events={events} />}
      {mine && <MySide mine={mine} reload={load} act={act} onOpen={setKit} />}
      {sessions.length > 0 && (
        <section className="card">
          <h2>My booked interviews</h2>
          {sessions.map((b) => (
            <div key={b.id} className="topic">
              <div className="row spread">
                <span><b>{b.mentor}</b> · {when(b.start)} · {rupees(b.price)}</span>
                <span className={`badge ${['confirmed', 'completed'].includes(b.status) ? 'good' : ''}`}>{STAGE[b.status] ?? b.status}</span>
              </div>
              {b.topics.length > 0 && <small>{b.topics.map((t) => clean(t.name)).join(', ')}{b.share ? ' · resume shared' : ''}</small>}
              {b.reply && <p className="tip"><b>Feedback:</b> {b.reply}</p>}
              <div className="row acts">
                {b.status === 'unpaid' && <button onClick={() => pay(b.id)}>Pay {rupees(b.price)}</button>}
                {b.status === 'unpaid' && me.testPayments && <small>Test payment: no real money moves.</small>}
                {b.link && <a className="join" href={b.link} target="_blank" rel="noreferrer">Join the interview ↗</a>}
                {live(b) && <a href={google(b)} target="_blank" rel="noreferrer">Add to Google Calendar</a>}
                {['unpaid', 'confirmed'].includes(b.status) && !b.paid && <button className="link" onClick={() => confirm('Cancel this session?') && send(`/bookings/${b.id}/cancel`, 'POST', undefined, 'Cancelled.')}>Cancel</button>}
              </div>
            </div>
          ))}
        </section>
      )}
      <section className="card">
        <Flake size={90} className="deco" />
        <h1>Mock interview with a real person</h1>
        <p className="sub">Pick a time and the topics you want covered. Your interviewer gets them, and your resume if you share it, before the call.</p>
        {mentors.length === 0 && <p className="notice">No interviewers yet. Know the ropes? Apply below.</p>}
        <div className="tiles">
          {mentors.map((m) => (
            <div key={m.id} className={`tile mentor ${m.id === chosen ? 'picked' : ''}`}>
              <b>{m.name}</b><span>{m.expertise}</span>
              {m.about && <p>{m.about}</p>}
              <small>{m.minutes} minutes · {m.slots.length ? `next: ${when(m.slots[0].start)}` : 'no open times'}</small>
              <div className="row spread">
                <strong>{rupees(m.price)}</strong>
                <button disabled={!m.slots.length} aria-pressed={m.id === chosen} onClick={() => setChosen(m.id)}>{m.id === chosen ? 'Chosen' : 'Book an appointment'}</button>
              </div>
              {admin && <button className="link" onClick={() => confirm(`Remove ${m.name}?`) && send(`/mentors/${m.id}`, 'DELETE')}>Remove</button>}
            </div>
          ))}
        </div>
      </section>
      {mentor && <Book key={mentor.id} mentor={mentor} plans={plans} first={planId} onBooked={booked} act={act} />}
      {pending.length > 0 && (
        <section className="card">
          <h2>Waiting for your approval</h2>
          {pending.map((m) => (
            <div key={m.id} className="topic row spread">
              <span><b>{m.name}</b> · {m.expertise} · {rupees(m.price)} · {m.email}<br /><small>{m.about}</small></span>
              <span className="row"><button onClick={() => send(`/mentors/${m.id}/approve`, 'POST', undefined, `${m.name} is now listed.`)}>Approve</button>
                <button className="ghost" onClick={() => send(`/mentors/${m.id}`, 'DELETE')}>Decline</button></span>
            </div>
          ))}
        </section>
      )}
      {admin && (
        <section className="card">
          <h2>Demo data</h2>
          <p className="sub">Adds six interviewers marked "Demo" with open times{mine ? ', and a sample student who has booked you' : '. Add yourself as an interviewer first to also get a sample student'}.</p>
          <div className="row">
            <button onClick={() => send('/demo', 'POST', undefined, 'Demo data added.')}>Add demo data</button>
            <button className="ghost" onClick={() => send('/demo', 'DELETE', undefined, 'Demo data removed.')}>Remove demo data</button>
          </div>
        </section>
      )}
      {!mine && (
        <details className="card apply">
          <summary>Become an interviewer</summary>
          <form onSubmit={submit((f) => send('/mentors', 'POST', f, admin ? 'You are listed. Add your open times.' : 'Thanks! You will be listed after approval.'))}>
            <label>Your name<input name="name" maxLength="80" required /></label>
            <label>You can interview on<input name="expertise" maxLength="200" placeholder="Java, DSA, HR" required /></label>
            <label>About you<textarea name="about" rows="2" maxLength="400" placeholder="What you do, and interviews you have cleared or taken" /></label>
            <label>Your meeting link<input name="link" type="url" placeholder="https://meet.google.com/..." required /></label>
            <div className="row">
              <label>Session length<select name="minutes" defaultValue="30">{[15, 30, 45, 60].map((n) => <option key={n} value={n}>{n} minutes</option>)}</select></label>
              <label>Price in ₹{!me.payments && ' (free until payments open)'}<input name="price" type="number" min="0" max="10000" defaultValue="0" readOnly={!me.payments} required /></label>
            </div>
            <button>{admin ? 'Add me' : 'Apply'}</button>
          </form>
        </details>
      )}
    </>
  );
}
