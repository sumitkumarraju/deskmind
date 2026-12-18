import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accuracy, confusion, ece, formatTable, macroF1, prf, tokenF1, tokenize } from './lib/metrics.ts';

test('confusion matrix and per-class P/R/F1', () => {
  const conf = confusion(['a', 'a', 'b'], ['a', 'b', 'b'], ['a', 'b']);
  assert.deepEqual(conf, [[1, 1], [0, 1]]);
  const a = prf(conf, 0);
  assert.equal(a.p, 1);
  assert.equal(a.r, 0.5);
  assert.ok(Math.abs(a.f1 - 0.6667) < 1e-4);
  assert.equal(a.support, 2);
  const b = prf(conf, 1);
  assert.equal(b.p, 0.5);
  assert.equal(b.r, 1);
  assert.ok(Math.abs(accuracy(conf) - 2 / 3) < 1e-12);
});

test('macroF1 averages per-class F1 and skips empty classes', () => {
  const conf = confusion(['a', 'a', 'b'], ['a', 'b', 'b'], ['a', 'b', 'c']);
  assert.ok(Math.abs(macroF1(conf) - (2 / 3 + 2 / 3) / 2) < 1e-12);
  const withFp = confusion(['a', 'a'], ['a', 'c'], ['a', 'b', 'c']);
  // class c has a prediction but no gold, so it counts with F1 0; b has neither and is skipped
  assert.ok(Math.abs(macroF1(withFp) - (2 / 3 + 0) / 2) < 1e-12);
});

test('ece is 0 when calibrated and 0.5 for overconfident coin flips', () => {
  assert.ok(ece([0.75, 0.75, 0.75, 0.75], [true, true, true, false]) < 1e-12);
  assert.ok(Math.abs(ece([1, 1, 1, 1], [true, false, true, false]) - 0.5) < 1e-12);
  assert.equal(ece([], []), 0);
});

test('tokenF1 lowercases, strips punctuation and stopwords', () => {
  assert.deepEqual(tokenize('Send the pricing-deck, please!'), ['send', 'pricing', 'deck']);
  const f = tokenF1('Send the pricing deck', 'send pricing deck to Acme');
  const p = 1;
  const r = 3 / 4;
  assert.ok(Math.abs(f - (2 * p * r) / (p + r)) < 1e-12);
  assert.equal(tokenF1('book the venue', 'Book the venue.'), 1);
  assert.equal(tokenF1('alpha', 'beta'), 0);
  // multiset: repeated tokens only match as often as they occur
  assert.ok(Math.abs(tokenF1('deck deck', 'deck') - (2 * 0.5 * 1) / 1.5) < 1e-12);
});

test('formatTable aligns columns', () => {
  const t = formatTable([['class', 'F1'], ['action', 0.95], ['info', 1]]);
  const lines = t.split('\n');
  assert.equal(lines.length, 4);
  assert.ok(lines[2].startsWith('action | 0.9500'));
});
