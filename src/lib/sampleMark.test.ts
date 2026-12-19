import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sampleState } from './sample.ts';
import { parseSampleRecord, sampleRecord, untouchedSampleNoteIds, untouchedSampleTaskIds } from './sampleMark.ts';

let n = 0;
const state = sampleState('2026-12-19', () => `id-${++n}`, '2026-12-19T10:00:00.000Z');

test('MD-05: untouched sample tasks and notes are recognized; edited ones are the user\'s', () => {
  const rec = parseSampleRecord(JSON.stringify(sampleRecord(state)));
  assert.equal(untouchedSampleTaskIds(state.tasks, rec).size, state.tasks.length);
  const edited = state.tasks.map((t, i) => (i === 0 ? { ...t, status: 'done' as const } : t));
  const ids = untouchedSampleTaskIds(edited, rec);
  assert.equal(ids.size, state.tasks.length - 1);
  assert.ok(!ids.has(state.tasks[0].id));
  const mine = { ...state.tasks[1], id: 'mine' };
  assert.ok(!untouchedSampleTaskIds([mine], rec).has('mine'));
  const notes = state.notes.map((x, i) => (i === 0 ? { ...x, updatedAt: '2026-12-20T00:00:00.000Z' } : x));
  assert.deepEqual([...untouchedSampleNoteIds(notes, rec)], [state.notes[1].id]);
});

test('MD-05: no record (stores from before it) or a broken one marks nothing as sample', () => {
  for (const raw of [null, '', '{bad', '[]', '{"tasks":[1]}']) {
    const rec = parseSampleRecord(raw);
    assert.equal(untouchedSampleTaskIds(state.tasks, rec).size, 0);
    assert.equal(untouchedSampleNoteIds(state.notes, rec).size, 0);
  }
});
