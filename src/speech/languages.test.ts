import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  LANGUAGE_CHOICES,
  TRANSLATION_HEADING,
  WHISPER_LANGUAGES,
  collapseRepeats,
  composeNoteBody,
  isWhisperLanguage,
  looksLooped,
  looksTruncated,
  looksThin,
  fullerText,
  languageForWorker,
  languageName,
  effectiveTask,
  likelyHindiSpeaker,
  routeSpeech,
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

test('composeNoteBody puts the English first and what was said after it', () => {
  const body = composeNoteBody({ original: 'WhatsApp install karo.', english: 'Please install WhatsApp.', language: 'hinglish' });
  assert.equal(body, `${TRANSLATION_HEADING}\nPlease install WhatsApp.\n\nTranscript (Hinglish)\nWhatsApp install karo.`);
  // English, identical text, or a missing side give a single plain transcript.
  assert.equal(composeNoteBody({ original: 'Ship it.', english: 'Ship it.', language: 'en' }), 'Ship it.');
  assert.equal(composeNoteBody({ original: 'Ship it.', english: 'Ship it.', language: 'es' }), 'Ship it.');
  assert.equal(composeNoteBody({ original: 'Namaste.', english: '', language: 'hinglish' }), 'Transcript (Hinglish)\nNamaste.');
  // The transcript is still being written: the heading is there, so it can be added below.
  assert.equal(composeNoteBody({ original: null, english: 'We ship.', language: 'es' }), `${TRANSLATION_HEADING}\nWe ship.`);
});

test('collapseRepeats removes Whisper loops but keeps normal text, digits and dots', () => {
  assert.equal(collapseRepeats('जीत जीत जीत जीत जीत जीत'), 'जीत');
  assert.equal(collapseRepeats('Okay. 3rd of the 3rd of the 3rd of the 3rd of the 3rd of the'), 'Okay. 3rd of the');
  assert.equal(collapseRepeats('నినినినినినిని'), 'ని');
  assert.equal(collapseRepeats('We agreed to ship on Friday.'), 'We agreed to ship on Friday.');
  assert.equal(collapseRepeats('Budget is 1000000 rupees....'), 'Budget is 1000000 rupees....');
  assert.equal(collapseRepeats('No, no, no.'), 'No, no, no.');
});

test('collapseRepeats removes a loop of whole sentences', () => {
  const line = 'The names are written on the list of four items. ';
  assert.equal(collapseRepeats('Right. ' + line.repeat(40)).trim(), 'Right. ' + line.trim());
  assert.equal(looksLooped(line.repeat(40)), true);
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

test('looksThin catches a dropped English sentence, not a full or a short piece', () => {
  const venue = 'Marco will book the venue for the offsite by next Friday.';
  const both = `${venue} We decided to ship the new onboarding in January.`;
  assert.equal(looksThin(venue, 9.17), true);
  assert.equal(looksThin(both, 9.17), false);
  assert.equal(looksThin('Yes.', 3), false);
  assert.equal(fullerText(venue, both), both);
  assert.equal(fullerText(both, venue), both);
  assert.equal(fullerText(venue, `${venue} Yes.`), venue);
  assert.equal(fullerText(venue, 'Marco Marco Marco Marco Marco Marco Marco Marco Marco Marco Marco Marco Marco Marco Marco Marco Marco Marco'), venue);
});

// Detection scores below were measured on human recordings and on the reported phrase.
test('routeSpeech: the reported bug, "WhatsApp install karo", never goes straight to the English model', () => {
  const heard = [
    { en: 0.285, hi: 0.463, te: 0.062 },
    { en: 0.528, ro: 0.07, hi: 0.055, it: 0.054 },
    { en: 0.411, hi: 0.3, ta: 0.076, te: 0.064 },
    { en: 0.371, pl: 0.112, ru: 0.091, hi: 0.046 },
    { en: 0.674, hi: 0.137, bn: 0.092 },
    { pl: 0.518, it: 0.137, ro: 0.106, en: 0.035, hi: 0.018 },
    { bn: 0.775, en: 0.122, hi: 0.036 },
  ];
  for (const s of heard) assert.ok(['check', 'hinglish'].includes(routeSpeech(s, true).to), JSON.stringify(s));
  // Without any hint that the speaker knows Hindi, the unclear English-looking ones are still checked.
  for (const s of heard.slice(0, 5)) assert.ok(['check', 'hinglish'].includes(routeSpeech(s, false).to), JSON.stringify(s));
});

test('routeSpeech: clear English stays on the English model and needs no other download', () => {
  for (const en of [0.7, 0.82, 0.95, 0.99]) assert.equal(routeSpeech({ en, de: 0.01 }, false).to, 'english');
  assert.equal(routeSpeech({ en: 0.97, hi: 0.01 }, true).to, 'english');
  // Faint native English scored this; the Hinglish model invented Hindi words for it.
  assert.equal(routeSpeech({ en: 0.8, hi: 0.01 }, true).to, 'english');
  // Code-mixed speech was measured as high as 0.91: any trace of an Indian language is checked.
  assert.equal(routeSpeech({ en: 0.9, hi: 0.06 }, true).to, 'check');
});

test('routeSpeech: Hindi and its close relatives go to the Hinglish model', () => {
  assert.equal(routeSpeech({ hi: 0.99 }, false).to, 'hinglish');
  assert.equal(routeSpeech({ ur: 0.4, hi: 0.3, pa: 0.1 }, false).to, 'hinglish');
});

test('routeSpeech: other languages go to Whisper small by name', () => {
  assert.deepEqual(routeSpeech({ es: 0.98, en: 0.01 }, false), { to: 'other', language: 'es' });
  assert.deepEqual(routeSpeech({ ja: 0.99 }, true), { to: 'other', language: 'ja' });
  assert.deepEqual(routeSpeech({ ta: 0.6, ml: 0.35 }, false), { to: 'other', language: 'ta' });
});

test('routeSpeech: an unclear piece keeps its best guess, and follows a language already heard', () => {
  assert.deepEqual(routeSpeech({ es: 0.6, en: 0.1 }, true), { to: 'check', otherwise: 'es' });
  assert.deepEqual(routeSpeech({ en: 0.5, es: 0.3 }, true), { to: 'check', otherwise: 'en' });
  assert.deepEqual(routeSpeech({ es: 0.4, en: 0.3 }, true, 'es'), { to: 'other', language: 'es' });
  assert.equal(routeSpeech({ en: 0.95, es: 0.01 }, true, 'es').to, 'english');
});

test('likelyHindiSpeaker reads browser languages and time zone', () => {
  assert.equal(likelyHindiSpeaker(['en-US', 'hi']), true);
  assert.equal(likelyHindiSpeaker(['en-IN']), true);
  assert.equal(likelyHindiSpeaker(['en-US'], 'Asia/Kolkata'), true);
  assert.equal(likelyHindiSpeaker(['en-US', 'es'], 'America/New_York'), false);
  assert.equal(likelyHindiSpeaker(['hil']), false);
});
