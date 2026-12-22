import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ask, noteSentences } from './ask.ts';
import { SAMPLE_NOTE } from './sample.ts';

const sents = noteSentences(SAMPLE_NOTE);

test('noteSentences keeps raw offsets into the body', () => {
  assert.ok(sents.length > 5);
  for (const s of sents) assert.equal(SAMPLE_NOTE.slice(s.start, s.end), s.text);
});

test('noteSentences passes engine sentences through, trimmed', () => {
  const out = noteSentences('ignored', [{ text: '  Hello there.', start: 10, end: 24, kind: 'info', speaker: null }, { text: '   ', start: 0, end: 3 }]);
  assert.deepEqual(out, [{ text: 'Hello there.', start: 12, end: 24, kind: 'info', speaker: null }]);
});

test('ask finds the CSV import sentence with highlights', () => {
  const hits = ask(sents, 'who fixes the csv import');
  assert.ok(hits.length >= 1 && hits.length <= 3);
  assert.ok(hits[0].text.includes('CSV import'), hits[0].text);
  for (const h of hits) {
    assert.equal(h.parts.map((p) => p.text).join(''), h.text);
    assert.ok(h.score > 0);
  }
  assert.ok(hits[0].parts.some((p) => p.mark));
});

test('ask returns [] for empty or unmatched questions', () => {
  assert.deepEqual(ask(sents, ''), []);
  assert.deepEqual(ask(sents, '   '), []);
  assert.deepEqual(ask(sents, 'zzzz qqqq'), []);
  assert.deepEqual(ask([], 'csv'), []);
});

test('ask caps very long questions without throwing', () => {
  assert.doesNotThrow(() => ask(sents, 'csv '.repeat(5000)));
});

test('ask does not answer with a sentence that only shares small words', () => {
  const s = noteSentences('Marco will book the venue for the offsite.\nPriya likes the pricing deck.');
  assert.deepEqual(ask(s, 'Who owns the budget?'), []);
  assert.deepEqual(ask(s, 'Who sends the pricing deck?').map((h) => h.text), ['Priya likes the pricing deck.']);
});
