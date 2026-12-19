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
  try {
    const name = new Intl.DisplayNames(['en'], { type: 'language' }).of(ISO[code] ?? code);
    if (name && name !== code) return name;
  } catch {
    // Intl.DisplayNames missing or the code is not a valid tag.
  }
  return code;
}

export type SpeechTask = 'transcribe' | 'translate';

/** English speech is always transcribed: translating English to English is the same pass. */
export function effectiveTask(language: string, requested: SpeechTask): SpeechTask {
  return language === 'en' ? 'transcribe' : requested;
}

/**
 * Measured on one WASM thread with Whisper small q8 (headless Chrome): a translate pass runs at
 * about 1x real time, a Hindi transcribe pass at about 2x (Devanagari costs several tokens per
 * word). Live slices are translated only (live tasks need English); after Stop the recording is
 * transcribed, then translated whole. Stitching the live slices into the note's English was
 * tried and dropped: a slice cut mid-sentence can make Whisper skip to the end of the window.
 */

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
 * The note body for a finished recording: the transcript in the spoken language, then the English
 * translation that extraction reads. English speech, or a translation identical to the
 * transcript, gives the transcript alone.
 */
export function composeNoteBody(r: SpeechResult): string {
  const original = (r.original ?? '').trim();
  const english = (r.english ?? '').trim();
  if (!english) return original;
  if (!original || r.language === 'en' || english === original) return english || original;
  return `Transcript (${languageName(r.language)})\n${original}\n\n${TRANSLATION_HEADING}\n${english}`;
}

/**
 * Whisper sometimes loops on one syllable or phrase ("जीत जीत जीत …"). Collapse a unit that
 * repeats four or more times in a row to a single copy. Units without a letter (digits, dots)
 * are left alone so "1000000" and "...." survive.
 */
export function collapseRepeats(text: string): string {
  return text.replace(/(.{1,40}?)(?:[\s,.、，。]*\1){3,}/gsu, (whole, unit: string) => (/\p{L}/u.test(unit) && unit.trim() ? unit : whole));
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
 * English, another language, or not sure, from the detection model's probabilities. Thresholds
 * from multilingual tiny on 4–8 s slices: English scored p(en) >= 0.98; Hindi, Japanese, Chinese,
 * Spanish, Tamil, Bengali and Telugu scored p(en) <= 0.13; Hinglish openers scored 0.61–0.93 and
 * low-level noise 0.28 (noise is filtered by level before detection). 'unsure' keeps the current
 * path, so a borderline slice never triggers the large download on its own.
 */
export function classifyDetection(d: { language: string; english: number }): 'en' | 'other' | 'unsure' {
  if (d.language !== 'en' && d.english < 0.3) return 'other';
  if (d.english >= 0.5) return 'en';
  return 'unsure';
}
