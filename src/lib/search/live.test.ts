import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createNote, deleteNote, getState, saveExtraction, updateNote, loadDemoWorkspace } from '../store.ts';
import { ensureIndex, parseDecisionDocId, searchIndex } from './live.ts';

const tick = () => new Promise((r) => setTimeout(r, 5));

test('parseDecisionDocId splits on the last colon', () => {
  assert.deepEqual(parseDecisionDocId('decision:a:b:42'), { noteId: 'a:b', start: 42 });
  assert.equal(parseDecisionDocId('note:x'), null);
  assert.equal(parseDecisionDocId('decision:x:nan'), null);
});

test('live index builds lazily and follows store changes incrementally', async () => {
  loadDemoWorkspace();
  assert.equal(searchIndex('pricing').note.length, 0, 'empty before the first build');
  ensureIndex();
  await tick();
  assert.ok(searchIndex('pricing deck').note.length >= 1, 'sample note found');
  assert.ok(searchIndex('billing').task.length >= 1, 'sample task found');

  const n = createNote('Zebra standup', 'We discussed the quokka rollout.');
  assert.equal(searchIndex('quokka').note[0]?.id, `note:${n.id}`);

  updateNote(n.id, { body: 'Nothing about animals now.' });
  assert.equal(searchIndex('quokka').note.length, 0, 'edited body re-indexed');

  saveExtraction(n.id, { bodyHash: 1, at: '', ms: 1, actionCount: 0, decisions: [{ text: 'We will use Mailgun', start: 3, end: 22, confidence: 0.9 }] });
  assert.equal(searchIndex('mailgun').decision[0]?.id, `decision:${n.id}:3`);

  deleteNote(n.id);
  assert.equal(searchIndex('zebra').note.length, 0, 'deleted note removed');
  assert.equal(searchIndex('mailgun').decision.length, 0, 'its decisions removed');
  assert.ok(getState().notes.length >= 1);
});
