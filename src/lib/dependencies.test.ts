import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blockerPhrase, criticalPath, detectDependencies, matchTarget, stripBlockerClause, wouldCycle, type DepTask } from './dependencies.ts';

const DEMO = 'Once the CSV import crash is fixed, Amara will record the product demo.';

test('blockerPhrase reads the "once ... is fixed" clause', () => {
  assert.deepEqual(blockerPhrase(DEMO), { cue: 'once', phrase: 'the CSV import crash', reverse: false });
});

test('detectDependencies links the demo to the CSV crash task', () => {
  const links = detectDependencies([{ key: 'demo', title: 'Record the product demo', text: DEMO }], [{ id: 'csv', title: 'Fix the CSV import crash' }]);
  assert.deepEqual(links, [{ blocked: 'demo', blocker: 'csv', cue: 'once' }]);
});

test('every forward cue is recognized', () => {
  const cases: [string, string, string][] = [
    ['Tomas will deploy after the billing migration.', 'after', 'the billing migration'],
    ['Priya will publish the page once the pricing copy ships.', 'once', 'the pricing copy'],
    ['The rollout is blocked by the security review.', 'blocked by', 'the security review'],
    ['The launch depends on the legal sign off.', 'depends on', 'the legal sign off'],
    ['We are waiting on the vendor contract, then we can start.', 'waiting on', 'the vendor contract'],
    ['Marco is waiting for the venue quote.', 'waiting for', 'the venue quote'],
    ['As soon as the API docs are ready we ship the portal.', 'as soon as', 'the API docs'],
  ];
  for (const [text, cue, phrase] of cases) {
    const got = blockerPhrase(text);
    assert.ok(got, text);
    assert.equal(got.cue, cue, text);
    assert.equal(got.phrase, phrase, text);
    assert.equal(got.reverse, false, text);
  }
});

test('"before we can X" reverses the direction', () => {
  const text = 'Priya will finish the API docs before we can launch the partner portal.';
  assert.deepEqual(blockerPhrase(text), { cue: 'before we can', phrase: 'launch the partner portal', reverse: true });
  const links = detectDependencies([{ key: 'docs', title: 'Finish the API docs', text }], [{ id: 'portal', title: 'Launch the partner portal' }]);
  assert.deepEqual(links, [{ blocked: 'portal', blocker: 'docs', cue: 'before we can' }]);
});

test('no cue -> no phrase', () => {
  assert.equal(blockerPhrase('Marco will book the venue by Friday.'), null);
});

test('negative: "after the call" does not link to an unrelated task', () => {
  const links = detectDependencies([{ key: 'a', title: 'Send the notes', text: 'Priya will send the notes after the call.' }], [{ id: 'v', title: 'Book the venue' }]);
  assert.deepEqual(links, []);
});

test('negative: a tie between two targets links nothing', () => {
  const targets = [
    { id: 't1', title: 'Book the venue for the offsite' },
    { id: 't2', title: 'Book the venue for the dinner' },
  ];
  assert.equal(matchTarget('the venue booking', targets, 'x'), null);
});

test('negative: never links an item to itself', () => {
  const items = [{ key: 'csv', title: 'Fix the CSV import crash', text: 'Tomas is blocked by the CSV import crash.' }];
  assert.deepEqual(detectDependencies(items, [{ id: 'csv', title: 'Fix the CSV import crash' }]), []);
});

test('negative: one weak shared word is not enough', () => {
  assert.equal(matchTarget('the new logo design', [{ id: 'd', title: 'Review the onboarding design copy' }], 'x'), null);
});

test('matchTarget accepts a single long distinctive word', () => {
  assert.equal(matchTarget('the migration', [{ id: 'm', title: 'Migration' }], 'x'), 'm');
});

test('detectDependencies matches other items in the same note and dedupes', () => {
  const items = [
    { key: 'csv', title: 'Fix the CSV import crash', text: 'Tomas will fix the CSV import crash.' },
    { key: 'demo', title: 'Record the product demo', text: DEMO },
    { key: 'demo', title: 'Record the product demo', text: DEMO },
  ];
  assert.deepEqual(detectDependencies(items, []), [{ blocked: 'demo', blocker: 'csv', cue: 'once' }]);
});

const T = (id: string, blockedBy: string[] = [], status: DepTask['status'] = 'todo'): DepTask => ({ id, status, blockedBy });

test('wouldCycle detects direct, transitive and self loops', () => {
  const tasks = [T('A', ['B']), T('B', ['C']), T('C'), T('D')];
  assert.equal(wouldCycle(tasks, 'C', 'A'), true); // A already waits on C through B
  assert.equal(wouldCycle(tasks, 'B', 'A'), true);
  assert.equal(wouldCycle(tasks, 'A', 'A'), true);
  assert.equal(wouldCycle(tasks, 'D', 'A'), false);
  assert.equal(wouldCycle(tasks, 'A', 'D'), false);
});

test('wouldCycle terminates on corrupt cyclic data', () => {
  assert.equal(wouldCycle([T('A', ['B']), T('B', ['A']), T('C')], 'C', 'A'), false);
});

test('criticalPath returns the longest open chain, root blocker first', () => {
  assert.deepEqual(criticalPath([T('A', ['B']), T('B', ['C']), T('C'), T('D', ['C'])]), ['C', 'B', 'A']);
});

test('criticalPath skips done tasks and unknown ids', () => {
  assert.deepEqual(criticalPath([T('A', ['B']), T('B', ['C']), T('C', [], 'done'), T('E', ['zzz'])]), ['B', 'A']);
});

test('criticalPath is empty without edges', () => {
  assert.deepEqual(criticalPath([T('A'), T('B')]), []);
  assert.deepEqual(criticalPath([]), []);
});

test('criticalPath terminates on a corrupt cycle', () => {
  const path = criticalPath([T('A', ['B']), T('B', ['C']), T('C', ['A'])]);
  assert.ok(path.length >= 2 && path.length <= 3);
  assert.equal(new Set(path).size, path.length);
});

test('stripBlockerClause drops a trailing or leading blocker clause', () => {
  assert.equal(stripBlockerClause('Record the product demo once the CSV import crash is fixed'), 'Record the product demo');
  assert.equal(stripBlockerClause('Ship the release, blocked by the security review'), 'Ship the release');
  assert.equal(stripBlockerClause('once the crash is fixed, record the demo'), 'Record the demo');
  assert.equal(stripBlockerClause('Update docs after the API ships.'), 'Update docs');
});

test('stripBlockerClause keeps titles without a forward clause', () => {
  assert.equal(stripBlockerClause('Fix the CSV import crash'), 'Fix the CSV import crash');
  assert.equal(stripBlockerClause('Finish QA before we can launch'), 'Finish QA before we can launch');
  assert.equal(stripBlockerClause('once the crash is fixed'), 'once the crash is fixed');
});
