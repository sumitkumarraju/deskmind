import { test } from 'node:test';
import assert from 'node:assert/strict';
import { charsAt, hasRevealed, markRevealed, schedule, TYPE_CAP_MS, TYPE_ITEM_CAP, TYPE_RATE_MS, TYPE_STAGGER_MS } from './typing.ts';

test('constants match D-15', () => {
  assert.equal(TYPE_RATE_MS, 12);
  assert.equal(TYPE_CAP_MS, 400);
  assert.equal(TYPE_STAGGER_MS, 60);
  assert.equal(TYPE_ITEM_CAP, 12);
});

test('short item types at 12 ms per char', () => {
  assert.deepEqual(schedule([10]), [{ start: 0, perChar: 12, duration: 120, typed: true }]);
});

test('long item is capped at 400 ms', () => {
  const [s] = schedule([50]);
  assert.equal(s.perChar, 8);
  assert.equal(s.duration, 400);
});

test('items 13+ fade instead of typing, stagger continues', () => {
  const slots = schedule(Array.from({ length: 14 }, () => 20));
  assert.equal(slots[11].typed, true);
  assert.equal(slots[12].typed, false);
  assert.equal(slots[13].typed, false);
  assert.equal(slots[12].duration, 150);
  assert.equal(slots[13].duration, 150);
  assert.equal(slots[13].start, 780);
});

test('items overlap: start is n * 60 regardless of length', () => {
  const slots = schedule([100, 5, 30]);
  assert.deepEqual(
    slots.map((s) => s.start),
    [0, 60, 120],
  );
});

test('zero-length text has duration 0', () => {
  assert.equal(schedule([0])[0].duration, 0);
});

test('charsAt clamps and progresses', () => {
  const slot = { start: 60, perChar: 12, duration: 120, typed: true };
  assert.equal(charsAt(slot, 10, 0), 0);
  assert.equal(charsAt(slot, 10, 120), 5);
  assert.equal(charsAt(slot, 10, 1000), 10);
});

test('charsAt for a faded item is all-or-nothing', () => {
  const slot = { start: 720, perChar: 12, duration: 150, typed: false };
  assert.equal(charsAt(slot, 10, 700), 0);
  assert.equal(charsAt(slot, 10, 720), 10);
});

test('revealed set is keyed', () => {
  markRevealed('n1:abc');
  assert.equal(hasRevealed('n1:abc'), true);
  assert.equal(hasRevealed('n2:abc'), false);
});
