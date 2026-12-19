import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Note, Task } from '../persist.ts';
import {
  applyDecisionRows,
  applyPull,
  decisionsFromNotes,
  diffDecisions,
  diffForPush,
  fieldsOf,
  fromRemoteTask,
  loadSyncState,
  mergeTask,
  nextCursor,
  ownerOf,
  pullSince,
  saveSyncState,
  syncKey,
  teamDecisions,
  toRemoteTask,
  freshSyncState,
  type TaskFields,
} from './merge.ts';

const TEAM = '00000000-0000-4000-8000-000000000001';

function task(id: string, over: Partial<Task> = {}): Task {
  return {
    id,
    title: `Task ${id}`,
    status: 'todo',
    assignee: 'Priya',
    due: '2026-12-24',
    priority: 'high',
    sourceNoteId: 'note-1',
    position: 1,
    notes: 'private free text',
    createdAt: '2026-12-19T10:00:00.000Z',
    blockedBy: [],
    ...over,
  };
}

function note(over: Partial<Note> = {}): Note {
  return {
    id: 'note-1',
    title: 'Planning sync',
    body: 'SECRET BODY: we decided to ship on Friday',
    createdAt: '2026-12-18T09:30:00.000Z',
    updatedAt: '2026-12-18T09:30:00.000Z',
    extraction: { bodyHash: 1, at: '2026-12-18T09:31:00.000Z', ms: 3, actionCount: 1, decisions: [{ text: 'Ship on Friday', start: 12, end: 40, confidence: 0.9 }] },
    tags: [],
    ...over,
  };
}

const KEYS = ['assignee', 'blocked_by', 'deleted_at', 'due', 'id', 'position', 'priority', 'source_note_title', 'status', 'team_id', 'title'];

test('toRemoteTask carries exactly the D-1 whitelist', () => {
  const row = toRemoteTask(task('a'), TEAM, 'Planning sync');
  assert.deepEqual(Object.keys(row).sort(), KEYS);
  assert.equal(row.source_note_title, 'Planning sync');
  assert.equal(row.deleted_at, null);
  for (const k of ['body', 'notes', 'extraction', 'sourceNoteId', 'createdAt']) assert.ok(!(k in row), k);
});

test('no push payload contains a body, task notes, an extraction or a transcript', () => {
  const tasks = [task('a'), task('b', { status: 'doing' })];
  const snapshot: Record<string, TaskFields> = { gone: fieldsOf(task('gone')), b: fieldsOf(task('b')) };
  const plan = diffForPush(tasks, snapshot, TEAM, () => 'Planning sync', { deleted: new Set(['gone']) });
  const decisions = diffDecisions(decisionsFromNotes([note()]), { 'old:1': 'x\u00002026-01-01\u0000t' }, TEAM);
  assert.equal(plan.patches.length, 1);
  const json = JSON.stringify([plan.upserts, plan.patches, plan.tombstones, decisions.rows]);
  for (const bad of ['body', '"notes"', 'extraction', 'transcript', 'SECRET BODY', 'private free text']) assert.ok(!json.includes(bad), bad);
  for (const r of [...plan.upserts, ...plan.tombstones, ...plan.patches.map((p) => p.row)]) assert.deepEqual(Object.keys(r).sort(), KEYS);
  for (const p of plan.patches) for (const k of Object.keys(p.patch)) assert.ok(KEYS.includes(k), k);
  for (const r of decisions.rows) assert.deepEqual(Object.keys(r).sort(), ['decided_on', 'deleted_at', 'local_key', 'note_title', 'team_id', 'text']);
});

test('fromRemoteTask keeps the local notes and source note; new tasks get empty ones', () => {
  const local = task('a');
  const row = { ...toRemoteTask(local, TEAM, null), title: 'Renamed', status: 'doing' };
  const merged = fromRemoteTask(row, local)!;
  assert.equal(merged.title, 'Renamed');
  assert.equal(merged.status, 'doing');
  assert.equal(merged.notes, 'private free text');
  assert.equal(merged.sourceNoteId, 'note-1');
  const fresh = fromRemoteTask(row, null)!;
  assert.equal(fresh.notes, '');
  assert.equal(fresh.sourceNoteId, null);
});

test('fromRemoteTask clamps untrusted rows like persist.ts', () => {
  assert.equal(fromRemoteTask({ id: 'x', title: 'T', status: 'weird' }), null);
  const t = fromRemoteTask({ id: 'x', title: 'y'.repeat(500), status: 'done', priority: 'urgent', due: 'soon', blocked_by: ['x', 'b', 'b'] })!;
  assert.equal(t.title.length, 200);
  assert.equal(t.priority, 'medium');
  assert.equal(t.due, null);
  assert.deepEqual(t.blockedBy, ['b']);
});

