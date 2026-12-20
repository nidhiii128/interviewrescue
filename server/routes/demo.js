import { randomBytes } from 'node:crypto';
import { hashPassword } from '../auth.js';
import { offlineExtract } from '../offline.js';
import { SAMPLE_JD, SAMPLE_RESUME } from '../sample.js';
import { fromMin, toMin } from '../scheduler.js';
import { indiaNow } from './mentors.js';

// Sample profiles for showing the app. Every one says it is a demo, and one click removes them all.
// .invalid addresses can never belong to a real person.
const STUDENT = 'sample.student@demo.invalid';
const ABOUT = 'Demo profile, not a real person. Book it to see how this works.';
const PEOPLE = [['Demo: Java interviewer', 'Java, Spring Boot, SQL'], ['Demo: DSA interviewer', 'Data structures, algorithms, OOP'], ['Demo: HR interviewer', 'HR questions, introduction, resume'],
  ['Demo: Frontend interviewer', 'React, JavaScript, HTML and CSS'], ['Demo: Python interviewer', 'Python, Flask, machine learning basics'], ['Demo: Cloud interviewer', 'AWS, Docker, Linux, networks']];

export function demoRoutes(app, { db, admin, payments }) {
  const clear = () => {
    db.prepare("DELETE FROM bookings WHERE mentor_id IN (SELECT id FROM mentors WHERE email LIKE '%@demo.invalid')").run();
    db.prepare("DELETE FROM mentors WHERE email LIKE '%@demo.invalid'").run();
    db.prepare('DELETE FROM users WHERE email = ?').run(STUDENT);
  };
  const addSlots = (mentor) => {
    const add = db.prepare('INSERT OR IGNORE INTO slots (mentor_id, start) VALUES (?,?)');
    for (const day of [1, 2, 3]) {
      const six = toMin(`${fromMin(toMin(indiaNow()) + day * 1440).slice(0, 10)}T18:00`);
      for (let t = six; t + mentor.minutes <= six + 120; t += mentor.minutes) add.run(mentor.id, fromMin(t));
    }
  };

  app.post('/api/demo', admin, (req, res) => {
    db.exec('BEGIN');
    try {
      clear();
      const mine = db.prepare('SELECT * FROM mentors WHERE email = ? AND active = 1').get(req.user.email);
      const testPay = payments?.keyId?.startsWith('rzp_test_');
      PEOPLE.forEach(([name, expertise], i) => {
        const { lastInsertRowid: id } = db.prepare('INSERT INTO mentors (name, expertise, about, price, minutes, link, email) VALUES (?,?,?,?,30,?,?)')
          .run(name, expertise, ABOUT, testPay && i === 0 ? 199 : 0, mine?.link || 'https://meet.google.com/', `person${i + 1}@demo.invalid`);
        addSlots({ id, minutes: 30 });
      });
      // A sample student books the admin, so the interview kit has something in it.
      if (mine) {
        const open = () => db.prepare('SELECT * FROM slots WHERE mentor_id = ? AND booking_id IS NULL AND start > ? ORDER BY start').get(mine.id, indiaNow());
        if (!open()) addSlots(mine);
        const slot = open();
        const { lastInsertRowid: student } = db.prepare('INSERT INTO users (email, hash, verified) VALUES (?,?,1)').run(STUDENT, hashPassword(randomBytes(32).toString('hex')));
        const weak = ['Java', 'SQL'];
        const topics = offlineExtract(SAMPLE_RESUME, SAMPLE_JD).map((t, i) => ({ ...t, id: i + 1, confidence: weak.includes(t.name) ? 1 : 3, answers: [] }));
        const { lastInsertRowid: plan } = db.prepare("INSERT INTO interviews (user_id, title, resume, jd, interview_at, daily_start, hours, mode, topics) VALUES (?,'Backend Developer Intern',?,?,?,'18:00',4,'offline',?)")
          .run(student, SAMPLE_RESUME, SAMPLE_JD, `${fromMin(toMin(indiaNow()) + 5 * 1440).slice(0, 10)}T10:00`, JSON.stringify(topics));
        const ask = topics.filter((t) => [...weak, 'Spring Boot'].includes(t.name) || t.category === 'project').map((t) => ({ name: t.name, weak: t.confidence <= 2 }));
        if (slot) {
          const { lastInsertRowid: booking } = db.prepare("INSERT INTO bookings (user_id, mentor_id, preferred, note, status, topics, interview_id, share, created) VALUES (?,?,?,?,'confirmed',?,?,1,?)")
            .run(student, mine.id, slot.start, 'Demo booking. Please go slowly on SQL, I get nervous there.', JSON.stringify(ask), plan, Date.now());
          db.prepare('UPDATE slots SET booking_id = ? WHERE id = ?').run(booking, slot.id);
        }
      }
      db.exec('COMMIT');
      res.json({ booked: Boolean(mine) });
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  });
  app.delete('/api/demo', admin, (req, res) => { clear(); res.json({ ok: true }); });
}
