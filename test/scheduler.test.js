import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPlan, buildSlots, reschedule, toMin } from '../server/scheduler.js';

const topics = [
  { id: 1, name: 'Intro', category: 'intro', blocks: 1, confidence: 3 },
  { id: 2, name: 'Project', category: 'project', blocks: 2, confidence: 3 },
  { id: 3, name: 'Java', category: 'skill', blocks: 2, inJD: true, confidence: 1 },
  { id: 4, name: 'HR', category: 'hr', blocks: 1, confidence: 5 },
];
const base = { now: '2027-01-10T09:00', interviewAt: '2027-01-12T10:00', dailyStart: '18:00', hoursPerDay: 3, topics };
const withIds = (blocks) => blocks.map((b, i) => ({ ...b, id: i + 1 }));

test('every block stays inside the free hours and before the interview', () => {
  for (const b of buildSlots(base)) {
    assert.ok(b.start.slice(11) >= '18:00' && b.end.slice(11) <= '21:00', `${b.start}-${b.end}`);
    assert.ok(toMin(b.end) <= toMin(base.interviewAt) - 60);
  }
});

test('blocks are 45 minutes or less with 10 minute breaks', () => {
  const slots = buildSlots(base);
  slots.forEach((b, i) => {
    assert.ok(toMin(b.end) - toMin(b.start) <= 45);
    if (i && slots[i - 1].day === b.day) assert.equal(toMin(b.start) - toMin(slots[i - 1].end), 10);
  });
});

test('starting late today only schedules from now', () => {
  const slots = buildSlots({ ...base, now: '2027-01-10T20:03' });
  assert.equal(slots[0].start, '2027-01-10T20:05');
});

test('a window that runs past midnight is cut at midnight', () => {
  const slots = buildSlots({ ...base, dailyStart: '23:00' });
  assert.ok(slots.every((b) => b.start.slice(0, 10) === b.day));
});

test('plan keeps catch-up time, puts intro first and ends with revision', () => {
  const { blocks, skipped } = buildPlan(base);
  const buffers = blocks.filter((b) => b.kind === 'buffer').length;
  assert.ok(buffers / blocks.length >= 0.15);
  assert.equal(blocks[0].topicId, 1);
  assert.equal(blocks.filter((b) => b.kind !== 'buffer').at(-1).kind, 'revision');
  assert.deepEqual(skipped, []);
});

test('with very little time the lowest ranked topics are skipped', () => {
  const { skipped } = buildPlan({ ...base, now: '2027-01-11T19:30', hoursPerDay: 3 });
  assert.ok(skipped.includes(4));
  assert.ok(!skipped.includes(1));
});

test('a missed block moves into catch-up time', () => {
  const blocks = withIds(buildPlan(base).blocks);
  const result = reschedule(blocks, topics, 1, base.now);
  assert.equal(result.outcome, 'moved');
  assert.equal(result.blocks[0].status, 'missed');
  assert.equal(result.blocks.filter((b) => b.topicId === 1 && b.status === 'pending').length, 1);
});

test('with no catch-up left, the lowest ranked topic is replaced, then dropped', () => {
  const block = (id, topicId) => ({ id, kind: 'study', status: 'pending', topicId, start: `2027-01-10T1${id}:00`, end: `2027-01-10T1${id}:45` });
  const replaced = reschedule([block(1, 1), block(2, 4)], topics, 1, base.now);
  assert.equal(replaced.outcome, 'replaced');
  assert.equal(replaced.droppedTopicId, 4);
  const dropped = reschedule([block(1, 4), block(2, 1)], topics, 1, base.now);
  assert.equal(dropped.outcome, 'dropped');
});

test('core subjects and a second project block come before minor skills', () => {
  const topic = (id, name, category, blocks) => ({ id, name, category, blocks });
  const topics = [
    topic(1, 'HTML', 'skill', 2), topic(2, 'CSS', 'skill', 2),
    topic(3, 'Data structures and algorithms', 'fundamentals', 3), topic(4, 'DBMS', 'fundamentals', 1),
    topic(5, 'Project: A', 'project', 2),
  ];
  const plan = buildPlan({ now: '2026-01-01T08:00', interviewAt: '2026-01-02T10:00', dailyStart: '09:00', hoursPerDay: 5.5, topics });
  const studied = plan.blocks.filter((b) => b.kind === 'study').map((b) => b.topicId);
  assert.ok(studied.includes(3) && studied.includes(4), 'core subjects planned');
  assert.equal(studied.filter((id) => id === 5).length, 2);
  assert.ok(plan.skipped.includes(1) && plan.skipped.includes(2), 'minor skills left out first');
});