test('mergeTask: local changes win per field, the rest comes from remote', () => {
  const base = fieldsOf(task('a'));
  const local = { ...base, status: 'doing' as const };
  const remote = { ...base, title: 'Remote title', assignee: 'Sam' };
  const m = mergeTask(base, local, remote);
  assert.equal(m.status, 'doing');
  assert.equal(m.title, 'Remote title');
  assert.equal(m.assignee, 'Sam');
  // both changed the same field: local wins
  assert.equal(mergeTask(base, { ...base, title: 'L' }, { ...base, title: 'R' }).title, 'L');
  // arrays compare by value
  assert.deepEqual(mergeTask({ ...base, blockedBy: ['x'] }, { ...base, blockedBy: ['x'] }, { ...base, blockedBy: ['y'] }).blockedBy, ['y']);
});

test('mergeTask with no base: remote-only takes remote, local-only keeps local', () => {
  const remote = fieldsOf(task('a', { title: 'R' }));
  assert.equal(mergeTask(null, null, remote).title, 'R');
  assert.equal(mergeTask(null, fieldsOf(task('a', { title: 'L' })), remote).title, 'L');
});

test('diffForPush: new and changed tasks plus tombstones for snapshot ids deleted here', () => {
  const same = task('same');
  const changed = task('changed', { status: 'done' });
  const plan = diffForPush(
    [same, changed, task('new')],
    { same: fieldsOf(same), changed: fieldsOf(task('changed')), gone: fieldsOf(task('gone')) },
    TEAM,
    () => null,
    { deleted: new Set(['gone']), now: '2026-12-19T12:00:00.000Z' },
  );
  assert.deepEqual(plan.upserts.map((r) => r.id), ['new']);
  assert.deepEqual(plan.patches.map((p) => [p.id, p.patch]), [['changed', { status: 'done' }]], 'MD-01: only the changed column');
  assert.deepEqual(plan.tombstones.map((r) => [r.id, r.deleted_at]), [['gone', '2026-12-19T12:00:00.000Z']]);
  assert.deepEqual(plan.lost, []);
});

test('CR-01 diffForPush: snapshot ids missing without a delete are lost, never tombstoned', () => {
  // A store that failed to load shows the 8-task sample; the snapshot holds the team's 10 tasks.
  const snapshot = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`t${i}`, fieldsOf(task(`t${i}`))]));
  const plan = diffForPush([task('sample-1'), task('sample-2')], snapshot, TEAM, () => null, { deleted: new Set(['t3']) });
  assert.deepEqual(plan.tombstones.map((r) => r.id), ['t3']);
  assert.equal(plan.lost.length, 9);
  assert.ok(!plan.lost.includes('t3'));
  // No deleted set at all: nothing is tombstoned.
  assert.deepEqual(diffForPush([], snapshot, TEAM, () => null).tombstones, []);
});

test('applyPull: remote changes land, local edits survive, tombstones remove', () => {
  const a = task('a');
  const b = task('b');
  const snapshot = { a: fieldsOf(a), b: fieldsOf(b) };
  const localA = { ...a, priority: 'low' as const }; // edited here since the base
  const rows = [
    { ...toRemoteTask(a, TEAM, null), status: 'doing', updated_at: '2026-12-19T10:00:01Z' },
    { ...toRemoteTask(b, TEAM, null), deleted_at: '2026-12-19T10:00:02Z' },
    { ...toRemoteTask(task('c', { title: 'From Sam' }), TEAM, 'Sam notes'), updated_at: '2026-12-19T10:00:03Z' },
  ];
  const r = applyPull([localA, b], { snapshot, titles: {} }, rows);
  const upA = r.upserts.find((t) => t.id === 'a')!;
  assert.equal(upA.status, 'doing');
  assert.equal(upA.priority, 'low');
  assert.equal(upA.notes, 'private free text');
  assert.deepEqual(r.removeIds, ['b']);
  assert.ok(!('b' in r.snapshot));
  const c = r.upserts.find((t) => t.id === 'c')!;
  assert.equal(c.title, 'From Sam');
  assert.equal(c.notes, '');
  assert.equal(r.titles.c, 'Sam notes');
  assert.equal(r.snapshot.a.status, 'doing');
  assert.equal(r.snapshot.a.priority, 'high', 'snapshot is what the server has, so the local edit still pushes');
});

test('applyPull: a tombstone for a task changed locally since the base keeps it and re-pushes', () => {
  const a = task('a');
  const r = applyPull([{ ...a, title: 'Edited here' }], { snapshot: { a: fieldsOf(a) }, titles: {} }, [{ ...toRemoteTask(a, TEAM, null), deleted_at: 'x' }]);
  assert.deepEqual(r.removeIds, []);
  assert.ok(!('a' in r.snapshot));
  const plan = diffForPush([{ ...a, title: 'Edited here' }], r.snapshot, TEAM, () => null);
  assert.equal(plan.upserts[0].id, 'a');
  assert.equal(plan.upserts[0].deleted_at, null);
});

