import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sessionVerdict } from './sessionCheck.ts';

const live = (id: string) => ({ data: { session: { user: { id } } }, error: null });

test("MD-06: the SDK session must be the device record's account", () => {
  assert.equal(sessionVerdict('user-a', live('user-a')), 'alive');
  assert.equal(sessionVerdict('user-a', live('user-b')), 'mismatch');
});

test('LO-05: 401/403 end the session; an unreachable or failing backend counts as offline', () => {
  assert.equal(sessionVerdict('user-a', { data: { session: null }, error: { status: 0 } }), 'offline');
  assert.equal(sessionVerdict('user-a', { data: { session: null }, error: { status: 503 } }), 'offline');
  assert.equal(sessionVerdict('user-a', { data: null, error: {} }), 'offline');
  assert.equal(sessionVerdict('user-a', { data: { session: null }, error: { status: 401 } }), 'ended');
  assert.equal(sessionVerdict('user-a', { data: { session: null }, error: { status: 403 } }), 'ended');
  assert.equal(sessionVerdict('user-a', { data: { session: null }, error: null }), 'ended');
});
