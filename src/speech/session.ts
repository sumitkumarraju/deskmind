// Turns a recording into text while it is still being made. Audio is cut at pauses (audio.ts
// createSegmenter) and each piece is transcribed at once, so after Stop only the last piece is left
// and the wait does not grow with the length of the meeting.
//
// Each piece picks its own model (languages.ts routeSpeech), so people can switch language freely:
// - English goes to the English model.
// - Hindi and Hinglish go to the Hinglish model, one pass. Our own rules (hinglish.ts) then give
//   the engine its English.
// - Anything in between goes to the Hinglish model first, and the words it hears decide.
// - Other languages are translated to English first, because the tasks need that, and written in
//   their own language afterwards.
// No DOM and no worker here: the models are passed in, so this is tested in Node.
import { SAMPLE_RATE, createSegmenter, isFaint, normalizeLevel, type Segment, type SegmenterOptions } from './audio.ts';
import { hinglishToEnglish, isHinglish, repairNames } from './hinglish.ts';
import { HINGLISH, routeSpeech, type LanguageScores, type Route, type SpeechResult, type SpeechTask } from './languages.ts';
import type { TranscribeModel } from './protocol.ts';

export type Models = {
  detect(pcm: Float32Array): Promise<LanguageScores>;
  transcribe(pcm: Float32Array, opts: { model: TranscribeModel; language: string | null; task: SpeechTask }): Promise<{ text: string; language: string }>;
  /** Loads a model that is not part of the default download. Resolves once it can be used. */
  ensure(model: 'hinglish' | 'multilingual'): Promise<void>;
  /** True when the model can be used now, without a download. */
  ready(model: 'hinglish' | 'multilingual'): boolean;
};

export type SessionOptions = {
  models: Models;
  /** Resolves when the default models (English and detection) are ready. Called again after a failure. */
  defaults(): Promise<void>;
  /** A language the user picked, or null to detect. */
  picked: string | null;
  /** The speaker is likely to use Hindi or Hinglish. Only tips the balance when detection is unsure. */
  hindi: boolean;
  segments?: SegmenterOptions;
  /** English text of each finished piece, in order. */
  onEnglish?: (text: string) => void;
  onLanguage?: (language: string) => void;
  /** Seconds of speech transcribed so far. */
  onProgress?: (doneSec: number, totalSec: number) => void;
};

export type Session = {
  push(block: Float32Array): void;
  /** Transcribes what is left. Resolves when the English is complete, which is all the engine needs. */
  finish(): Promise<SpeechResult>;
  /** Resolves with the complete result once the slower transcripts are written too. */
  complete(): Promise<SpeechResult>;
  /** Tries again after a failed download or pass. Finished pieces are kept. */
  retry(): Promise<SpeechResult>;
  heard(): boolean;
  /** Stops starting new work. */
  cancel(): void;
};

type Piece = { seg: Segment; language: string; original: string | null; english: string | null };

