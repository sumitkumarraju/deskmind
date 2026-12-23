// Languages for on-device speech-to-text. Pure: no DOM, no imports, node-tested.
// Whisper (multilingual) detects the spoken language, writes the transcript in that language
// ('transcribe') and can also write it in English ('translate'). The extraction engine is
// English-only, so it reads the English text, while the note keeps what people actually said.

/** Every language code the multilingual Whisper tokenizer knows (its `<|xx|>` tokens). */
export const WHISPER_LANGUAGES: readonly string[] = [
  'en', 'zh', 'de', 'es', 'ru', 'ko', 'fr', 'ja', 'pt', 'tr', 'pl', 'ca', 'nl', 'ar', 'sv', 'it', 'id', 'hi', 'fi', 'vi',
  'he', 'uk', 'el', 'ms', 'cs', 'ro', 'da', 'hu', 'ta', 'no', 'th', 'ur', 'hr', 'bg', 'lt', 'la', 'mi', 'ml', 'cy', 'sk',
  'te', 'fa', 'lv', 'bn', 'sr', 'az', 'sl', 'kn', 'et', 'mk', 'br', 'eu', 'is', 'hy', 'ne', 'mn', 'bs', 'kk', 'sq', 'sw',
  'gl', 'mr', 'pa', 'si', 'km', 'sn', 'yo', 'so', 'af', 'oc', 'ka', 'be', 'tg', 'sd', 'gu', 'am', 'yi', 'lo', 'uz', 'fo',
  'ht', 'ps', 'tk', 'nn', 'mt', 'sa', 'lb', 'my', 'bo', 'tl', 'mg', 'as', 'tt', 'haw', 'ln', 'ha', 'ba', 'jw', 'su',
];

const KNOWN = new Set(WHISPER_LANGUAGES);

/** The record dialog's picker value: 'auto' lets Whisper detect the language. */
export type LanguageChoice = 'auto' | string;

/** Picker options: Auto first, then common languages (South Asian ones near the top). */
export const LANGUAGE_CHOICES: readonly { code: LanguageChoice; label: string }[] = [
  { code: 'auto', label: 'Auto-detect' },
  { code: 'en', label: 'English' },
  { code: 'hi', label: 'Hindi' },
  { code: 'bn', label: 'Bengali' },
  { code: 'ta', label: 'Tamil' },
  { code: 'te', label: 'Telugu' },
  { code: 'mr', label: 'Marathi' },
  { code: 'gu', label: 'Gujarati' },
  { code: 'kn', label: 'Kannada' },
  { code: 'ml', label: 'Malayalam' },
  { code: 'pa', label: 'Punjabi' },
  { code: 'ur', label: 'Urdu' },
  { code: 'ne', label: 'Nepali' },
  { code: 'zh', label: 'Chinese' },
  { code: 'ja', label: 'Japanese' },
  { code: 'ko', label: 'Korean' },
  { code: 'id', label: 'Indonesian' },
  { code: 'vi', label: 'Vietnamese' },
  { code: 'th', label: 'Thai' },
  { code: 'tl', label: 'Filipino' },
  { code: 'ar', label: 'Arabic' },
  { code: 'es', label: 'Spanish' },
  { code: 'pt', label: 'Portuguese' },
  { code: 'fr', label: 'French' },
  { code: 'de', label: 'German' },
  { code: 'it', label: 'Italian' },
  { code: 'ru', label: 'Russian' },
  { code: 'tr', label: 'Turkish' },
];

export function isWhisperLanguage(code: unknown): code is string {
  return typeof code === 'string' && KNOWN.has(code);
}

/** Picker value to the worker's language: null means detect. Unknown values fall back to detect. */
export function languageForWorker(choice: LanguageChoice): string | null {
  return choice !== 'auto' && isWhisperLanguage(choice) ? choice : null;
}

/** Whisper uses a few non-ISO codes. */
const ISO: Record<string, string> = { jw: 'jv', haw: 'haw', no: 'nb', tl: 'fil' };

/** English name of a Whisper language code, e.g. 'hi' → 'Hindi'. */
export function languageName(code: string): string {
  const listed = LANGUAGE_CHOICES.find((c) => c.code === code && c.code !== 'auto');
  if (listed) return listed.label;
  if (code === HINGLISH) return 'Hinglish';
  try {
    const name = new Intl.DisplayNames(['en'], { type: 'language' }).of(ISO[code] ?? code);
    if (name && name !== code) return name;
  } catch {
    // Intl.DisplayNames missing or the code is not a valid tag.
  }
  return code;
}

/** Not a Whisper code: Hindi, or Hindi mixed with English, written in Latin letters. */
export const HINGLISH = 'hinglish';

export type SpeechTask = 'transcribe' | 'translate';

/** English speech is always transcribed: translating English to English is the same pass. */
export function effectiveTask(language: string, requested: SpeechTask): SpeechTask {
  return language === 'en' ? 'transcribe' : requested;
}

export type SpeechResult = {
  /** What was said, in the spoken language. */
  original: string | null;
  /** English text. Equal to `original` for English speech. */
  english: string | null;
  /** Whisper language code that was used (detected or picked). */
  language: string;
};

export const TRANSLATION_HEADING = 'English translation (on-device)';

/**
 * The note body for a finished recording: the English that extraction reads, then what was said in
 * the spoken language. The engine and the note's hash skip the transcript part (engineText in
 * src/engine/normalize.ts), so it can be added after the tasks are already on screen.
 */
