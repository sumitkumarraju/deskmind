import { test } from 'node:test';
import assert from 'node:assert/strict';
import { engineText, fold, foldChar, stem, words, TITLE_STOP } from './normalize.ts';

test('stem strips common suffixes but keeps short words', () => {
  assert.equal(stem('sending'), 'send');
  assert.equal(stem('decks'), 'deck');
  assert.equal(stem('deck'), 'deck');
  assert.equal(stem('updated'), 'updat');
});

test('fold lowercases and removes diacritics', () => {
  assert.equal(fold('José Ñandú'), 'jose nandu');
});

test('words splits on non letters and numbers', () => {
  assert.deepEqual(words('Send the DECK, José!'), ['send', 'the', 'deck', 'jose']);
  assert.deepEqual(words('  '), []);
});

test('foldChar returns a single folded character', () => {
  assert.equal(foldChar('É'), 'e');
  assert.equal(foldChar('É').length, 1);
  assert.equal(foldChar('Q'), 'q');
});

test('TITLE_STOP holds the dedupe stop words', () => {
  assert.ok(TITLE_STOP.has('the'));
  assert.ok(TITLE_STOP.has('all'));
  assert.ok(!TITLE_STOP.has('deck'));
});

test('engineText reads the English of a recording note and skips its transcript', () => {
  const note = 'English translation (on-device)\nPlease install WhatsApp.\n\nTranscript (Hinglish)\nWhatsApp install karo.';
  assert.equal(engineText(note), 'English translation (on-device)\nPlease install WhatsApp.');
  assert.equal(engineText('Transcript (Hinglish)\nReport bhej do.'), '');
  // Pasted notes, and recordings from before the English came first, are read whole.
  for (const s of ['Transcript (Zoom)\nAna: I will send it.', 'Notes\n\nTranscript (auto)\nAna: hi', 'Transcript (Hindi)\nनमस्ते\n\nEnglish translation (on-device)\nHello.']) assert.equal(engineText(s), s);
});
