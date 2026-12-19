import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ingest } from '../engine/ingest.ts';
import type { Action, Decision, Turn } from '../engine/types.ts';
import type { Task } from './persist.ts';
import { buildThreads } from './commitments.ts';
import { keyMoments, talkTime, upNext } from './insights.ts';
import { sampleState } from './sample.ts';

const action = (title: string, start: number, turnIndex: number): Action => ({
  title,
  text: title,
  owner: null,
  ownerSource: null,
  due: null,
  duePhrase: null,
  dueConfidence: null,
  priority: 'medium',
  confidence: 0.9,
  start,
  end: start + title.length,
  turnIndex,
});
const decision = (text: string, start: number, turnIndex: number): Decision => ({ text, confidence: 0.9, start, end: start + text.length, turnIndex });

const VTT = `WEBVTT

00:00:01.000 --> 00:00:05.000
<v Priya>Morning everyone.

00:01:05.000 --> 00:01:09.000
<v Tomas>I will fix the CSV import.

01:02:03.000 --> 01:02:08.000
<v Priya>We agreed to go with Postmark.
`;

test('keyMoments uses transcript clock labels for timed turns', () => {
  const { turns } = ingest(VTT);
  assert.equal(turns[1].startSec, 65);
  assert.equal(turns[2].startSec, 3723);
  const m = keyMoments({ turns, actions: [action('Fix the CSV import', turns[1].offset, 1)], decisions: [decision('We agreed to go with Postmark.', turns[2].offset, 2)] }, VTT);
  assert.deepEqual(m.map((x) => [x.kind, x.at]), [['action', '01:05'], ['decision', '1:02:03']]);
  assert.equal(m[0].label, 'Fix the CSV import');
});

test('keyMoments uses line numbers for typed notes, sorted, capped, labels cut', () => {
  const body = 'Sync.\n\nPriya will send the deck.\n' + 'We decided '.repeat(12) + 'done.';
  const { turns } = ingest(body);
  const third = body.indexOf('Priya');
  const fourth = body.indexOf('We decided');
  const long = body.slice(fourth);
  const m = keyMoments({ turns, actions: [action('Send the deck', third, 0)], decisions: [decision(long, fourth, 0)] }, body);
  assert.deepEqual(m.map((x) => x.at), ['Line 3', 'Line 4']);
  assert.equal(m[1].label.length, 80);
  assert.ok(m[1].label.endsWith('…'));
  const many = Array.from({ length: 12 }, (_, i) => action(`Task ${i}`, 100 - i, 0));
  const capped = keyMoments({ turns, actions: many, decisions: [] }, body);
  assert.equal(capped.length, 8);
  for (let i = 1; i < capped.length; i++) assert.ok(capped[i].start >= capped[i - 1].start);
});

const turn = (speaker: string | null, text: string, startSec: number | null): Turn => ({ speaker, text, startSec, offset: 0, runs: [] });

test('talkTime with timed turns uses durations and sums to 100', () => {
  const r = talkTime([turn('A', 'hi', 0), turn('B', 'hello', 10), turn('A', 'one two three four five', 40)]);
  // A: 10 + 5/2.5=2 -> 12; B: 30. total 42.
  assert.deepEqual(r.map((x) => x.speaker), ['B', 'A']);
  assert.equal(r.reduce((a, x) => a + x.pct, 0), 100);
  assert.equal(r[0].pct, 71);
  assert.equal(r[1].pct, 29);
});

test('talkTime untimed uses words, ignores null speakers, largest remainder', () => {
  const r = talkTime([turn('A', 'a b c', null), turn('B', 'a b c', null), turn('C', 'a b c', null), turn(null, 'x y z w', null)]);
  assert.equal(r.length, 3);
  assert.equal(r.reduce((a, x) => a + x.pct, 0), 100);
  assert.deepEqual(r.map((x) => x.pct).sort(), [33, 33, 34]);
  assert.deepEqual(talkTime([turn(null, 'just notes', null)]), []);
  assert.deepEqual(talkTime([]), []);
});

test('talkTime caps a long gap at 600 s', () => {
  const r = talkTime([turn('A', 'x', 0), turn('B', 'y', 5000), turn('A', 'z', 5600)]);
  // A: 600 + 0.4; B: 600
  assert.equal(r.reduce((a, x) => a + x.pct, 0), 100);
  assert.ok(Math.abs(r[0].share - 0.5) < 0.01);
});

const task = (id: string, extra: Partial<Task>): Task => ({
  id,
  title: `Task ${id}`,
  status: 'todo',
  assignee: null,
  due: null,
  priority: 'medium',
  sourceNoteId: null,
  position: 0,
  notes: '',
  createdAt: '2026-12-01T00:00:00.000Z',
  blockedBy: [],
  ...extra,
});

test('upNext lists open dated tasks soonest first with overdue and blockers', () => {
  const tasks = [
    task('done', { status: 'done', due: '2026-12-01' }),
    task('undated', {}),
    task('later', { due: '2026-12-30' }),
    task('lowSame', { due: '2026-12-20', priority: 'low' }),
    task('highSame', { due: '2026-12-20', priority: 'high', blockedBy: ['over', 'done'] }),
    task('over', { due: '2026-12-18', status: 'doing', assignee: 'Tomas' }),
  ];
  const r = upNext(tasks, '2026-12-19');
  assert.deepEqual(r.map((x) => x.id), ['over', 'highSame', 'lowSame']);
  assert.equal(r[0].overdue, true);
  assert.equal(r[0].assignee, 'Tomas');
  assert.equal(r[1].overdue, false);
  assert.deepEqual(r[1].blockers, ['Task over']);
  assert.equal(upNext(tasks, '2026-12-19', 10).length, 4);
});

test('upNext lists a commitment that slipped across meetings once, with its latest due date', () => {
  // The seed books the venue in two meetings on purpose (a slipped promise): two tasks, one thread.
  const today = '2026-12-19';
  let n = 0;
  const { tasks, notes } = sampleState(today, () => `id-${++n}`);
  const venue = tasks.filter((t) => t.title === 'Book the venue for the January offsite');
  assert.equal(venue.length, 2, 'the seed keeps both mentions as tasks');
  const threads = buildThreads(tasks, notes, today);

  const r = upNext(tasks, today, 10, threads);
  const shown = r.filter((x) => x.title === 'Book the venue for the January offsite');
  assert.equal(shown.length, 1);
  const latest = venue.reduce((a, b) => ((a.due ?? '') > (b.due ?? '') ? a : b));
  assert.equal(shown[0].id, latest.id);
  assert.equal(shown[0].due, latest.due);
  assert.equal(new Set(r.map((x) => x.title)).size, r.length, 'no title twice');

  // Without threads (old behaviour) the same promise took two of the three slots.
  assert.equal(upNext(tasks, today, 10).filter((x) => x.title === shown[0].title).length, 2);
});

test('upNext drops an earlier open mention once the latest mention of the promise is done', () => {
  const tasks = [
    task('a', { title: 'Book the venue', assignee: 'Marco', due: '2026-12-15', sourceNoteId: 'n1' }),
    task('b', { title: 'Book the venue', assignee: 'Marco', due: '2026-12-26', sourceNoteId: 'n2', status: 'done' }),
  ];
  const threads = [{ taskIds: ['a', 'b'] }] as unknown as Parameters<typeof upNext>[3];
  // The latest mention is done, so the promise is kept and nothing open is listed for it.
  assert.deepEqual(upNext(tasks, '2026-12-19', 3, threads).map((x) => x.id), []);
});
