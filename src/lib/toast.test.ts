import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dismissToast, getToasts, subscribeToasts, toast } from './toast.ts';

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
