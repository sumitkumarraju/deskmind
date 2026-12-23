import { test } from 'node:test';
import assert from 'node:assert/strict';
import { placePopover } from './place.ts';

test('opens under the button when there is room', () => {
  assert.deepEqual(placePopover({ left: 100, top: 100, bottom: 136 }, 272, 340, 1440, 900), { left: 100, top: 140 });
});

test('stays inside the window at every edge', () => {
  for (const [vw, vh] of [[1440, 900], [390, 844], [1024, 420]]) {
    for (let left = -50; left <= vw; left += 37) {
      for (let top = -50; top <= vh; top += 37) {
        const p = placePopover({ left, top, bottom: top + 36 }, 272, 340, vw, vh);
        assert.ok(p.left >= 8 && p.left + 272 <= vw - 8, `x ${left},${top}`);
        assert.ok(p.top >= 8 && p.top + 340 <= vh - 8, `y ${left},${top}`);
      }
    }
  }
});
