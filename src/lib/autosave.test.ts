import { test, mock, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createDebouncer } from './autosave.ts';

beforeEach(() => mock.timers.enable({ apis: ['setTimeout'] }));
afterEach(() => mock.timers.reset());

test('two schedules within the delay write once after 400 ms', () => {
  const writes: string[] = [];
  const d = createDebouncer(400, (k) => writes.push(k));
  d.schedule('a');
  mock.timers.tick(300);
  d.schedule('a');
  mock.timers.tick(399);
  assert.deepEqual(writes, []);
  assert.equal(d.pending(), true);
  mock.timers.tick(1);
  assert.deepEqual(writes, ['a']);
  assert.equal(d.pending(), false);
});

test('different keys are written once each', () => {
  const writes: string[] = [];
  const d = createDebouncer(400, (k) => writes.push(k));
  d.schedule('a');
  d.schedule('b');
  mock.timers.tick(400);
  assert.deepEqual(writes.sort(), ['a', 'b']);
  mock.timers.tick(1000);
  assert.equal(writes.length, 2);
});

test('flush writes all pending keys immediately', () => {
  const writes: string[] = [];
  const d = createDebouncer(400, (k) => writes.push(k));
  d.schedule('a');
  d.schedule('b');
  d.flush();
  assert.deepEqual(writes.sort(), ['a', 'b']);
  assert.equal(d.pending(), false);
  mock.timers.tick(1000);
  assert.equal(writes.length, 2, 'flushed timers must not fire again');
});

test('cancel prevents the write for that key only', () => {
  const writes: string[] = [];
  const d = createDebouncer(400, (k) => writes.push(k));
  d.schedule('a');
  d.schedule('b');
  d.cancel('a');
  mock.timers.tick(400);
  assert.deepEqual(writes, ['b']);
});

test('injected timers are used when given', () => {
  const calls: number[] = [];
  let fire: (() => void) | null = null;
  const d = createDebouncer(250, () => calls.push(1), {
    setTimeout: (fn, ms) => {
      assert.equal(ms, 250);
      fire = fn;
      return 1;
    },
    clearTimeout: () => {},
  });
  d.schedule('x');
  assert.ok(fire);
  (fire as () => void)();
  assert.deepEqual(calls, [1]);
});
