// HI-02: account data leaves the device at sign-out, and a tab-scoped account's data never reaches
// the next person on a shared computer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemStorage, installBrowser } from './cloud/testkit.test-util.ts';
import { EPHEMERAL_KEY, accountKeys, accountLockName, keepOnDevice, markSessionScope, orphanedEphemeralOwner } from './accountData.ts';

const { local } = installBrowser({
  'deskmind:v': '4',
  'deskmind:meta': JSON.stringify({ teamName: 'Acme', members: [], notes: [{ id: 'n1', title: 'Private 1:1', createdAt: '2026-12-19T10:00:00.000Z', updatedAt: '2026-12-19T10:00:00.000Z', tags: [] }], tasks: [{ id: 't1', title: 'Teammate task', status: 'todo', position: 1 }] }),
  'deskmind:note:n1': JSON.stringify({ id: 'n1', body: 'SECRET BODY', extraction: null }),
  'deskmind:sync:user-a': '{"teamId":"T"}',
  'deskmind:owner': 'user-a',
  'deskmind:board-filter': 'Priya',
  'deskmind:account-used': '1',
  'deskmind:session': '{}',
  'backend-auth-token:session': 'sdk',
});
const store = await import('./store.ts');

test('accountKeys: workspace, sync and owner keys; never the session, preferences or other apps', () => {
  const kv = new MemStorage({ 'deskmind:meta': '', 'deskmind:note:x': '', 'deskmind:sync:u': '', 'deskmind:owner': '', 'deskmind:session': '', 'deskmind:account-used': '', 'deskmind:auth-store': '', other: '' });
  assert.deepEqual(accountKeys(kv).sort(), ['deskmind:meta', 'deskmind:note:x', 'deskmind:owner', 'deskmind:sync:u']);
});

test('HI-02 clearAccountData: notes, tasks and team data leave; the sample workspace is written', () => {
  assert.equal(store.getState().notes[0]?.title, 'Private 1:1');
  store.clearAccountData();
  assert.ok(!store.getState().notes.some((n) => n.title === 'Private 1:1'));
  assert.ok(!store.getState().tasks.some((t) => t.title === 'Teammate task'));
  assert.equal(local.getItem('deskmind:note:n1'), null);
  assert.equal(local.getItem('deskmind:sync:user-a'), null);
  assert.equal(local.getItem('deskmind:owner'), null);
  assert.equal(local.getItem('deskmind:board-filter'), null);
  assert.ok(!(local.getItem('deskmind:meta') ?? '').includes('Private 1:1'));
  assert.equal(local.getItem('deskmind:account-used'), '1');
  assert.equal(local.getItem('backend-auth-token:session'), 'sdk', 'the SDK clears its own session');
});

test('HI-02: a not-remembered account is tab-scoped; the next guest or account clears it', () => {
  const kv = new MemStorage();
  markSessionScope(kv, 'user-a', false);
  assert.equal(kv.getItem(EPHEMERAL_KEY), 'user-a');
  assert.equal(orphanedEphemeralOwner(kv, 'user-a', []), null, 'still the same account');
  assert.equal(orphanedEphemeralOwner(kv, null, []), 'user-a', 'a guest after the tab closed');
  assert.equal(orphanedEphemeralOwner(kv, 'user-b', []), 'user-a', 'another account');
  assert.equal(orphanedEphemeralOwner(kv, null, [accountLockName('user-a')]), null, "A's tab is still open");
  markSessionScope(kv, 'user-a', true);
  assert.equal(orphanedEphemeralOwner(kv, null, []), null, 'remembered: kept');
  markSessionScope(kv, 'user-a', false);
  keepOnDevice(kv);
  assert.equal(orphanedEphemeralOwner(kv, null, []), null, '"Keep on this device" at sign-out');
});

test("HI-02: an open tab of the account (its Web Lock) keeps another tab's guest start from clearing", async () => {
  const { heldLockNames, holdLock } = await import('./accountData.ts');
  const release = holdLock(accountLockName('user-a'));
  await new Promise((r) => setTimeout(r, 5));
  assert.ok((await heldLockNames()).includes(accountLockName('user-a')));
  release();
  await new Promise((r) => setTimeout(r, 5));
  assert.ok(!(await heldLockNames()).includes(accountLockName('user-a')));
});
