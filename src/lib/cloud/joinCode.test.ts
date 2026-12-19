import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatJoinCode, isValidJoinCode, normalizeJoinCode } from './joinCode.ts';

test('normalizeJoinCode strips everything but letters and digits, uppercases', () => {
  assert.equal(normalizeJoinCode(' ab12-cd34 ef '), 'AB12CD34EF');
  assert.equal(normalizeJoinCode('a_b.c!'), 'ABC');
  assert.equal(normalizeJoinCode(''), '');
});

test('isValidJoinCode wants exactly 10 hex characters', () => {
  assert.equal(isValidJoinCode('ab12-cd34-ef'), true);
  assert.equal(isValidJoinCode('AB12'), false);
  assert.equal(isValidJoinCode('ZZZZZZZZZZ'), false);
  assert.equal(isValidJoinCode('AB12CD34EF0'), false);
});

test('formatJoinCode groups by four for display', () => {
  assert.equal(formatJoinCode('AB12CD34EF'), 'AB12-CD34-EF');
  assert.equal(formatJoinCode('ab12cd34ef'), 'AB12-CD34-EF');
});
