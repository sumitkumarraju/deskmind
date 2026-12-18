import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extract, resolveDue } from './extract.ts';

const THURSDAY = new Date(2026, 11, 17);

test('pulls owner, due date and title from a meeting line', () => {
  const { actions } = extract('Priya will send the revised pricing deck to Acorn by Friday.', THURSDAY);
  assert.equal(actions.length, 1);
  assert.deepEqual(
    { title: actions[0].title, owner: actions[0].owner, due: actions[0].due, priority: actions[0].priority },
    { title: 'Send the revised pricing deck to Acorn', owner: 'Priya', due: '2026-12-18', priority: 'medium' },
  );
});

test('separates decisions from actions and skips chatter', () => {
  const { actions, decisions } = extract(
    'Good sync today. We agreed to drop the Android beta. @tomas fix the login crash asap.',
    THURSDAY,
  );
  assert.equal(decisions.length, 1);
  assert.equal(actions.length, 1);
  assert.equal(actions[0].owner, 'tomas');
  assert.equal(actions[0].priority, 'high');
  assert.equal(actions[0].title, 'Fix the login crash asap');
});

test('ignores short heading lines that only contain a verb-like noun', () => {
  const { actions } = extract(
    'Thursday design review.\nGood energy after the Acorn pilot call.\nWe need to update the roadmap slides.\nSchedule the security review with IT.',
    THURSDAY,
  );
  assert.deepEqual(actions.map((a) => a.title), ['Update the roadmap slides', 'Schedule the security review with IT']);
});

test('resolves relative and absolute due phrases', () => {
  assert.equal(resolveDue('tomorrow', THURSDAY), '2026-12-18');
  assert.equal(resolveDue('monday', THURSDAY), '2026-12-21');
  assert.equal(resolveDue('next monday', THURSDAY), '2026-12-28');
  assert.equal(resolveDue('5th jan', THURSDAY), '2027-01-05');
  assert.equal(resolveDue('Dec 3', THURSDAY), '2027-12-03');
});

test('reports character spans so the editor can highlight them', () => {
  const text = 'Intro.\nMarco: book the venue for the offsite.';
  const [item] = extract(text, THURSDAY).actions;
  assert.equal(text.slice(item.start, item.end), 'Marco: book the venue for the offsite.');
  assert.equal(item.title, 'Book the venue for the offsite');
});
