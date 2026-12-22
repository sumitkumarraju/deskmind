import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KEPT_KEY, hiddenNotes, rememberKept } from './keptNotes.ts';

function kv() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
}

test('kept notes are hidden from a guest and from another account, not from their own', () => {
  const s = kv();
  assert.deepEqual([...hiddenNotes(s, null)], []);
  rememberKept(s, 'ana', ['1', '2']);
  assert.deepEqual([...hiddenNotes(s, null)], ['1', '2']);
  assert.deepEqual([...hiddenNotes(s, 'ben')], ['1', '2']);
  assert.deepEqual([...hiddenNotes(s, 'ana')], []);
});

test('the next account to leave does not take over the first one\'s notes', () => {
  const s = kv();
  rememberKept(s, 'ana', ['1', '2']);
  rememberKept(s, 'ben', ['1', '2', '3']);
  assert.deepEqual([...hiddenNotes(s, 'ana')], ['3']);
  assert.deepEqual([...hiddenNotes(s, 'ben')], ['1', '2']);
});

test('a damaged record hides nothing and can be written again', () => {
  const s = kv();
  for (const bad of ['{', '[]', 'null', '{"a":[1]}']) {
    s.setItem(KEPT_KEY, bad);
    assert.equal(hiddenNotes(s, null).size, 0);
  }
  rememberKept(s, 'ana', ['1']);
  assert.equal(hiddenNotes(s, null).size, 1);
});
