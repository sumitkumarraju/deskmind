import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Action, Decision } from '../engine/types.ts';
import { hash32 } from '../engine/hash.ts';
import { bodyHash, buildReviewItems, LOW_CONFIDENCE, normalizeTitle, selectedForAdd, taskKey, toExtraction } from './review.ts';

function action(title: string, extra: Partial<Action> = {}): Action {
  return {
    title, text: title, owner: null, ownerSource: null, due: null, duePhrase: null, dueConfidence: null,
    priority: 'medium', confidence: 0.9, start: 0, end: title.length, turnIndex: 0, ...extra,
  };
}

test('normalizeTitle ignores stop words, case and plural endings', () => {
  assert.equal(normalizeTitle('Send the revised pricing decks'), normalizeTitle('send revised pricing deck'));
  assert.equal(taskKey('n1', 'Send the deck'), 'n1\u0000' + normalizeTitle('send deck'));
});

test('buildReviewItems marks actions already on the board from the same note', () => {
  const items = buildReviewItems(
    [action('Send the pricing decks', { start: 0 }), action('Fix the import bug', { start: 40 })],
    'n1',
    [{ sourceNoteId: 'n1', title: 'send pricing deck' }, { sourceNoteId: 'n2', title: 'Fix import bug' }, { sourceNoteId: null, title: 'Fix import bug' }],
  );
  assert.equal(items[0].onBoard, true);
  assert.equal(items[0].include, false);
  assert.equal(items[1].onBoard, false, 'a task from another note does not count');
  assert.equal(items[1].include, true);
  assert.equal(items[1].key, `40:${normalizeTitle('Fix the import bug')}`);
});

test('confidence below 0.6 is flagged low', () => {
  assert.equal(LOW_CONFIDENCE, 0.6);
  const items = buildReviewItems([action('A thing to do', { confidence: 0.59 }), action('Another thing', { confidence: 0.6, start: 20 })], 'n1', []);
  assert.equal(items[0].lowConfidence, true);
  assert.equal(items[1].lowConfidence, false);
});

test('selectedForAdd drops on-board, excluded, empty and duplicate items', () => {
  const items = buildReviewItems(
    [
      action('Send the deck', { start: 0 }),
      action('Book the room', { start: 10 }),
      action('Write release notes', { start: 20 }),
      action('Review designs', { start: 30 }),
      action('Review the design', { start: 40 }),
    ],
    'n1',
    [{ sourceNoteId: 'n1', title: 'Send deck' }],
  );
  items[1] = { ...items[1], include: false };
  items[2] = { ...items[2], title: '   ' };
  const picked = selectedForAdd(items, 'n1', [{ sourceNoteId: 'n1', title: 'Send deck' }]);
  assert.deepEqual(picked.map((i) => i.title), ['Review designs']);
});

test('selectedForAdd re-checks against tasks added since the panel opened', () => {
  const items = buildReviewItems([action('Review designs')], 'n1', []);
  assert.equal(selectedForAdd(items, 'n1', [{ sourceNoteId: 'n1', title: 'review the design' }]).length, 0);
});

test('toExtraction keeps what persistence needs', () => {
  const d: Decision = { text: 'We go with Postmark', confidence: 0.8, start: 5, end: 24, turnIndex: 1 };
  const now = new Date('2026-12-18T10:00:00.000Z');
  const ex = toExtraction({ actions: [action('a'), action('b')], decisions: [d], stats: { ms: 12.6, words: 10, chars: 50, truncated: false } }, 'body', now);
  assert.deepEqual(ex, {
    bodyHash: hash32('body'), at: '2026-12-18T10:00:00.000Z', ms: 13, actionCount: 2,
    decisions: [{ text: 'We go with Postmark', start: 5, end: 24, confidence: 0.8 }],
  });
  assert.equal(bodyHash('body'), hash32('body'));
});