test('CR-01 applyPull: a row re-read by the cursor overlap does not bring back a task deleted here', () => {
  const a = task('a');
  const row = { ...toRemoteTask(a, TEAM, null), updated_at: '2026-12-19T10:00:00Z' };
  const r = applyPull([], { snapshot: { a: fieldsOf(a) }, titles: {} }, [row]);
  assert.deepEqual(r.upserts, []);
  assert.ok('a' in r.snapshot, 'base kept, so the push sends the tombstone');
  // A teammate changed it meanwhile: their edit wins over the local delete, as edits win over tombstones.
  const edited = applyPull([], { snapshot: { a: fieldsOf(a) }, titles: {} }, [{ ...row, title: 'Renamed' }]);
  assert.equal(edited.upserts[0]?.title, 'Renamed');
});

test('decisionsFromNotes: key, text, date and title; never the body', () => {
  const rows = decisionsFromNotes([note(), note({ id: 'n2', extraction: null })]);
  assert.deepEqual(rows, [{ local_key: 'note-1:12', text: 'Ship on Friday', decided_on: '2026-12-18', note_title: 'Planning sync' }]);
  assert.ok(!JSON.stringify(rows).includes('SECRET'));
});

test('diffDecisions pushes new/changed and tombstones removed keys', () => {
  const local = decisionsFromNotes([note()]);
  const first = diffDecisions(local, {}, TEAM);
  assert.equal(first.rows.length, 1);
  assert.equal(diffDecisions(local, first.pushed, TEAM).rows.length, 0);
  const gone = diffDecisions([], first.pushed, TEAM, 'now');
  assert.equal(gone.rows[0].deleted_at, 'now');
  assert.deepEqual(gone.pushed, {});
});

test('team decisions exclude this browser\u2019s notes and drop tombstones', () => {
  let remote = applyDecisionRows({}, [
    { local_key: 'note-1:12', text: 'Mine', decided_on: '2026-12-18', note_title: 'P', created_by: 'u1', updated_at: 'a' },
    { local_key: 'other:3', text: 'Theirs', decided_on: '2026-12-19', note_title: 'Q', created_by: 'u2', updated_at: 'b' },
    { local_key: 'other:9', text: 'Old', decided_on: '2026-12-01', note_title: 'Q', created_by: 'u2', updated_at: 'c' },
  ]);
  assert.deepEqual(teamDecisions(remote, new Set(['note-1'])).map((d) => d.text), ['Theirs', 'Old']);
  remote = applyDecisionRows(remote, [{ local_key: 'other:9', deleted_at: 'x' }]);
  assert.deepEqual(teamDecisions(remote, new Set(['note-1'])).map((d) => d.text), ['Theirs']);
});

test('nextCursor keeps the max updated_at; pullSince subtracts the 5 s overlap', () => {
  assert.equal(nextCursor([], null), null);
  assert.equal(nextCursor([{ updated_at: '2026-12-19T10:00:00Z' }, { updated_at: '2026-12-19T10:00:05Z' }, { updated_at: 'bad' }], null), '2026-12-19T10:00:05Z');
  assert.equal(nextCursor([{ updated_at: '2026-12-19T09:00:00Z' }], '2026-12-19T10:00:00Z'), '2026-12-19T10:00:00Z');
  assert.equal(pullSince('2026-12-19T10:00:05.000Z'), '2026-12-19T10:00:00.000Z');
  assert.equal(pullSince(null), null);
});

test('sync state round-trips under deskmind:sync:<userId>; malformed JSON is fresh', () => {
  const m = new Map<string, string>();
  const kv = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
  const s = { ...freshSyncState(), teamId: TEAM, claimed: true, cursor: 'c', snapshot: { a: fieldsOf(task('a')) }, titles: { a: 'T' } };
  assert.ok(saveSyncState(kv, 'u1', s));
  assert.ok(m.has(syncKey('u1')));
  assert.equal(syncKey('u1'), 'deskmind:sync:u1');
  assert.deepEqual(loadSyncState(kv, 'u1'), s);
  m.set(syncKey('u2'), '{nope');
  assert.deepEqual(loadSyncState(kv, 'u2'), freshSyncState());
  m.set(syncKey('u3'), JSON.stringify({ teamId: 5, snapshot: { bad: { title: 'x', status: 'nope' } } }));
  assert.deepEqual(loadSyncState(kv, 'u3'), freshSyncState());
});

test('ownerOf tells unclaimed, mine and another account apart', () => {
  const m = new Map<string, string>();
  const kv = { getItem: (k: string) => m.get(k) ?? null };
  assert.equal(ownerOf(kv, 'u1'), 'unclaimed');
  m.set('deskmind:owner', 'u1');
  assert.equal(ownerOf(kv, 'u1'), 'mine');
  assert.equal(ownerOf(kv, 'u2'), 'other');
});
