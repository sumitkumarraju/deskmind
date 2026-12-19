// CR-01: a workspace that failed to load (newer schema, corrupt meta) must never drive a push.
// Its own file: store.ts reads localStorage once at import, so each starting state needs a process.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeBackend, installBrowser, tick, waitFor } from './testkit.test-util.ts';

const USER = 'user-a';
const TEAM = '00000000-0000-4000-8000-0000000000aa';
const ids = Array.from({ length: 10 }, (_, i) => `team-task-${i}`);
const fields = (i: number) => ({ title: `Team task ${i}`, status: 'todo', assignee: null, due: null, priority: 'medium', position: i, blockedBy: [] });

const { local } = installBrowser({
  'deskmind:v': '5', // written by a newer deploy: loadState refuses it (migration-failed)
  'deskmind:meta': '{"future":true}',
  'deskmind:owner': USER,
  [`deskmind:sync:${USER}`]: JSON.stringify({
    teamId: TEAM,
    teamName: 'Team',
    claimed: true,
    cursor: '2026-12-19T09:00:00.000Z',
    snapshot: Object.fromEntries(ids.map((id, i) => [id, fields(i)])),
    decisionsPushed: { 'n1:0': 'We ship\u00002026-12-18\u0000Plan' },
    remoteDecisions: {},
    titles: {},
    members: {},
  }),
});

const store = await import('../store.ts');
const runner = await import('./syncRunner.ts');

test('CR-01: a store that failed to load never pushes tombstones or sample tasks', async () => {
  assert.equal(store.workspaceTrusted(), false);
  const fake = fakeBackend(USER);
  fake.addTeam(TEAM);
  for (const [i, id] of ids.entries()) fake.db.tasks.push({ team_id: TEAM, id, ...fields(i), blocked_by: [], deleted_at: null, updated_at: '2026-12-19T09:00:00.000Z' });
  runner.setBackendForTests(async () => fake.client);
  runner.startSync(USER, 'localStorage', 'A');
  await waitFor(() => runner.syncCycles() > 0);
  await tick(20);
  const status = runner.getSyncView().status;
  runner.stopSync();
  const writes = fake.ops.filter((o) => o.kind !== 'select');
  assert.deepEqual(writes, [], 'no write reaches the team');
  assert.equal(fake.db.tasks.filter((t) => t.deleted_at).length, 0);
  assert.equal(status, 'paused');
  // The newer store is left as it was.
  assert.equal(local.getItem('deskmind:v'), '5');
});
