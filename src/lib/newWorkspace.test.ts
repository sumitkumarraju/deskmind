// A new browser starts empty; a workspace an older build filled with the sample is cleaned on load.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installBrowser } from './cloud/testkit.test-util.ts';
import { SAMPLE_KEY, sampleRecord } from './sampleMark.ts';
import { sampleState } from './sample.ts';
import { writeAll } from './persist.ts';

let n = 0;
const old = sampleState('2026-12-24', () => `id-${++n}`, '2026-12-24T10:00:00.000Z');
const { local } = installBrowser();
// What an older build left behind, after the user moved a card (which renumbers its column) and added a task.
const used = {
  ...old,
  members: [...old.members, 'Rick'],
  tasks: [{ ...old.tasks[0], id: 'mine', title: 'Real task', assignee: 'Rick', blockedBy: [] }, ...old.tasks.map((t) => ({ ...t, position: t.position + 1 }))],
};
writeAll(local, used);
local.setItem(SAMPLE_KEY, JSON.stringify(sampleRecord(old)));
const store = await import('./store.ts');

test('an older sample workspace loads with only the user\'s own work, and stays that way', () => {
  const s = store.getState();
  assert.deepEqual([s.teamName, s.members, s.notes, s.tasks.map((t) => t.title)], ['My team', ['Rick'], [], ['Real task']]);
  assert.equal(local.getItem(SAMPLE_KEY), null);
  assert.ok(!local.keys().some((k) => k.startsWith('deskmind:note:')));
  assert.ok(!(local.getItem('deskmind:meta') ?? '').includes('Priya'));
});

test('people: added once, trimmed, removed; an emptied workspace has none', () => {
  assert.equal(store.addMember('  Asha   Rao '), true);
  assert.equal(store.addMember('asha rao'), false);
  assert.equal(store.addMember('  '), false);
  assert.deepEqual(store.getState().members, ['Rick', 'Asha Rao']);
  store.removeMember('Rick');
  assert.equal(store.getState().tasks[0].assignee, 'Rick', 'their task keeps the name');
  store.resetWorkspace();
  assert.deepEqual(store.getState(), { teamName: 'My team', members: [], notes: [], tasks: [] });
});
