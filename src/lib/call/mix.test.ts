import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canShareTabAudio, dropBefore, joinFrom, planMix } from './mix.ts';

test('a captured tab is played back, a shared one is not', () => {
  assert.equal(planMix({ via: 'extension', tabTracks: 1, micTracks: 1 })?.playBack, true);
  assert.equal(planMix({ via: 'share', tabTracks: 1, micTracks: 1 })?.playBack, false);
});

test('no tab sound means there is no call to record', () => {
  assert.equal(planMix({ via: 'share', tabTracks: 0, micTracks: 1 }), null);
});

test('without a microphone the other side is recorded at full level', () => {
  assert.deepEqual(planMix({ via: 'share', tabTracks: 1, micTracks: 0 }), { playBack: false, tabGain: 1, micGain: 0, sides: 'others' });
  const both = planMix({ via: 'share', tabTracks: 1, micTracks: 1 });
  assert.equal(both?.sides, 'both');
  assert.ok(both && both.tabGain < 1 && both.micGain < 1);
});

test('only desktop Chromium can share a tab with sound', () => {
  assert.ok(canShareTabAudio({ getDisplayMedia: true, chromium: true, mobile: false }));
  assert.equal(canShareTabAudio({ getDisplayMedia: true, chromium: false, mobile: false }), false);
  assert.equal(canShareTabAudio({ getDisplayMedia: false, chromium: true, mobile: false }), false);
  assert.equal(canShareTabAudio({ getDisplayMedia: true, chromium: true, mobile: true }), false);
});

test('joinFrom returns exactly the samples from a position on, wherever it falls', () => {
  const blocks = [Float32Array.of(0, 1, 2), Float32Array.of(3, 4), Float32Array.of(5, 6, 7, 8)];
  const all = [0, 1, 2, 3, 4, 5, 6, 7, 8];
  for (let from = 0; from <= 9; from++) assert.deepEqual([...joinFrom(blocks, 9, from)], all.slice(from), `from ${from}`);
  assert.equal(joinFrom(blocks, 9, 50).length, 0);
  assert.equal(joinFrom([], 0, 0).length, 0);
});

test('audio that was handed over is dropped without moving what is left', () => {
  const blocks = [Float32Array.of(0, 1, 2), Float32Array.of(3, 4), Float32Array.of(5, 6, 7, 8)];
  assert.equal(dropBefore(blocks, 0, 2), 0); // still inside the first block
  assert.equal(blocks.length, 3);
  assert.equal(dropBefore(blocks, 0, 4), 3);
  assert.deepEqual([...joinFrom(blocks, 9, 4, 3)], [4, 5, 6, 7, 8]);
  assert.equal(dropBefore(blocks, 3, 9), 9);
  assert.equal(joinFrom(blocks, 9, 9, 9).length, 0);
});
