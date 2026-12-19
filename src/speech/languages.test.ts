import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  LANGUAGE_CHOICES,
  TRANSLATION_HEADING,
  WHISPER_LANGUAGES,
  classifyDetection,
  collapseRepeats,
  composeNoteBody,
  isWhisperLanguage,
  looksLooped,
  looksTruncated,
  languageForWorker,
  languageName,
  effectiveTask,
} from './languages.ts';

test('Whisper knows 99 languages, each once', () => {
  assert.equal(WHISPER_LANGUAGES.length, 99);
  assert.equal(new Set(WHISPER_LANGUAGES).size, 99);
  for (const code of ['en', 'hi', 'bn', 'ta', 'te', 'mr', 'ur', 'zh', 'ja', 'ko', 'es', 'ar']) assert.ok(isWhisperLanguage(code), code);
  for (const bad of ['auto', 'xx', '', null, 3, 'HI']) assert.equal(isWhisperLanguage(bad), false, String(bad));
});

test('picker starts with Auto and every other choice is a Whisper language', () => {
  assert.equal(LANGUAGE_CHOICES[0].code, 'auto');
  const codes = LANGUAGE_CHOICES.slice(1).map((c) => c.code);
  assert.equal(new Set(codes).size, codes.length);
  for (const c of codes) assert.ok(isWhisperLanguage(c), c);
  assert.ok(codes.includes('hi') && codes.includes('en'));
});

test('languageForWorker maps Auto and unknown values to detection', () => {
  assert.equal(languageForWorker('auto'), null);
  assert.equal(languageForWorker('nope'), null);
  assert.equal(languageForWorker('hi'), 'hi');
});

test('languageName uses picker labels, then Intl, then the code', () => {
  assert.equal(languageName('hi'), 'Hindi');
  assert.equal(languageName('tl'), 'Filipino');
  assert.equal(languageName('sw'), 'Swahili');
  assert.equal(languageName('jw'), 'Javanese');
  assert.equal(languageName('zz-not-real-1234567'), 'zz-not-real-1234567');
});

test('effectiveTask: English is always a transcribe pass', () => {
  assert.equal(effectiveTask('en', 'translate'), 'transcribe');
  assert.equal(effectiveTask('en', 'transcribe'), 'transcribe');
  assert.equal(effectiveTask('hi', 'translate'), 'translate');
  assert.equal(effectiveTask('hi', 'transcribe'), 'transcribe');
});

test('composeNoteBody keeps the spoken language and appends the English translation', () => {
  const body = composeNoteBody({ original: 'प्रिया शुक्रवार तक भेजेगी।', english: 'Priya will send it by Friday.', language: 'hi' });
  assert.equal(body, `Transcript (Hindi)\nप्रिया शुक्रवार तक भेजेगी।\n\n${TRANSLATION_HEADING}\nPriya will send it by Friday.`);
  // English, identical text, or a missing side give a single plain transcript.
  assert.equal(composeNoteBody({ original: 'Ship it.', english: 'Ship it.', language: 'en' }), 'Ship it.');
  assert.equal(composeNoteBody({ original: 'Ship it.', english: 'Ship it.', language: 'es' }), 'Ship it.');
  assert.equal(composeNoteBody({ original: 'Lo enviamos.', english: null, language: 'es' }), 'Lo enviamos.');
  assert.equal(composeNoteBody({ original: null, english: 'We ship.', language: 'es' }), 'We ship.');
});

test('collapseRepeats removes Whisper loops but keeps normal text, digits and dots', () => {
  assert.equal(collapseRepeats('जीत जीत जीत जीत जीत जीत'), 'जीत');
  assert.equal(collapseRepeats('Okay. 3rd of the 3rd of the 3rd of the 3rd of the 3rd of the'), 'Okay. 3rd of the');
  assert.equal(collapseRepeats('నినినినినినిని'), 'ని');
  assert.equal(collapseRepeats('We agreed to ship on Friday.'), 'We agreed to ship on Friday.');
  assert.equal(collapseRepeats('Budget is 1000000 rupees....'), 'Budget is 1000000 rupees....');
  assert.equal(collapseRepeats('No, no, no.'), 'No, no, no.');
});

test('looksLooped flags transcripts that are mostly a repeated unit', () => {
  assert.equal(looksLooped('अगर अगर अगर अगर अगर अगर अगर अगर अगर अगर'), true);
  assert.equal(looksLooped('ठीक है टीम। प्रिया शुक्रवार तक चेकलिस्ट भेजेगी। जीत जीत जीत जीत'), false);
  assert.equal(looksLooped('We agreed to ship on Friday.'), false);
  assert.equal(looksLooped(''), false);
});

test('looksTruncated flags a near-empty pass over long audio only', () => {
  assert.equal(looksTruncated(' Login', 13), true);
  assert.equal(looksTruncated('', 8), true);
  assert.equal(looksTruncated('Login', 4), false);
  assert.equal(looksTruncated('We decided to move the demo to next Tuesday.', 13), false);
  assert.equal(looksTruncated('我们决定把演示改到下周二。', 6), false);
});

test('classifyDetection switches only on a clear non-English result', () => {
  assert.equal(classifyDetection({ language: 'en', english: 0.98 }), 'en');
  assert.equal(classifyDetection({ language: 'hi', english: 0.13 }), 'other');
  assert.equal(classifyDetection({ language: 'ja', english: 0.0 }), 'other');
  // Hinglish opener: mostly English, stays on the English path.
  assert.equal(classifyDetection({ language: 'en', english: 0.61 }), 'en');
  assert.equal(classifyDetection({ language: 'te', english: 0.4 }), 'unsure');
  assert.equal(classifyDetection({ language: 'en', english: 0.28 }), 'unsure');
});
