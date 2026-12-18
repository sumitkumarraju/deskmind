import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findGaps, gapsAsText, resolveBackReferences, type GapInput } from './gaps.ts';

function action(id: string, title: string, over: Partial<GapInput> = {}): GapInput {
  return { id, kind: 'action', title, owner: 'Priya', due: '2026-12-20', confidence: 0.9, ...over };
}
function decision(id: string, text: string, over: Partial<GapInput> = {}): GapInput {
  return { id, kind: 'decision', title: text, text, owner: null, due: null, confidence: 0.9, ...over };
}
const kinds = (items: GapInput[]) => findGaps(items).map((g) => g.kind);

test('action without an owner gets an owner gap with a plain prompt', () => {
  const gaps = findGaps([action('a1', 'look at the pricing page', { owner: null })]);
  assert.deepEqual(gaps, [{ id: 'a1:owner', itemId: 'a1', kind: 'owner', prompt: "Who owns 'look at the pricing page'?" }]);
});

test('action without a due date gets a due gap', () => {
  const gaps = findGaps([action('a2', 'book the venue', { due: null })]);
  assert.deepEqual(gaps, [{ id: 'a2:due', itemId: 'a2', kind: 'due', prompt: "When is 'book the venue' due?" }]);
});

test('vague wording is flagged', () => {
  for (const t of ['Someone should send the deck', 'Look into the SSO bug', 'Maybe update the docs', 'Figure out the pricing', 'Fix it at some point']) {
    assert.deepEqual(kinds([action('v', t)]), ['vague'], t);
  }
  assert.equal(findGaps([action('v', 'Look into the SSO bug')])[0].prompt, "'Look into the SSO bug' is vague. What is the concrete next step?");
});

test('vague text outside the title is also checked', () => {
  assert.deepEqual(kinds([action('v', 'Send the deck', { text: 'Somebody can send the deck' })]), ['vague']);
});

test('low confidence is flagged', () => {
  assert.deepEqual(kinds([action('c', 'Send the deck', { confidence: 0.4 })]), ['confidence']);
  assert.equal(findGaps([action('c', 'Send the deck', { confidence: 0.4 })])[0].prompt, "Is 'Send the deck' a real task?");
  assert.deepEqual(kinds([action('c', 'Send the deck', { confidence: 0.6 })]), []);
});

test('decision without a clear choice or with a hedge gets a choice gap', () => {
  assert.deepEqual(kinds([decision('d1', 'The pricing page discussion')]), ['choice']);
  assert.deepEqual(kinds([decision('d2', 'We will probably go with Postmark')]), ['choice']);
  assert.deepEqual(kinds([decision('d3', 'We decided to go with Postmark')]), []);
  assert.equal(findGaps([decision('d1', 'The pricing page discussion')])[0].prompt, "What did you decide about 'The pricing page discussion'?");
});

test('decisions never get owner or due gaps; actions never get choice gaps', () => {
  assert.deepEqual(kinds([decision('d', 'We agreed to keep the free tier')]), []);
  assert.deepEqual(kinds([action('a', 'Write the pricing page discussion summary')]), []);
});

test('complete item has no gaps', () => {
  assert.deepEqual(findGaps([action('ok', 'Send the launch deck to Acorn')]), []);
});

test('several gaps on one item are ordered owner, due, vague, confidence', () => {
  assert.deepEqual(kinds([action('m', 'Someone should look at the logs', { owner: null, due: null, confidence: 0.3 })]), ['owner', 'due', 'vague', 'confidence']);
});

test('long titles are truncated to 48 characters with an ellipsis', () => {
  const t = 'Write the migration guide for the enterprise customers and partners';
  const p = findGaps([action('t', t, { owner: null })])[0].prompt;
  assert.equal(p, `Who owns '${t.slice(0, 47).trimEnd()}\u2026'?`);
});

test('resolveBackReferences fills owner and due on the latest action with gaps', () => {
  const items = [
    action('a1', 'Send the deck', { owner: null, due: null }),
    action('a2', 'Book the venue', { owner: null, due: null }),
  ];
  const snapshot = JSON.stringify(items);
  const out = resolveBackReferences(items, 'Marco will do that by Friday', { roster: ['Marco'], meetingDate: '2026-12-17' });
  assert.notEqual(out, items);
  assert.equal(out[1].owner, 'Marco');
  assert.equal(out[1].due, '2026-12-18');
  assert.equal(out[0].owner, null);
  assert.equal(JSON.stringify(items), snapshot, 'input not mutated');
  assert.deepEqual(findGaps(out).filter((g) => g.itemId === 'a2'), []);
});

test('resolveBackReferences uses the name pattern without a roster and only fills nulls', () => {
  const items = [action('a1', 'Send the deck', { owner: 'Priya', due: null })];
  const out = resolveBackReferences(items, "Tomas can handle it by Monday", { meetingDate: '2026-12-17' });
  assert.equal(out[0].owner, 'Priya');
  assert.equal(out[0].due, '2026-12-21');
});

test('sentence without a back-reference returns the same array', () => {
  const items = [action('a1', 'Send the deck', { owner: null })];
  assert.equal(resolveBackReferences(items, 'Marco will book the venue by Friday', { roster: ['Marco'], meetingDate: '2026-12-17' }), items);
});

test('back-reference that fills nothing returns the same array', () => {
  const items = [action('a1', 'Send the deck', { owner: null })];
  assert.equal(resolveBackReferences(items, 'That sounds good', { roster: ['Marco'], meetingDate: '2026-12-17' }), items);
});

test('gapsAsText lists prompts one per line', () => {
  const gaps = findGaps([action('a', 'book the venue', { owner: null, due: null })]);
  assert.equal(gapsAsText(gaps), "- Who owns 'book the venue'?\n- When is 'book the venue' due?");
  assert.equal(gapsAsText([]), '');
});
