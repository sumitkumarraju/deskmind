import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeBackend } from './testkit.test-util.ts';
import { createTeam } from './teams.ts';

test('MD-04: createTeam is one create_team call (team and owner membership in one transaction)', async () => {
  const fake = fakeBackend('user-a');
  const r = await createTeam(fake.client, '  Product  ', 'Priya');
  assert.equal(r.error, null);
  assert.equal(r.data?.name, 'Product');
  const writes = fake.ops.filter((o) => o.kind !== 'select');
  assert.deepEqual(writes.map((o) => [o.kind, o.table]), [['rpc', 'create_team']]);
  assert.deepEqual(writes[0].payload, { p_name: 'Product', p_display_name: 'Priya' });
  assert.equal(fake.db.team_members.length, 1);
  assert.equal(fake.db.team_members[0].role, 'owner');
});
