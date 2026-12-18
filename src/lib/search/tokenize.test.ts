import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseQuery, tokenize } from './tokenize.ts';

test('tokenize stems folded runs and keeps original offsets', () => {
  const t = tokenize('José sent decks');
  assert.deepEqual(t.map((x) => x.term), ['jose', 'sent', 'deck']);
  assert.deepEqual(t.map((x) => [x.start, x.end]), [[0, 4], [5, 9], [10, 15]]);
});

test('offsets map back to accented characters', () => {
  const s = 'Café ünïcode';
  const t = tokenize(s);
  assert.equal(s.slice(t[0].start, t[0].end), 'Café');
  assert.equal(s.slice(t[1].start, t[1].end), 'ünïcode');
  assert.equal(t[1].term, 'unicode');
  // Decomposed input (e + combining acute) still maps to the original span.
  const d = 'Cafe\u0301 ok';
  const td = tokenize(d);
  assert.equal(d.slice(td[0].start, td[0].end), 'Cafe\u0301');
  assert.equal(td[0].term, 'cafe');
});

test('single letters are dropped, single digits kept', () => {
  assert.deepEqual(tokenize('a 5 I go').map((x) => x.term), ['5', 'go']);
  assert.deepEqual(tokenize('😀 hi 😀 there').map((x) => x.term), ['hi', 'there']);
});

test('parseQuery treats the last unfinished token as a prefix', () => {
  assert.deepEqual(parseQuery('pricing de'), { terms: ['pric'], prefix: 'de' });
  assert.deepEqual(parseQuery('pricing '), { terms: ['pric'], prefix: null });
  assert.deepEqual(parseQuery('d'), { terms: [], prefix: null });
  assert.deepEqual(parseQuery('deck 5'), { terms: ['deck', '5'], prefix: null });
  assert.deepEqual(parseQuery(''), { terms: [], prefix: null });
  assert.deepEqual(parseQuery('Jos'), { terms: [], prefix: 'jos' });
});
