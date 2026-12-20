import { useState } from 'react';
import { toMin } from '../../server/scheduler.js';
import { Flake } from './winter.jsx';

const pad = (n) => String(n).padStart(2, '0');
// Session times are Indian time, so "now" is too, wherever the browser is.
export const indiaNow = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 16);
const clock = (s) => new Date(s).toLocaleString(undefined, { hour: 'numeric', minute: '2-digit' });
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function timeUntil(start) {
  const m = toMin(start) - toMin(indiaNow());
  if (m <= 0) return 'now';
  if (m < 60) return `in ${plural(m, 'minute')}`;
  if (m < 1440) return `in ${plural(Math.round(m / 60), 'hour')}`;
  return `in ${plural(Math.round(m / 1440), 'day')}`;
}

// Opens a filled-in event in Google Calendar, which then sends its own reminders.
export function googleCalendar({ title, start, minutes, link }) {
  const utc = (add) => new Date(Date.parse(`${start}:00+05:30`) + add * 60000).toISOString().replace(/[-:]|\.\d{3}/g, '');
  return `https://calendar.google.com/calendar/render?${new URLSearchParams({ action: 'TEMPLATE', text: title, dates: `${utc(0)}/${utc(minutes)}`, details: link ? `Join: ${link}` : '' })}`;
}

// A month with every booked interview on it. events: [{ key, start, title, live }]
export function Calendar({ events }) {
  const today = indiaNow().slice(0, 10);
  const next = events.filter((e) => e.live).sort((a, b) => a.start.localeCompare(b.start))[0];
  const [month, setMonth] = useState((next?.start ?? today).slice(0, 7));
  const [picked, setPicked] = useState(null);
  const [y, m] = month.split('-').map(Number);
  const move = (by) => { const d = new Date(y, m - 1 + by, 1); setMonth(`${d.getFullYear()}-${pad(d.getMonth() + 1)}`); setPicked(null); };
  const byDay = Object.groupBy(events, (e) => e.start.slice(0, 10));
  const day = picked ?? (next?.start.startsWith(month) ? next.start.slice(0, 10) : null);
  return (
    <section className="card">
      <h2>Interview calendar</h2>
      {next
        ? <p className="tip remind" role="status"><Flake size={22} /><span><b>Reminder:</b> {next.title} is {timeUntil(next.start)}, at {clock(next.start)} IST.</span></p>
        : <p className="sub">Booked interviews will appear here.</p>}
      <div className="row spread">
        <button type="button" className="ghost small" aria-label="Previous month" onClick={() => move(-1)}>←</button>
        <b aria-live="polite">{new Date(y, m - 1, 1).toLocaleString(undefined, { month: 'long', year: 'numeric' })}</b>
        <button type="button" className="ghost small" aria-label="Next month" onClick={() => move(1)}>→</button>
      </div>
      <div className="month">
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <small key={d} aria-hidden="true">{d}</small>)}
        {Array.from({ length: new Date(y, m, 0).getDate() }, (_, i) => {
          const date = `${month}-${pad(i + 1)}`;
          const list = byDay[date] ?? [];
          const style = i === 0 ? { gridColumnStart: ((new Date(y, m - 1, 1).getDay() + 6) % 7) + 1 } : undefined;
          const look = `${date === today ? 'today ' : ''}${date === day ? 'on' : ''}`;
          return list.length
            ? <button key={date} type="button" style={style} className={`busy ${look}`} aria-pressed={date === day} aria-label={`${date}: ${plural(list.length, 'interview')}`} onClick={() => setPicked(date)}>{i + 1}<span>{clock(list[0].start)}</span></button>
            : <div key={date} style={style} className={look}>{i + 1}</div>;
        })}
      </div>
      {(byDay[day] ?? []).map((e) => <p key={e.key} className="tip"><b>{clock(e.start)} IST</b> · {e.title}</p>)}
    </section>
  );
}
