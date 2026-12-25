import { test } from 'node:test';
import assert from 'node:assert/strict';
import { composeNoteBody } from '../speech/languages.ts';
import { DEMO_NOTE } from './demo.ts';
import { shiftSpans, transcriptParts, viewRange, viewText } from './transcriptView.ts';

const spanish = composeNoteBody({ original: 'Marta va a enviar la propuesta el lunes.', english: 'Marta will send the proposal on Monday.', language: 'es' });

test('a recording in another language splits into what was said and its English', () => {
  assert.equal(transcriptParts(spanish)?.language, 'Spanish');
  assert.equal(viewText(spanish, 'spoken'), 'Marta va a enviar la propuesta el lunes.');
  assert.equal(viewText(spanish, 'english'), 'Marta will send the proposal on Monday.');
  assert.equal(viewText(spanish, 'both'), spanish);
});

test('the demo note has the two parts the other way round', () => {
  assert.match(viewText(DEMO_NOTE, 'spoken'), /^Priya: अकॉर्न[^]*चाहिए।$/);
  assert.match(viewText(DEMO_NOTE, 'english'), /^Priya: Good energy[^]*sometime\.$/);
});

test('English notes, pasted notes and unfinished transcripts have no choice', () => {
  for (const body of ['We ship on Friday.', 'Transcript (Zoom)\nPriya: hello', 'English translation (on-device)\nWe ship on Friday.', '']) {
    assert.equal(transcriptParts(body), null, body);
    assert.equal(viewText(body, 'spoken'), body);
  }
});

test('editing one part leaves the other alone, even when it is emptied', () => {
  const r = viewRange(spanish, 'spoken')!;
  const emptied = spanish.slice(0, r.start) + spanish.slice(r.end);
  assert.equal(viewText(emptied, 'spoken'), '');
  assert.equal(viewText(emptied, 'english'), 'Marta will send the proposal on Monday.');
});

test('marks move with the shown part and disappear outside it', () => {
  const at = spanish.indexOf('Marta will');
  const mark = { start: at, end: at + 5 };
  assert.deepEqual(shiftSpans([mark], viewRange(spanish, 'english')!), [{ start: 0, end: 5 }]);
  assert.deepEqual(shiftSpans([mark], viewRange(spanish, 'spoken')!), []);
});
