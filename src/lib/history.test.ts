import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildHistory, byMonth, historyKind, inFilter, kindSummary, searchHistory, transcriptFileName, transcriptText } from './history.ts';
import { loadState, writeAll, type KV, type Note } from './persist.ts';

const note = (id: string, over: Partial<Note> = {}): Note => ({
  id,
  title: id,
  body: 'Priya: I will send the deck.',
  createdAt: '2026-12-20T10:00:00.000Z',
  updatedAt: '2026-12-20T10:00:00.000Z',
  extraction: null,
  tags: [],
  ...over,
});
const NOW = Date.parse('2026-12-23T00:00:00Z');

test('history is newest first, without future meetings or blank notes', () => {
  const items = buildHistory(
    [
      note('old', { createdAt: '2026-11-02T10:00:00.000Z' }),
      note('new'),
      note('later', { createdAt: '2027-01-02T10:00:00.000Z', tags: ['calendar'] }),
      note('blank', { body: ' ' }),
    ],
    [{ sourceNoteId: 'new' }, { sourceNoteId: 'new' }, { sourceNoteId: null }],
    NOW,
  );
  assert.deepEqual(items.map((i) => [i.note.id, i.tasks]), [['new', 2], ['old', 0]]);
  assert.deepEqual(byMonth(items).map((m) => m.label), ['December 2026', 'November 2026']);
});

test('the overview counts each kind, most used first', () => {
  const items = buildHistory([note('a', { source: 'extension' }), note('b', { source: 'recording' }), note('c', { source: 'recording' })], [], NOW);
  assert.equal(kindSummary(items), '2 recordings, 1 extension call');
});

test('the source decides the kind; older notes fall back to the recorder title', () => {
  assert.equal(historyKind(note('a', { source: 'extension', title: 'Call 22 Dec, 18:23' })), 'extension');
  assert.equal(historyKind(note('a', { title: 'Call 22 Dec, 18:23' })), 'call');
  assert.equal(historyKind(note('a', { title: 'Recording 22 Dec, 18:23' })), 'recording');
  assert.equal(historyKind(note('a', { title: 'Call the venue' })), 'note');
  assert.ok(inFilter('call', 'recorded') && !inFilter('extension', 'recorded') && inFilter('import', 'other'));
});

test('search reads the title and the transcript', () => {
  const items = buildHistory([note('Launch'), note('Budget', { body: 'Venue costs' })], [], NOW);
  assert.deepEqual(searchHistory(items, 'launch DECK').map((i) => i.note.id), ['Launch']);
  assert.equal(searchHistory(items, ' ').length, 2);
});

test('the transcript file keeps every word and has a safe name', () => {
  const n = note('Q1/Q2: plan?', { body: 'आज की बैठक\nPriya: Yes' });
  assert.match(transcriptText(n), /आज की बैठक\nPriya: Yes/);
  assert.equal(transcriptFileName(n), 'Q1 Q2 plan transcript 20 Dec 2026.txt');
});

test('the source survives a save and an unknown one is dropped', () => {
  const m = new Map<string, string>();
  const kv: KV = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k), key: (i) => [...m.keys()][i] ?? null, get length() { return m.size; } };
  writeAll(kv, { teamName: 'T', members: [], tasks: [], notes: [note('a', { source: 'extension' }), note('b', { source: 'nope' as never, plan: 'call' }), note('c')] });
  const back = loadState(kv).state!.notes;
  assert.deepEqual(back.map((n) => n.source), ['extension', undefined, undefined]);
  assert.ok(!('source' in back[2]));
  assert.deepEqual(back.map((n) => n.plan), [undefined, 'call', undefined]);
});
