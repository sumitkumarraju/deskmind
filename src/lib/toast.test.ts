import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dismissToast, getToasts, subscribeToasts, toast, toastLift } from './toast.ts';

function clear(): void {
  for (const t of [...getToasts()]) dismissToast(t.id);
}

test('toast adds an item with a 4000 ms default duration', () => {
  clear();
  const id = toast({ text: 'a' });
  assert.equal(typeof id, 'number');
  assert.equal(getToasts()[0].text, 'a');
  assert.equal(getToasts()[0].id, id);
  assert.equal(getToasts()[0].duration, 4000);
  assert.equal(getToasts()[0].tone, 'default');
});

test('toast with an action defaults to 6000 ms', () => {
  clear();
  toast({ text: 'undo me', action: { label: 'Undo', onClick: () => {} } });
  assert.equal(getToasts()[0].duration, 6000);
});

test('explicit duration wins', () => {
  clear();
  toast({ text: 'x', duration: 1000, action: { label: 'Undo', onClick: () => {} } });
  assert.equal(getToasts()[0].duration, 1000);
});

test('keeps at most 3, newest first, oldest dropped', () => {
  clear();
  toast({ text: '1' });
  toast({ text: '2' });
  toast({ text: '3' });
  toast({ text: '4' });
  assert.deepEqual(
    getToasts().map((t) => t.text),
    ['4', '3', '2'],
  );
});

test('dismissToast removes it and notifies subscribers once', () => {
  clear();
  const id = toast({ text: 'bye' });
  let calls = 0;
  const off = subscribeToasts(() => {
    calls++;
  });
  dismissToast(id);
  off();
  assert.equal(calls, 1);
  assert.equal(
    getToasts().some((t) => t.id === id),
    false,
  );
});

test('dismissing an unknown id does not notify', () => {
  clear();
  let calls = 0;
  const off = subscribeToasts(() => {
    calls++;
  });
  dismissToast(987654);
  off();
  assert.equal(calls, 0);
});

test('getToasts keeps the same array identity until a change', () => {
  clear();
  toast({ text: 'same' });
  const a = getToasts();
  const b = getToasts();
  assert.equal(a, b);
  toast({ text: 'next' });
  assert.notEqual(getToasts(), a);
});

test('error tone is kept', () => {
  clear();
  toast({ text: 'oops', tone: 'error' });
  assert.equal(getToasts()[0].tone, 'error');
});

test('toastLift is 0 with no obstacle in the lane', () => {
  const lane = { left: 1056, right: 1416 };
  assert.equal(toastLift([], lane, 900), 0);
  // left column bar, toasts on the right
  assert.equal(toastLift([{ top: 820, bottom: 900, left: 0, right: 500 }], lane, 900), 0);
  // hidden (zero size) and off-screen obstacles are ignored
  assert.equal(toastLift([{ top: 0, bottom: 0, left: 0, right: 0 }], lane, 900), 0);
  assert.equal(toastLift([{ top: 950, bottom: 1000, left: 900, right: 1440 }], lane, 900), 0);
});

test('toastLift clears the highest overlapping obstacle plus the gap', () => {
  const lane = { left: 16, right: 359 };
  const bar = { top: 736, bottom: 812, left: 0, right: 375 };
  assert.equal(toastLift([bar], lane, 812), 84);
  const tabs = { top: 756, bottom: 812, left: 0, right: 375 };
  assert.equal(toastLift([tabs, bar], lane, 812, 12), 88);
});
