import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildThreads, openPromisesByPerson, priorMentions, similarTitles, threadForTask } from './commitments.ts';
import type { Note, Task } from './persist.ts';

const TODAY = '2026-12-18';

function note(id: string, date: string): Note {
  return { id, title: id, body: '', createdAt: date + 'T10:00:00.000Z', updatedAt: date + 'T10:00:00.000Z', extraction: null, tags: [] };
}
function task(id: string, title: string, assignee: string | null, noteId: string | null, due: string | null, status: Task['status'] = 'todo', createdAt = '2026-12-01T09:00:00.000Z'): Task {
  return { id, title, status, assignee, due, priority: 'medium', sourceNoteId: noteId, position: 0, notes: '', createdAt, blockedBy: [] };
}

const notes = [note('n1', '2026-12-02'), note('n2', '2026-12-09'), note('n3', '2026-12-16')];
const tasks: Task[] = [
  task('t1', 'Send the pricing deck to Acme', 'Maya', 'n1', '2026-12-04'),
  task('t2', 'send pricing deck', 'maya', 'n2', '2026-12-11'),
  task('t3', 'Send pricing deck to Acme', 'Maya', 'n3', '2026-12-11'),
  task('t4', 'Fix CSV import', 'Tomas', 'n1', null),
  task('t5', 'Fix the CSV import', 'Tomas', 'n2', null, 'done'),
  task('t6', 'Write launch blog post', null, 'n1', null),
  task('t7', 'Write launch blog post', null, 'n2', null),
];

test('similarTitles uses Jaccard or containment on normalized tokens', () => {
  assert.equal(similarTitles('Send the pricing deck to Acme', 'send pricing deck'), true);
  assert.equal(similarTitles('Fix CSV import', 'Write launch blog post'), false);
});

test('repeated commitment across three meetings becomes one thread, slipped twice', () => {
  const threads = buildThreads(tasks, notes, TODAY);
  const maya = threadForTask(threads, 't1');
  assert.ok(maya);
  assert.deepEqual(maya.taskIds, ['t1', 't2', 't3']);
  assert.equal(maya.repeated, true);
  assert.equal(maya.slipCount, 2);
  assert.equal(maya.status, 'open');
  assert.equal(maya.firstDate, '2026-12-02');
  assert.equal(maya.lastDue, '2026-12-11');
  assert.equal(maya.title, 'Send pricing deck to Acme');
  assert.deepEqual(maya.mentions.map((m) => m.date), ['2026-12-02', '2026-12-09', '2026-12-16']);
});

test('thread is done when the latest mention is done', () => {
  const t = threadForTask(buildThreads(tasks, notes, TODAY), 't4');
  assert.ok(t);
  assert.equal(t.status, 'done');
  assert.equal(t.slipCount, 0);
});

test('unowned tasks never thread', () => {
  const threads = buildThreads(tasks, notes, TODAY);
  assert.equal(threadForTask(threads, 't6'), null);
  assert.equal(threadForTask(threads, 't7'), null);
  assert.equal(threads.length, 2);
});

test('tasks from the same note never thread', () => {
  const same = [task('a', 'Book the venue', 'Marco', 'n1', null), task('b', 'Book venue', 'Marco', 'n1', null)];
  assert.deepEqual(buildThreads(same, notes, TODAY), []);
});

test('null source note threads only across different days', () => {
  const loose = [
    task('a', 'Book the venue', 'Marco', null, null, 'todo', '2026-12-01T09:00:00.000Z'),
    task('b', 'Book venue', 'Marco', null, null, 'todo', '2026-12-01T15:00:00.000Z'),
    task('c', 'Book venue', 'Marco', null, null, 'todo', '2026-12-05T09:00:00.000Z'),
  ];
  const threads = buildThreads(loose, [], TODAY);
  assert.equal(threads.length, 1);
  assert.deepEqual(threads[0].taskIds, ['a', 'c']);
});

test('thread ids are deterministic', () => {
  const a = buildThreads(tasks, notes, TODAY).map((t) => t.id);
  const b = buildThreads([...tasks].reverse(), notes, TODAY).map((t) => t.id);
  assert.deepEqual(a, b);
  assert.ok(a.every((id) => /^c[0-9a-z]+$/.test(id)));
});

test('priorMentions is null for a first mention and counts earlier ones', () => {
  assert.equal(priorMentions(tasks, notes, { owner: 'Maya', title: 'Send pricing deck', noteId: 'n1' }), null);
  const p = priorMentions(tasks, notes, { owner: 'Maya', title: 'Send pricing deck', noteId: 'n3' });
  assert.ok(p);
  assert.equal(p.count, 2);
  assert.equal(p.firstDate, '2026-12-02');
  assert.equal(p.slipCount, 2);
  assert.equal(priorMentions(tasks, notes, { owner: null, title: 'Write launch blog post', noteId: 'n3' }), null);
});

test('openPromisesByPerson sorts by slipped then open', () => {
  const threads = buildThreads(tasks, notes, TODAY);
  const rows = openPromisesByPerson(threads, tasks);
  assert.deepEqual(rows[0], { person: 'Maya', open: 3, slipped: 1 });
  assert.deepEqual(rows[1], { person: 'Tomas', open: 1, slipped: 0 });
  assert.equal(rows.length, 2);
});
