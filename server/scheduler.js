// Pure scheduling logic: no database, no AI, no clock. All times are local
// wall-clock strings "YYYY-MM-DDTHH:MM", treated as UTC only for arithmetic.
export const STUDY_MIN = 45;
export const BREAK_MIN = 10;
export const MIN_BLOCK = 20;
export const BUFFER_SHARE = 0.2;
export const STOP_BEFORE_MIN = 60; // no study in the hour before the interview
export const MAX_DAYS = 60;

const DAY = 24 * 60;
export const toMin = (s) => Date.parse(`${s}:00Z`) / 60000;
export const fromMin = (m) => new Date(m * 60000).toISOString().slice(0, 16);

const BASE = { intro: 100, project: 10, experience: 10, skill: 4, fundamentals: 3, hr: 3 };

// What interviewers for fresher roles usually ask more, or less, than an average skill.
// Set by name, so plans saved earlier are ranked the same way.
const BY_NAME = {
  'Data structures and algorithms': 9, SQL: 7, DBMS: 7, 'OOP concepts': 7,
  Java: 6, Python: 6, 'C++': 6, JavaScript: 6, 'HR questions': 6,
  'System design': 5.5, 'Operating systems': 5.5, 'Computer networks': 5,
  SQLite: 2.5, Git: 2.5, Linux: 2.5, 'GitHub Actions': 2.5, pytest: 2.5, 'Prompt engineering': 2.5,
  HTML: 1.5, CSS: 1.5,
};

export function scoreTopic(t) {
  return (BY_NAME[t.name] ?? BASE[t.category] ?? 3) + (t.inJD ? 4 : 0) + (5 - (t.confidence ?? 3)) * 1.5;
}

export function rankTopics(topics) {
  return topics
    .map((t, i) => ({ ...t, score: scoreTopic(t), order: i }))
    .sort((a, b) => b.score - a.score || a.order - b.order);
}

export function buildSlots({ now, interviewAt, dailyStart, hoursPerDay, studyMin = STUDY_MIN, breakMin = BREAK_MIN }) {
  const nowMin = Math.ceil(toMin(now) / 5) * 5;
  const cutoff = toMin(interviewAt) - STOP_BEFORE_MIN;
  const [h, m] = dailyStart.split(':').map(Number);
  const firstDay = Math.floor(nowMin / DAY) * DAY;
  const slots = [];
  for (let day = firstDay; day < cutoff && day < firstDay + MAX_DAYS * DAY; day += DAY) {
    const windowStart = day + h * 60 + m;
    const end = Math.min(windowStart + Math.round(hoursPerDay * 60), day + DAY, cutoff);
    let t = Math.max(windowStart, nowMin);
    while (end - t >= MIN_BLOCK) {
      const len = Math.min(studyMin, end - t);
      slots.push({ start: fromMin(t), end: fromMin(t + len), day: fromMin(day).slice(0, 10) });
      t += len + breakMin;
    }
  }
  return slots;
}

// Indexes of slots kept free for catch-up: the last slots of each day, taken in turns.
function bufferIndexes(slots) {
  const count = slots.length < 3 ? 0 : Math.max(1, Math.round(slots.length * BUFFER_SHARE));
  const days = new Map();
  slots.forEach((s, i) => days.set(s.day, [...(days.get(s.day) ?? []), i]));
  const picked = new Set();
  while (picked.size < count) {
    for (const list of days.values()) {
      if (picked.size < count && list.length) picked.add(list.pop());
    }
  }
  return picked;
}

// Order in which blocks are handed out: every important topic once, then a second
// block for projects and experience, then minor skills, then the remaining repeats.
function tier(t, k) {
  if ((BY_NAME[t.name] ?? 9) <= 2.5 && !t.inJD) return k === 0 ? 2 : 3;
  if (k === 0) return 0;
  return k === 1 && (t.category === 'project' || t.category === 'experience') ? 1 : 3;
}

// Completed blocks count as given, so finished work is never planned again.
function allocate(ranked, capacity, done) {
  const wanted = ranked.flatMap((t) => Array.from({ length: t.blocks ?? 1 }, (_, k) => ({ id: t.id, k, tier: tier(t, k) }))
    .slice(done.get(t.id) ?? 0));
  // The sort is stable, so within a tier and round the rank order stays.
  wanted.sort((a, b) => a.tier - b.tier || a.k - b.k);
  const got = new Map(ranked.map((t) => [t.id, 0]));
  for (const { id } of wanted.slice(0, Math.max(0, capacity))) got.set(id, got.get(id) + 1);
  return got;
}

export function buildPlan(input) {
  const done = input.done ?? new Map(); // topic id -> blocks completed
  const slots = buildSlots(input);
  const ranked = rankTopics(input.topics);
  const buffers = bufferIndexes(slots);
  const studyCount = slots.length - buffers.size;
  const wantRevision = studyCount >= 4;
  const got = allocate(ranked, studyCount - (wantRevision ? 1 : 0), done);

  const queue = ranked.flatMap((t) => Array(got.get(t.id)).fill(t));
  let lastStudy = -1;
  slots.forEach((_, i) => { if (!buffers.has(i)) lastStudy = i; });

  const blocks = [];
  let next = 0;
  slots.forEach((s, i) => {
    const base = { start: s.start, end: s.end, status: 'pending', topicId: null };
    if (buffers.has(i)) blocks.push({ ...base, kind: 'buffer' });
    else if (wantRevision && i === lastStudy) blocks.push({ ...base, kind: 'revision' });
    else if (next < queue.length) blocks.push({ ...base, kind: 'study', topicId: queue[next++].id });
    else blocks.push({ ...base, kind: 'buffer' });
  });

  const covered = (t) => got.get(t.id) + (done.get(t.id) ?? 0);
  const skipped = ranked.filter((t) => covered(t) === 0).map((t) => t.id);
  const partial = ranked
    .filter((t) => covered(t) > 0 && covered(t) < (t.blocks ?? 1))
    .map((t) => t.id);
  return { blocks, skipped, partial };
}

// A missed study block moves to catch-up time; if none is left, it replaces the
// lowest-ranked pending block, or is dropped when nothing ranks below it.
export function reschedule(blocks, topics, missedId, now) {
  const scores = new Map(rankTopics(topics).map((t) => [t.id, t.score]));
  const out = blocks.map((b) => ({ ...b }));
  const missed = out.find((b) => b.id === missedId);
  if (!missed || missed.status !== 'pending') throw new Error('Only a pending block can be marked missed');
  missed.status = 'missed';
  if (missed.kind !== 'study') return { blocks: out, outcome: 'noted', droppedTopicId: null };

  const future = out
    .filter((b) => b.status === 'pending' && toMin(b.start) >= toMin(now))
    .sort((a, b) => toMin(a.start) - toMin(b.start));

  const free = future.find((b) => b.kind === 'buffer');
  if (free) {
    free.kind = 'study';
    free.topicId = missed.topicId;
    return { blocks: out, outcome: 'moved', movedTo: free.start, droppedTopicId: null };
  }

  const weakest = future
    .filter((b) => b.kind === 'study' && scores.get(b.topicId) < scores.get(missed.topicId))
    .sort((a, b) => scores.get(a.topicId) - scores.get(b.topicId) || toMin(b.start) - toMin(a.start))[0];
  if (weakest) {
    const droppedTopicId = weakest.topicId;
    weakest.topicId = missed.topicId;
    return { blocks: out, outcome: 'replaced', movedTo: weakest.start, droppedTopicId };
  }
  return { blocks: out, outcome: 'dropped', droppedTopicId: missed.topicId };
}
