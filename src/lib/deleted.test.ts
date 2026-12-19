import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_DELETED, parseDeletedIds } from './deleted.ts';

test('parseDeletedIds: a store without the key (any build before it) reads as nothing deleted', () => {
  assert.deepEqual(parseDeletedIds(null), []);
  assert.deepEqual(parseDeletedIds(''), []);
});

test('parseDeletedIds: malformed values read as [] and bad entries are dropped', () => {
  assert.deepEqual(parseDeletedIds('{not json'), []);
  assert.deepEqual(parseDeletedIds('{"a":1}'), []);
  assert.deepEqual(parseDeletedIds(JSON.stringify(['a', 'a', 7, '', '__proto__', 'x'.repeat(101), 'b'])), ['a', 'b']);
});

test('parseDeletedIds keeps the newest ids under the cap', () => {
  const ids = Array.from({ length: MAX_DELETED + 5 }, (_, i) => `t${i}`);
  const out = parseDeletedIds(JSON.stringify(ids));
  assert.equal(out.length, MAX_DELETED);
  assert.equal(out[0], 't5');
});
