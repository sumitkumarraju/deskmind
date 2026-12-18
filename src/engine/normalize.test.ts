import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fold, foldChar, stem, words, TITLE_STOP } from './normalize.ts';

test('stem strips common suffixes but keeps short words', () => {
  assert.equal(stem('sending'), 'send');
  assert.equal(stem('decks'), 'deck');
  assert.equal(stem('deck'), 'deck');
  assert.equal(stem('updated'), 'updat');
});

test('fold lowercases and removes diacritics', () => {
  assert.equal(fold('José Ñandú'), 'jose nandu');
});

test('words splits on non letters and numbers', () => {
  assert.deepEqual(words('Send the DECK, José!'), ['send', 'the', 'deck', 'jose']);
  assert.deepEqual(words('  '), []);
});

test('foldChar returns a single folded character', () => {
  assert.equal(foldChar('É'), 'e');
  assert.equal(foldChar('É').length, 1);
  assert.equal(foldChar('Q'), 'q');
});

test('TITLE_STOP holds the dedupe stop words', () => {
  assert.ok(TITLE_STOP.has('the'));
  assert.ok(TITLE_STOP.has('all'));
  assert.ok(!TITLE_STOP.has('deck'));
});
