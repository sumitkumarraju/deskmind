import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_TAGS, cleanTags, folderCounts, normalizeTag, tagColor } from './tags.ts';

test('normalizeTag trims, collapses spaces and lowercases', () => {
  assert.equal(normalizeTag('  Launch Plan '), 'launch plan');
  assert.equal(normalizeTag('Q1   Hiring'), 'q1 hiring');
  assert.equal(normalizeTag(''), null);
  assert.equal(normalizeTag('   '), null);
  assert.equal(normalizeTag('x'.repeat(25)), null);
  assert.equal(normalizeTag(` ${'x'.repeat(24)} `), 'x'.repeat(24));
  assert.equal(normalizeTag(42), null);
});

test('cleanTags dedupes and caps at 5', () => {
  assert.deepEqual(cleanTags(['A', 'a', ' a ', 'b', 3, 'c', 'd', 'e', 'f']), ['a', 'b', 'c', 'd', 'e']);
  assert.equal(MAX_TAGS, 5);
  assert.deepEqual(cleanTags('nope'), []);
});

test('tagColor is a stable slot 1..5', () => {
  for (const t of ['launch', 'product', 'hiring', 'q1', 'design', 'ops', 'x']) {
    const c = tagColor(t);
    assert.ok(Number.isInteger(c) && c >= 1 && c <= 5);
    assert.equal(tagColor(t), c);
  }
});

test('folderCounts sorts by count desc then name', () => {
  const r = folderCounts([{ tags: ['launch', 'product'] }, { tags: ['launch'] }, { tags: ['alpha', 'product'] }, { tags: [] }]);
  assert.deepEqual(r, [
    { tag: 'launch', count: 2 },
    { tag: 'product', count: 2 },
    { tag: 'alpha', count: 1 },
  ]);
  assert.deepEqual(folderCounts([]), []);
});
