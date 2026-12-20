import { bad, limit } from '../http.js';
import { studyGuide } from '../ai.js';
import { resourcesFor } from '../resources.js';

const FREE_QUESTIONS = 5;
// Skills and core subjects are the same for everyone, so one guide serves all students.
const isShared = (topic) => ['skill', 'fundamentals'].includes(topic.category);

export function studyRoutes(app, { db, user, own, unlocked }) {
  const running = new Map(); // guides being written, so a page refresh does not pay twice
  const often = limit(60, 60 * 60 * 1000, (req) => req.userId);
  const save = db.prepare(`INSERT INTO study (interview_id, topic_id, name, shared, guide) VALUES (?,?,?,?,?)
    ON CONFLICT (interview_id, topic_id) DO UPDATE SET name = excluded.name, shared = excluded.shared, guide = excluded.guide, sections = '[]', known = '[]'`);

  const find = (req) => {
    const row = own(req);
    const topic = JSON.parse(row.topics).find((t) => t.id === Number(req.params.topicId));
    if (!topic) throw bad('Not found', 404);
    return { row, topic };
  };
  const saved = (row, topic) =>
    db.prepare('SELECT * FROM study WHERE interview_id = ? AND topic_id = ? AND name = ?').get(row.id, topic.id, topic.name);

  app.get('/api/interviews/:id/study/:topicId', user, often, async (req, res) => {
    const { row, topic } = find(req);
    let item = saved(row, topic);
    let guide = item && JSON.parse(item.guide);
    if (!guide && isShared(topic)) {
      const other = db.prepare('SELECT guide FROM study WHERE shared = 1 AND name = ? COLLATE NOCASE LIMIT 1').get(topic.name);
      if (other) guide = JSON.parse(other.guide);
    }
    if (!guide) {
      const key = isShared(topic) ? topic.name.toLowerCase() : `${row.id}/${topic.id}/${topic.name}`;
      if (!running.has(key)) running.set(key, studyGuide(topic, row.resume, row.jd).finally(() => running.delete(key)));
      guide = await running.get(key);
    }
    // Basic guides are not kept, so the AI is tried again next time.
    if (!item && !guide.basic) save.run(row.id, topic.id, topic.name, isShared(topic) ? 1 : 0, JSON.stringify(guide));
    item ??= { sections: '[]', known: '[]' };
    const locked = !unlocked(row);
    res.json({
      topic: { id: topic.id, name: topic.name, category: topic.category }, title: row.title, locked,
      ...guide, total: guide.questions.length,
      questions: locked ? guide.questions.slice(0, FREE_QUESTIONS) : guide.questions,
      deeper: locked ? [] : guide.deeper,
      resources: resourcesFor(topic), progress: { sections: JSON.parse(item.sections), known: JSON.parse(item.known) },
    });
  });

  app.put('/api/interviews/:id/study/:topicId', user, (req, res) => {
    const { row, topic } = find(req);
    const clean = (list) => JSON.stringify([...new Set(Array.isArray(list) ? list : [])]
      .filter((n) => Number.isInteger(n) && n >= 0 && n < 100));
    db.prepare('UPDATE study SET sections = ?, known = ? WHERE interview_id = ? AND topic_id = ?')
      .run(clean(req.body?.sections), clean(req.body?.known), row.id, topic.id);
    res.json({ ok: true });
  });
}
