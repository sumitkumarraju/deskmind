import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countDecisions, groupDecisions, resolveSpan, type DecisionNote } from './decisions.ts';

const d = (text: string, start = 0) => ({ text, start, end: start + text.length, confidence: 0.9 });

const notes: DecisionNote[] = [
  { id: 'a', title: 'Old', updatedAt: '2026-12-01T10:00:00.000Z', body: '', extraction: { bodyHash: 1, decisions: [d('Use Postmark for email')] } },
  { id: 'b', title: 'New', updatedAt: '2026-12-10T10:00:00.000Z', body: '', extraction: { bodyHash: 1, decisions: [d('Ship on Friday'), d('Café opens at nine', 20)] } },
  { id: 'c', title: 'None', updatedAt: '2026-12-11T10:00:00.000Z', body: '', extraction: null },
  { id: 'e', title: 'Empty', updatedAt: '2026-12-12T10:00:00.000Z', body: '', extraction: { bodyHash: 1, decisions: [] } },
];

test('groups by note, newest first, skipping notes without decisions', () => {
  const g = groupDecisions(notes);
  assert.deepEqual(g.map((x) => x.noteId), ['b', 'a']);
  assert.deepEqual(g[0].items, [{ text: 'Ship on Friday', start: 0, end: 14 }, { text: 'Café opens at nine', start: 20, end: 38 }]);
  assert.equal(g[0].title, 'New');
});

test('query keeps matching decisions only and drops empty groups', () => {
  const g = groupDecisions(notes, 'postmark');
  assert.deepEqual(g.map((x) => x.noteId), ['a']);
  assert.equal(g[0].items.length, 1);
  assert.deepEqual(groupDecisions(notes, 'cafe nine').map((x) => x.items[0].text), ['Café opens at nine']);
  assert.deepEqual(groupDecisions(notes, 'cafe tuesday'), []);
  assert.equal(groupDecisions(notes, '   ').length, 2);
});

test('resolveSpan uses the saved span when the body is unchanged', () => {
  assert.deepEqual(resolveSpan('xx Ship it', 5, 5, { text: 'Ship it', start: 3, end: 10 }), { start: 3, end: 10 });
});

test('resolveSpan falls back to text search when the body changed', () => {
  assert.deepEqual(resolveSpan('new intro. Ship it', 6, 5, { text: 'Ship it', start: 3, end: 10 }), { start: 11, end: 18 });
  assert.equal(resolveSpan('gone', 6, 5, { text: 'Ship it', start: 3, end: 10 }), null);
});

test('countDecisions sums across notes', () => {
  assert.equal(countDecisions(notes), 3);
});
