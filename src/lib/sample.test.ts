import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractMeeting } from '../engine/extract.ts';
import { findGaps } from '../engine/gaps.ts';
import { buildThreads } from './commitments.ts';
import { criticalPath, detectDependencies } from './dependencies.ts';
import { findDrift } from './drift.ts';
import { sanitizeState } from './persist.ts';
import { EARLIER_NOTE, SAMPLE_MEMBERS, SAMPLE_NOTE, sampleState } from './sample.ts';

const TODAY = '2026-12-19';
const EARLIER_DATE = '2026-12-12';
const opts = (meetingDate: string) => ({ meetingDate, roster: [...SAMPLE_MEMBERS] });
const earlier = extractMeeting(EARLIER_NOTE, opts(EARLIER_DATE));
const current = extractMeeting(SAMPLE_NOTE, opts(TODAY));

test('sample: the earlier note yields only the real decision and action', () => {
  assert.deepEqual(earlier.decisions.map((d) => d.text), ['We decided to go with Paperplane for transactional email']);
  assert.deepEqual(earlier.actions.map((a) => [a.title, a.owner]), [['Book the venue for the January offsite', 'Marco']]);
});

test('sample: findDrift finds exactly one pair, Paperplane -> Northmail', () => {
  const pairs = findDrift([
    { noteId: 'e', title: 'Launch planning', date: EARLIER_DATE, decisions: earlier.decisions },
    { noteId: 'c', title: 'Weekly product sync', date: TODAY, decisions: current.decisions },
  ]);
  assert.equal(pairs.length, 1);
  assert.equal(pairs[0].reason, 'option');
  assert.match(pairs[0].then.text, /Paperplane/);
  assert.match(pairs[0].now.text, /Northmail/);
});

test('sample: the pricing page line gets a vague or owner gap', () => {
  const items = current.actions.map((a, i) => ({ id: String(i), kind: 'action' as const, title: a.title, text: a.text, owner: a.owner, due: a.due, confidence: a.confidence }));
  const idx = current.actions.findIndex((a) => /pricing page/i.test(a.title));
  assert.ok(idx >= 0, 'pricing page action extracted');
  const kinds = findGaps(items).filter((g) => g.itemId === String(idx)).map((g) => g.kind);
  assert.ok(kinds.includes('vague') || kinds.includes('owner'), kinds.join(','));
});

test('sample: detectDependencies links the demo recording to the CSV crash task', () => {
  const items = current.actions.map((a, i) => ({ key: 'k' + i, title: a.title, text: a.text }));
  const demo = items.find((i) => /product demo/i.test(i.title) && /record/i.test(i.title));
  const csv = items.find((i) => /^fix the csv import crash/i.test(i.title));
  assert.ok(demo && csv);
  assert.deepEqual(detectDependencies(items, []), [{ blocked: demo.key, blocker: csv.key, cue: 'once' }]);
});

test('sampleState seeds a blocker chain, an overdue blocker and a slipped commitment', () => {
  let n = 0;
  const s = sampleState(TODAY, () => 'id' + ++n);
  assert.equal(s.teamName, 'Northwind Product');
  assert.equal(s.notes.length, 2);
  assert.equal(s.notes[0].createdAt.slice(0, 10), EARLIER_DATE);
  assert.equal(s.notes[1].body, SAMPLE_NOTE);
  assert.deepEqual(s.notes.map((x) => x.tags), [['planning'], ['weekly sync']]);
  const byTitle = (t: string) => s.tasks.filter((x) => x.title === t);
  const [csv] = byTitle('Fix the CSV import crash');
  const [demo] = byTitle('Record the product demo');
  const [send] = byTitle('Send the demo recording to Acorn');
  assert.equal(csv.due, '2026-12-18');
  assert.equal(csv.status, 'doing');
  assert.deepEqual(demo.blockedBy, [csv.id]);
  assert.deepEqual(send.blockedBy, [demo.id]);
  assert.deepEqual(criticalPath(s.tasks), [csv.id, demo.id, send.id]);
  const venues = byTitle('Book the venue for the January offsite');
  assert.deepEqual(venues.map((v) => v.due), ['2026-12-15', '2026-12-26']);
  const thread = buildThreads(s.tasks, s.notes, TODAY).find((t) => t.taskIds.length === 2);
  assert.ok(thread, 'venue promise forms one commitment thread');
  assert.ok(thread.slipCount >= 1);
  assert.equal(new Set(s.tasks.map((t) => t.id)).size, s.tasks.length);
  assert.deepEqual(sanitizeState(s), s, 'seed survives a storage round trip unchanged');
});

test('sampleState links the seeded demo task to the CSV task via detectDependencies', () => {
  let n = 0;
  const s = sampleState(TODAY, () => 'id' + ++n);
  const demoLine = SAMPLE_NOTE.split('\n').find((l) => l.includes('record the product demo')) as string;
  const demo = s.tasks.find((t) => t.title === 'Record the product demo');
  const csv = s.tasks.find((t) => t.title === 'Fix the CSV import crash');
  assert.ok(demo && csv);
  const links = detectDependencies([{ key: demo.id, title: demo.title, text: demoLine }], s.tasks.map((t) => ({ id: t.id, title: t.title })));
  assert.deepEqual(links, [{ blocked: demo.id, blocker: csv.id, cue: 'once' }]);
});
