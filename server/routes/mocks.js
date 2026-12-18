import { aiEnabled, gradeMock } from '../ai.js';
import { bad, limit } from '../http.js';

const MOCKS_PER_INTERVIEW = 3;

// Introduction, two project or experience questions, then the top skills.
export function mockQuestions(topics, attempt = 0) {
  const pick = (list, n) => list.slice(0, n).map((t, i) => {
    const followUps = t.notes?.followUps ?? [];
    const question = t.category === 'intro'
      ? 'Tell me about yourself.'
      : followUps[(attempt + i) % Math.max(1, followUps.length)] ?? `Explain ${t.name}.`;
    return { topicId: t.id, topic: t.name, question, keyPoints: t.notes?.keyPoints ?? [] };
  });
  return [
    ...pick(topics.filter((t) => t.category === 'intro'), 1),
    ...pick(topics.filter((t) => ['project', 'experience'].includes(t.category)), 2),
    ...pick(topics.filter((t) => ['skill', 'fundamentals'].includes(t.category)), 3),
  ];
}

export function mockRoutes(app, { db, user, own, unlocked }) {
  const slow = limit(10, 60 * 60 * 1000, (req) => req.userId);
  const load = (req) => {
    const row = own(req);
    const mock = db.prepare('SELECT * FROM mocks WHERE id = ? AND interview_id = ?').get(Number(req.params.mockId), row.id);
    if (!mock) throw bad('Not found', 404);
    return { row, mock, questions: JSON.parse(mock.questions) };
  };
  // Scored answers lower the confidence of weak topics, so a rebuild gives them more time.
  const finish = (row, mock, questions, feedback) => {
    const average = feedback.reduce((sum, f) => sum + f.score, 0) / feedback.length;
    db.prepare('UPDATE mocks SET feedback = ?, score = ? WHERE id = ?').run(JSON.stringify(feedback), average, mock.id);
    const topics = JSON.parse(row.topics).map((t) => {
      const scores = questions.map((q, i) => (q.topicId === t.id ? feedback[i].score : null)).filter((s) => s !== null);
      return scores.length ? { ...t, confidence: Math.min(...scores) } : t;
    });
    db.prepare('UPDATE interviews SET topics = ? WHERE id = ?').run(JSON.stringify(topics), row.id);
    return average;
  };

  app.post('/api/interviews/:id/mocks', user, (req, res) => {
    const row = own(req);
    if (!row.built) throw bad('Build your plan first');
    if (!unlocked(row)) throw bad('Unlock this interview to take a mock', 402);
    const { n } = db.prepare('SELECT COUNT(*) AS n FROM mocks WHERE interview_id = ?').get(row.id);
    if (n >= MOCKS_PER_INTERVIEW) throw bad(`You have used all ${MOCKS_PER_INTERVIEW} mocks for this interview`);
    const questions = mockQuestions(JSON.parse(row.topics), n);
    const { lastInsertRowid } = db.prepare('INSERT INTO mocks (interview_id, questions, created) VALUES (?,?,?)')
      .run(row.id, JSON.stringify(questions), Date.now());
    res.json({ id: Number(lastInsertRowid), questions: questions.map(({ topic, question }) => ({ topic, question })) });
  });

  app.post('/api/interviews/:id/mocks/:mockId/answers', user, slow, async (req, res) => {
    const { row, mock, questions } = load(req);
    if (mock.answers) throw bad('This mock was already submitted');
    const answers = questions.map((_, i) => String(req.body?.answers?.[i] ?? '').slice(0, 2000));
    const feedback = aiEnabled() ? await gradeMock(questions, answers) : null;
    db.prepare('UPDATE mocks SET answers = ? WHERE id = ?').run(JSON.stringify(answers), mock.id);
    if (!feedback) return res.json({ selfCheck: questions.map((q) => q.keyPoints) });
    res.json({ feedback, average: finish(row, mock, questions, feedback) });
  });

  // Basic mode: the student compares with the key points and scores each answer.
  app.post('/api/interviews/:id/mocks/:mockId/scores', user, (req, res) => {
    const { row, mock, questions } = load(req);
    if (!mock.answers || mock.feedback) throw bad('Submit your answers once before scoring');
    const feedback = questions.map((_, i) => ({ score: Math.min(5, Math.max(1, Math.round(Number(req.body?.scores?.[i]) || 1))) }));
    res.json({ average: finish(row, mock, questions, feedback) });
  });
}
