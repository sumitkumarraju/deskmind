// Sync runner against an in-memory Data API (04 review fixes). The store starts as a fresh sample
// workspace in a fake localStorage; each test resets it and starts a new runner session.
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { fakeBackend, installBrowser, tick, waitFor } from './testkit.test-util.ts';
import type { Task } from '../persist.ts';

const { local } = installBrowser();
const store = await import('../store.ts');
const runner = await import('./syncRunner.ts');
const merge = await import('./merge.ts');

const USER = 'user-a';
const TEAM = '00000000-0000-4000-8000-0000000000aa';

function remoteTask(id: string, over: Record<string, unknown> = {}) {
  return { team_id: TEAM, id, title: `Remote ${id}`, status: 'todo', assignee: null, due: null, priority: 'medium', position: 1, blocked_by: [], source_note_title: null, deleted_at: null, updated_at: '2026-12-19T09:00:00.000Z', ...over };
}

/** Fresh workspace with no tasks, no sync state, and a runner signed in as USER on TEAM. */
async function start(seed: (fake: ReturnType<typeof fakeBackend>) => void = () => {}) {
  runner.stopSync();
  store.resetWorkspace();
  store.applyRemote({ upserts: [], removeIds: store.getState().tasks.map((t) => t.id), members: [] });
  const fake = fakeBackend(USER);
  fake.addTeam(TEAM);
  seed(fake);
  runner.setBackendForTests(async () => fake.client);
  const before = runner.syncCycles();
  runner.startSync(USER, 'localStorage', 'A');
  await waitFor(() => runner.syncCycles() > before);
  return fake;
}

async function syncOnce() {
  await waitFor(() => runner.getSyncView().status !== 'syncing');
  const before = runner.syncCycles();
  runner.syncNow();
  await waitFor(() => runner.syncCycles() > before);
  await tick(5);
}

const localIds = () => store.getState().tasks.map((t: Task) => t.id).sort();
const syncState = () => merge.loadSyncState(local, USER);

afterEach(() => runner.stopSync());

test('CR-01: a task the user deletes pushes one tombstone and leaves the deleted list', async () => {
  const fake = await start((f) => f.db.tasks.push(remoteTask('r1'), remoteTask('r2')));
  assert.deepEqual(localIds(), ['r1', 'r2']);
  store.deleteTask('r1');
  assert.ok(store.deletedTaskIds().has('r1'));
  await syncOnce();
  assert.ok(fake.db.tasks.find((t) => t.id === 'r1')?.deleted_at, 'r1 is a tombstone on the team');
  assert.equal(fake.db.tasks.find((t) => t.id === 'r2')?.deleted_at, null);
  assert.equal(store.deletedTaskIds().size, 0);
});

test('CR-01: a task missing locally without a delete is pulled back, not tombstoned', async () => {
  const fake = await start((f) => f.db.tasks.push(remoteTask('r1'), remoteTask('r2')));
  // Gone from the store without a user delete (stale tab write, failed load, account switch).
  store.applyRemote({ upserts: [], removeIds: ['r1'], members: [] });
  await syncOnce();
  assert.equal(fake.db.tasks.find((t) => t.id === 'r1')?.deleted_at, null, 'no tombstone');
  assert.equal(syncState().cursor === null || localIds().includes('r1'), true);
  await syncOnce();
  assert.deepEqual(localIds(), ['r1', 'r2'], 'the full pull brought it back');
});
