import { test } from 'node:test';
import assert from 'node:assert/strict';
import { markTourSeen, placePopover, TOUR_KEY, TOUR_STEPS, tourSeen } from './tour.ts';
import { accountKeys } from './accountData.ts';

class Mem {
  m = new Map<string, string>();
  get length() {
    return this.m.size;
  }
  key(i: number) {
    return [...this.m.keys()][i] ?? null;
  }
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.m.set(k, v);
  }
}

test('three steps: record or import, review, board', () => {
  assert.deepEqual(TOUR_STEPS.map((s) => s.anchor), ['capture', 'review', 'board']);
});

test('seen flag: once, survives account data clearing, blocked storage never throws', () => {
  const kv = new Mem();
  assert.equal(tourSeen(kv), false);
  markTourSeen(kv);
  assert.equal(tourSeen(kv), true);
  assert.ok(!accountKeys(kv).includes(TOUR_KEY), 'a device preference, not workspace data');
  const blocked = {
    getItem: () => {
      throw new Error('blocked');
    },
    setItem: () => {
      throw new Error('blocked');
    },
  };
  assert.equal(tourSeen(blocked), false);
  assert.doesNotThrow(() => markTourSeen(blocked));
  assert.equal(tourSeen(null), false);
});

test('placePopover: below, above, inside a tall panel, centered without an anchor, clamped', () => {
  const pop = { width: 320, height: 180 };
  assert.deepEqual(placePopover({ top: 40, left: 100, width: 100, height: 32 }, pop, 1440, 900), { top: 84, left: 16, side: 'below' });
  assert.equal(placePopover({ top: 820, left: 600, width: 80, height: 40 }, pop, 1440, 900).side, 'above');
  const tall = placePopover({ top: 0, left: 1000, width: 440, height: 900 }, pop, 1440, 900);
  assert.equal(tall.top, 16);
  assert.equal(tall.left, 1060);
  assert.equal(placePopover(null, pop, 375, 812).side, 'center');
  const narrow = placePopover({ top: 40, left: 300, width: 60, height: 40 }, { width: 400, height: 180 }, 375, 812);
  assert.equal(narrow.left, 16);
});