export function composeNoteBody(r: SpeechResult): string {
  const original = (r.original ?? '').trim();
  const english = (r.english ?? '').trim();
  if (r.language === 'en') return english || original;
  if (r.original === null) return english ? `${TRANSLATION_HEADING}\n${english}` : '';
  if (!original || english === original) return english;
  const transcript = `Transcript (${languageName(r.language)})\n${original}`;
  return english ? `${TRANSLATION_HEADING}\n${english}\n\n${transcript}` : transcript;
}

/**
 * Whisper sometimes loops on one syllable or phrase ("जीत जीत जीत …"). Collapse a unit that
 * repeats four or more times in a row to a single copy. Units without a letter (digits, dots)
 * are left alone so "1000000" and "...." survive.
 */
export function collapseRepeats(text: string): string {
  return text.replace(/(.{1,120}?)(?:[\s,.、，。]*\1){3,}/gsu, (whole, unit: string) => (/\p{L}/u.test(unit) && unit.trim() ? unit : whole));
}

/** True when collapsing repeats removed over 30% of the text: Whisper got stuck in a loop. */
export function looksLooped(raw: string): boolean {
  const t = raw.trim();
  return t.length > 0 && collapseRepeats(t).length < t.length * 0.7;
}

/**
 * True when a pass returned far less text than the audio could hold: under 2 characters per
 * second over at least 6 s. Whisper sometimes jumps its timestamp to the end of a window that
 * starts mid-sentence and drops everything in between (measured: 13 s of Hindi → " Login").
 */
export function looksTruncated(text: string, seconds: number): boolean {
  return seconds >= 6 && [...text.trim()].length < seconds * 2;
}

/**
 * True when English text is thin for its audio: under 10 characters per second over at least 5 s
 * (people speak at 12 to 18). The small English model can stop at the pause after a sentence and drop
 * the next one (measured: 9 s with two sentences, only the first written, with or without timestamps).
 */
export function looksThin(text: string, seconds: number): boolean {
  return seconds >= 5 && text.trim().length < seconds * 10;
}

/** The second pass wins only when it adds real words: clearly longer, and not a loop. */
export function fullerText(first: string, again: string): string {
  return again.trim().length > first.trim().length * 1.15 && !looksLooped(again) ? again : first;
}

/** Probability per Whisper language code, from the detection model. */
export type LanguageScores = Readonly<Record<string, number>>;

/**
 * Which model hears a piece of speech:
 * - 'english': fast English model.
 * - 'hinglish': Hindi and Hinglish model.
 * - 'check': could be either. The Hinglish model writes it, and its words decide (session.ts).
 * - 'other': any other language, through Whisper small.
 */
export type Route = { to: 'english' | 'hinglish' } | { to: 'check'; /** Best guess when the words turn out not to be Hindi. */ otherwise: string } | { to: 'other'; language: string };

/** Languages the detector confuses with Hindi: same or closely related sounds. */
const HINDI_FAMILY = ['hi', 'ur', 'pa', 'ne', 'mr', 'gu', 'sd', 'sa'];
const OTHER_INDIC = ['bn', 'ta', 'te', 'kn', 'ml', 'as', 'si'];

/**
 * Measured with Whisper tiny on human recordings. p(en): native English 0.70 to 0.99, Indian English
 * 0.32 to 0.96, code-mixed Hindi-English 0.00 to 0.91, "WhatsApp install karo" 0.03 to 0.67. English
 * and Hinglish overlap, so p(en) alone cannot separate them and everything in between is checked. Text from the English
 * model is checked for Hindi words as well (session.ts).
 * `known`: another language already heard for certain in this recording; an unclear piece is likely more of it.
 * `hindi`: the speaker is likely to use Hindi, from their browser languages or their own setting.
 */
export function routeSpeech(scores: LanguageScores, hindi: boolean, known: string | null = null): Route {
  const p = (codes: readonly string[]) => codes.reduce((sum, c) => sum + (scores[c] ?? 0), 0);
  const english = scores.en ?? 0;
  const family = p(HINDI_FAMILY);
  const indic = family + p(OTHER_INDIC);
  let top = 'en';
  for (const [code, v] of Object.entries(scores)) if (v > (scores[top] ?? 0)) top = code;
  if (english >= 0.7 && indic < (hindi && english < 0.95 ? 0.05 : 0.15)) return { to: 'english' };
  if (family >= 0.5) return { to: 'hinglish' };
  if (known && (scores[known] ?? 0) >= 0.2 && english < 0.5) return { to: 'other', language: known };
  // Short code-mixed lines are guessed as Polish, Czech or Bengali with little confidence.
  if (top !== 'en' && !HINDI_FAMILY.includes(top) && english < 0.3 && (scores[top] ?? 0) >= (hindi ? 0.8 : 0.5)) return { to: 'other', language: top };
  if (hindi || indic >= 0.15 || english < 0.6) return { to: 'check', otherwise: english < 0.3 && !HINDI_FAMILY.includes(top) ? top : 'en' };
  return { to: 'english' };
}

/** Default for "I also speak Hindi or Hinglish": the browser's languages, or an Indian time zone. */
export function likelyHindiSpeaker(languages: readonly string[], timeZone = ''): boolean {
  return languages.some((l) => /^hi\b|-IN$/i.test(l)) || /^Asia\/(?:Kolkata|Calcutta)$/.test(timeZone);
}
