// Sync runner against an in-memory Data API (04 review fixes). The store starts as an empty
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
async function start(seed: (fake: ReturnType<typeof fakeBackend>) => void = () => {}, prep: () => void = () => {}) {
  runner.stopSync();
  store.resetWorkspace();
  store.applyRemote({ upserts: [], removeIds: store.getState().tasks.map((t) => t.id), members: [] });
  prep();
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

test('HI-01: switching team during a cycle abandons the cycle; the old team keeps its tasks', async () => {
  const T2 = '00000000-0000-4000-8000-0000000000bb';
  const fake = await start((f) => {
    f.db.tasks.push(remoteTask('r1'), remoteTask('r2'));
    f.addTeam(T2, 'Second');
  });
  const release = fake.hold('tasks', 'select');
  const before = runner.syncCycles();
  runner.syncNow();
  await tick(5); // the cycle is waiting on the pull
  runner.setActiveTeam(T2, 'Second');
  release();
  await waitFor(() => runner.syncCycles() > before + 1); // the stale cycle, then the new team's
  await tick(10);
  assert.equal(syncState().teamId, T2, 'the stale cycle did not save the old team back');
  assert.equal(fake.db.tasks.filter((t) => t.deleted_at).length, 0, 'no tombstones in the old team');
  assert.ok(!fake.ops.some((o) => o.kind !== 'select' && o.kind !== 'rpc' && JSON.stringify(o.payload ?? '').includes(TEAM)), 'nothing written to the old team');
});

test("LO-04: a sign-in as someone else mid-cycle never saves A's state under B's key", async () => {
  const fake = await start((f) => f.db.tasks.push(remoteTask('r1')));
  const release = fake.hold('tasks', 'select');
  const before = runner.syncCycles();
  runner.syncNow();
  await tick(5);
  runner.stopSync();
  runner.setBackendForTests(async () => fakeBackend('user-b').client);
  runner.startSync('user-b', 'localStorage', 'B');
  release();
  await waitFor(() => runner.syncCycles() > before + 1);
  await tick(10);
  assert.notEqual(merge.loadSyncState(local, 'user-b').teamId, TEAM);
});

function localTask(id: string, title = `Local ${id}`): Task {
  return { id, title, status: 'todo', assignee: null, due: null, priority: 'medium', sourceNoteId: null, position: 1, notes: '', createdAt: '2026-12-19T10:00:00.000Z', blockedBy: [] };
}

const snapOf = (ids: string[]) => Object.fromEntries(ids.map((id) => [id, merge.fieldsOf(localTask(id, `Remote ${id}`))]));

test("HI-03: Upload to my team leaves the previous account's team tasks out and drops its sync state", async () => {
  const fake = await start(
    () => {},
    () => {
      // Account X synced team TX here: x1 and x2 came from X's teammates. g1 was never synced.
      store.applyRemote({ upserts: [localTask('x1', 'Remote x1'), localTask('x2', 'Remote x2'), localTask('g1')], removeIds: [], members: [] });
      local.setItem('deskmind:owner', 'user-x');
      merge.saveSyncState(local, 'user-x', { ...merge.freshSyncState(), teamId: 'team-x', snapshot: snapOf(['x1', 'x2']) });
    },
  );
  assert.equal(runner.getSyncView().conflict, true);
  const before = runner.syncCycles();
  runner.claimAndUpload();
  await waitFor(() => runner.syncCycles() > before);
  await tick(10);
  const ids = fake.db.tasks.map((t) => t.id).sort();
  assert.deepEqual(ids, ['g1'], "only this browser's own unsynced task uploads");
  assert.deepEqual(localIds(), ['g1']);
  assert.equal(local.getItem('deskmind:sync:user-x'), null);
});

test('HI-03: the original owner claiming back never tombstones their team from a stale snapshot', async () => {
  const fake = await start(
    (f) => f.db.tasks.push(remoteTask('r1'), remoteTask('r2'), remoteTask('r3')),
    () => {
      // USER synced r1..r3 here earlier; then account B claimed the browser and its pulls removed them.
      local.setItem('deskmind:owner', 'user-b');
      merge.saveSyncState(local, USER, { ...merge.freshSyncState(), teamId: TEAM, teamName: 'Team', claimed: true, cursor: '2026-12-19T09:00:00.000Z', snapshot: snapOf(['r1', 'r2', 'r3']) });
      merge.saveSyncState(local, 'user-b', { ...merge.freshSyncState(), teamId: 'team-b', snapshot: snapOf(['b1']) });
      store.applyRemote({ upserts: [localTask('b1', 'Remote b1')], removeIds: [], members: [] });
    },
  );
  const before = runner.syncCycles();
  runner.claimAndUpload();
  await waitFor(() => runner.syncCycles() > before);
  await tick(10);
  assert.equal(fake.db.tasks.filter((t) => t.deleted_at).length, 0, 'no tombstones');
  assert.ok(!fake.db.tasks.some((t) => t.id === 'b1'), "B's team task is not copied into USER's team");
  assert.deepEqual(localIds(), ['r1', 'r2', 'r3']);
});

test("MD-01: a push sends only the fields changed here, so a teammate's concurrent edit survives", async () => {
  const fake = await start((f) => f.db.tasks.push(remoteTask('r1')));
  store.updateTask('r1', { title: 'Renamed here' });
  fake.hooks.beforeWrite = () => {
    const row = fake.db.tasks.find((t) => t.id === 'r1')!;
    row.status = 'done'; // a teammate, after our pull and before our push
    row.updated_at = fake.stamp();
  };
  await syncOnce();
  const row = fake.db.tasks.find((t) => t.id === 'r1')!;
  assert.equal(row.title, 'Renamed here');
  assert.equal(row.status, 'done', "the teammate's status is kept");
  await syncOnce();
  assert.equal(store.getState().tasks.find((t) => t.id === 'r1')?.status, 'done');
  assert.equal(store.getState().tasks.find((t) => t.id === 'r1')?.title, 'Renamed here');
});

test('MD-05: an untouched demo uploads nothing; a sample task the user edits uploads', async () => {
  runner.stopSync();
  store.loadDemoWorkspace(); // the 8 sample tasks, marked as sample
  const fake = fakeBackend(USER);
  fake.addTeam(TEAM);
  runner.setBackendForTests(async () => fake.client);
  const before = runner.syncCycles();
  runner.startSync(USER, 'localStorage', 'A');
  await waitFor(() => runner.syncCycles() > before);
  await tick(5);
  assert.equal(fake.db.tasks.length, 0, 'no sample tasks on the team board');
  const first = store.getState().tasks[0];
  store.updateTask(first.id, { title: 'My real task now' });
  await syncOnce();
  assert.deepEqual(fake.db.tasks.map((t) => t.title), ['My real task now']);
});

test('dropSample: the demo leaves, own work stays, and a changed sample task leaves the team too', async () => {
  const fake = await start((f) => f.addTeam(TEAM, 'Northwind Product'), () => store.loadDemoWorkspace());
  const [moved] = store.getState().tasks;
  store.updateTask(moved.id, { status: 'done' });
  const [own] = store.addTasks([{ title: 'Call the bank', assignee: 'Priya', due: null, priority: 'medium', sourceNoteId: null, blockedBy: [moved.id] }]);
  await syncOnce();
  assert.deepEqual(fake.db.tasks.map((t) => t.id).sort(), [moved.id, own.id].sort());
  store.dropSample();
  assert.deepEqual(store.getState().tasks.map((t) => [t.title, t.blockedBy]), [['Call the bank', []]]);
  assert.deepEqual(store.getState().notes, []);
  assert.deepEqual(store.getState().members.filter((m) => m !== 'Me'), ['Priya'], 'only the name still in use');
  assert.equal(store.getState().teamName, 'My team');
  await syncOnce();
  assert.ok(fake.db.tasks.find((t) => t.id === moved.id)?.deleted_at, 'gone from the team');
  assert.equal(fake.db.tasks.find((t) => t.id === own.id)?.deleted_at, null);
  store.dropSample();
  assert.equal(store.getState().tasks.length, 1, 'running it again changes nothing');
});

test('a team named after the sample by an older build is renamed', async () => {
  const fake = await start((f) => (f.db.teams[0].name = 'Northwind Product'));
  assert.equal(fake.db.teams[0].name, 'My team');
  assert.equal(runner.getSyncView().teamName, 'My team');
});

test('MD-07: cycles take a per-account Web Lock, so two tabs never run one at the same time', async () => {
  const fake = await start((f) => f.db.tasks.push(remoteTask('r1')));
  let release!: () => void;
  const otherTab = new Promise<void>((r) => (release = r));
  let held!: () => void;
  const isHeld = new Promise<void>((r) => (held = r));
  void navigator.locks.request(`deskmind-sync:${USER}`, () => {
    held();
    return otherTab;
  });
  await isHeld;
  const opsBefore = fake.ops.length;
  const before = runner.syncCycles();
  runner.syncNow();
  await tick(30);
  assert.equal(fake.ops.length, opsBefore, 'waits while the other tab syncs');
  release();
  await waitFor(() => runner.syncCycles() > before);
  assert.ok(fake.ops.length > opsBefore);
});

test("MD-07: another tab's team switch during this tab's cycle is not overwritten", async () => {
  const T2 = '00000000-0000-4000-8000-0000000000cc';
  const fake = await start((f) => {
    f.db.tasks.push(remoteTask('r1'));
    f.addTeam(T2, 'Other');
  });
  const release = fake.hold('tasks', 'select');
  const before = runner.syncCycles();
  runner.syncNow();
  await tick(5);
  // The other tab switched team: it wrote a fresh sync state for T2.
  merge.saveSyncState(local, USER, { ...merge.freshSyncState(), teamId: T2, teamName: 'Other', claimed: true });
  release();
  await waitFor(() => runner.syncCycles() > before);
  await tick(5);
  assert.equal(syncState().teamId, T2);
});