/** Whisper's non-speech tags, and the ellipses it adds where a piece starts or ends mid-sentence. */
export function cleanText(text: string): string {
  return text
    .replace(/\[[^\]]*\]|\([^)]*\)|[♪♫]+/g, ' ')
    .replace(/^\s*(?:\.{2,}|…)\s*/, '')
    .replace(/\s*(?:\.{2,}|…)\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** What Whisper invents over breathing and room noise. Only dropped from pieces with under 1.5 s of sound. */
const PHANTOM = /^(?:you|thank you|thanks(?: for watching)?|bye|okay|so|the)[.!]*$/i;

export function createSession(o: SessionOptions): Session {
  const segmenter = createSegmenter(o.segments);
  const pieces: Piece[] = [];
  let transcribed = 0; // pieces whose English is ready
  let running: Promise<void> | null = null;
  let failure: unknown = null;
  let cancelled = false;
  let stopping = false;
  /** A language other than English and Hindi that detection was sure of. */
  let known: string | null = null;
  /** Route of the last pieces, to skip detection for the final one when the language is settled. */
  const recent: string[] = [];

  /** Wakes finish() the moment a piece is done, while later work goes on. */
  let wake: () => void = () => {};
  let changed = new Promise<void>((r) => (wake = r));
  const notify = () => {
    wake();
    changed = new Promise<void>((r) => (wake = r));
  };

  const run = (p: Piece, model: TranscribeModel, language: string | null, task: SpeechTask) =>
    // The worker takes ownership of what it is sent, so it always gets a copy.
    o.models.transcribe(new Float32Array(p.seg.pcm), { model, language, task }).then((r) => ({ text: cleanText(r.text), language: r.language }));

  const setEnglish = async (p: Piece) => {
    const { text } = await run(p, 'english', null, 'transcribe');
    return text;
  };

  const asHinglish = async (p: Piece, text: string) => {
    p.language = HINGLISH;
    p.original = repairNames(text);
    const { text: english, unsure } = hinglishToEnglish(text);
    p.english = english;
    if (!unsure) return;
    // A request the rules could not read. Whisper small may, but it is a large download, so it is
    // used when it is already here and only fetched for people who picked Hindi themselves.
    if (!o.models.ready('multilingual') && o.picked !== 'hi') return;
    try {
      await o.models.ensure('multilingual');
      const whole = await run(p, 'multilingual', 'hi', 'translate');
      if (whole.text) p.english = whole.text;
    } catch {
      // The transcript and the rules' English are kept.
    }
  };

  const asOther = async (p: Piece, language: string | null) => {
    await o.models.ensure('multilingual');
    const r = await run(p, 'multilingual', language, 'translate');
    p.language = r.language;
    p.english = r.text;
    // A piece small hears as English was transcribed, not translated.
    if (r.language === 'en') p.original = r.text;
  };

  const transcribeEnglish = async (p: Piece) => {
    p.language = 'en';
    p.original = p.english = await setEnglish(p);
  };

  async function process(p: Piece): Promise<void> {
    if (o.picked === 'en') return transcribeEnglish(p);
    if (o.picked && o.picked !== 'hi') return asOther(p, o.picked);
    if (o.picked === 'hi') {
      await o.models.ensure('hinglish');
      return asHinglish(p, (await run(p, 'hinglish', null, 'transcribe')).text);
    }
    const settled = stopping && recent.length >= 2 && recent.at(-1) === recent.at(-2) && (recent.at(-1) === 'english' || recent.at(-1) === 'hinglish');
    const route: Route = settled ? { to: recent.at(-1) as 'english' | 'hinglish' } : routeSpeech(await o.models.detect(new Float32Array(p.seg.pcm)), o.hindi, known);
    recent.push(route.to);
    if (route.to === 'other') {
      known = route.language;
      return asOther(p, null);
    }
    let english: string | null = null;
    if (route.to === 'english') {
      english = await setEnglish(p);
      // The English model spells Hindi out by ear ("install karo"): its own words show the mistake.
      if (!isHinglish(english)) {
        p.language = 'en';
        p.original = p.english = english;
        return;
      }
      recent[recent.length - 1] = 'check';
    }
    try {
      await o.models.ensure('hinglish');
    } catch (e) {
      if (route.to === 'hinglish') throw e;
      return transcribeEnglish(p); // could not check: the English model is the best guess left
    }
    const { text } = await run(p, 'hinglish', null, 'transcribe');
    if (route.to === 'hinglish' || isHinglish(text)) return asHinglish(p, text);
    if (route.to === 'check' && route.otherwise !== 'en') {
      try {
        return await asOther(p, null);
      } catch {
        // Whisper small is not available: the English model is the best guess left.
      }
    }
    p.language = 'en';
    p.original = p.english = english ?? (await setEnglish(p));
  }

  const seconds = (list: readonly Piece[]) => list.reduce((t, p) => t + p.seg.end - p.seg.start, 0) / SAMPLE_RATE;

  function pump(): void {
    if (running || cancelled || failure) return;
    if (transcribed >= pieces.length && !pieces.some((p) => p.original === null)) return;
    running = (async () => {
      try {
        await o.defaults();
        while (!cancelled) {
          if (transcribed < pieces.length) {
            const p = pieces[transcribed];
            await process(p);
            if (cancelled) return;
            if (p.seg.pcm.length < 1.5 * SAMPLE_RATE && PHANTOM.test(p.english ?? '')) p.original = p.english = '';
            transcribed++;
            if (p.english || p.original) o.onLanguage?.(p.language);
            o.onProgress?.(seconds(pieces.slice(0, transcribed)), seconds(pieces));
            if (p.english) o.onEnglish?.(p.english);
            notify();
            continue;
          }
          // Nothing is waiting for tasks: write the spoken-language transcript of an earlier piece.
          const late = pieces.find((p) => p.original === null);
          if (!late) return;
          late.original = (await run(late, 'multilingual', late.language, 'transcribe')).text;
        }
      } catch (e) {
        failure = e;
      } finally {
        running = null;
        // Audio is dropped as soon as its text exists.
        for (const p of pieces) if (p.original !== null && p.english !== null) p.seg.pcm = new Float32Array(0);
      }
    })();
    void running.then(() => {
      notify();
      if (transcribed < pieces.length) pump();
    });
  }

  const result = (): SpeechResult => {
    // The language that took up most of the recording names the transcript; any Hindi makes it Hinglish.
    const spoken = new Map<string, number>();
    for (const p of pieces) if (p.language !== 'en' && (p.original || p.english)) spoken.set(p.language, (spoken.get(p.language) ?? 0) + p.seg.end - p.seg.start);
    const language = [...spoken.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'en';
    const join = (key: 'original' | 'english') => pieces.map((p) => p[key] ?? '').filter(Boolean).join(' ');
    return { original: pieces.some((p) => p.original === null) ? null : join('original'), english: join('english'), language };
  };

  async function until(done: () => boolean): Promise<SpeechResult> {
    while (!done()) {
      if (cancelled) throw new Error('cancelled');
      if (failure) throw failure;
      pump();
      if (!done()) await changed;
    }
    return result();
  }

  const add = (segs: Segment[]) => {
    for (const seg of segs) if (!isFaint(seg.pcm)) pieces.push({ seg: { ...seg, pcm: normalizeLevel(seg.pcm) }, language: 'en', original: null, english: null });
    if (segs.length) pump();
  };

  return {
    push(block) {
      add(segmenter.push(block));
    },
    async finish() {
      stopping = true;
      failure = null; // a pass that failed while recording gets one more try
      add(segmenter.flush());
      return until(() => transcribed >= pieces.length);
    },
    complete: () => until(() => transcribed >= pieces.length && pieces.every((p) => p.original !== null)),
    retry() {
      failure = null;
      return until(() => transcribed >= pieces.length);
    },
    heard: () => segmenter.heard(),
    cancel() {
      cancelled = true;
      notify();
    },
  };
}
