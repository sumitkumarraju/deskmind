// Pure audio helpers for recording and transcription (D-03). No DOM, no imports.

export const SAMPLE_RATE = 16000;
/** Hard cap on one recording (Pitfall 8): 30 minutes. */
export const MAX_RECORD_SEC = 1800;
/** Show the countdown from minute 28. */
export const WARN_AT_SEC = 1680;
/** A 20 ms frame quieter than this is never speech, however quiet the room. Very quiet microphones record speech at about 0.001. */
export const SPEECH_FLOOR = 0.00025;
/** One-time download for English and language detection (Whisper tiny.en + tiny), for copy. */
export const MODEL_MB = 100;
/** Extra one-time download for Hindi and Hinglish, only when they are heard or likely. */
export const HINGLISH_MODEL_MB = 125;
/** Extra one-time download for other languages (Whisper small), only when one is heard. */
export const SMALL_MODEL_MB = 252;

export function rms(buf: Float32Array): number {
  if (buf.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
  return Math.sqrt(sum / buf.length);
}

/** Number of Whisper windows the chunked pipeline will run for `samples` of audio. */
export function windowCount(samples: number, sr = SAMPLE_RATE, chunk = 30, stride = 5): number {
  if (samples <= chunk * sr) return 1;
  return Math.ceil((samples - chunk * sr) / ((chunk - 2 * stride) * sr)) + 1;
}

/** Whisper tends to invent "you" or "Thank you." on silence; treat tiny output from long audio as suspect. */
export function suspiciousTranscript(text: string, durationSec: number): boolean {
  const t = text.trim();
  if (t === '') return true;
  const words = t.split(/\s+/).length;
  // Chinese, Japanese and Thai have no spaces, so a short word count alone is not enough.
  return words <= 3 && [...t].length < 12 && durationSec > 10;
}

/** Exponential smoothing for a level meter: fast attack, slow release. */
export function smoothLevel(prev: number, next: number, dtMs: number, attackMs = 50, releaseMs = 200): number {
  if (next === prev) return prev;
  const tau = next > prev ? attackMs : releaseMs;
  return prev + (next - prev) * (1 - Math.exp(-Math.max(0, dtMs) / tau));
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (n: number) => String(n).padStart(2, '0');

export function recordingNoteTitle(d: Date): string {
  return `Recording ${d.getDate()} ${MONTHS[d.getMonth()]}, ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * A short piece whose loudest sample is still this quiet is a rustle or a breath. The quietest speech we
 * measured (about 0.001 on average) peaks well above it. Whisper makes up a sentence for such a piece.
 */
export function isFaint(pcm: Float32Array): boolean {
  return pcm.length < 3 * SAMPLE_RATE && pcm.every((v) => Math.abs(v) < 0.005);
}

/** Quiet speech is raised to a normal level before recognition; loud speech is left alone. */
export function normalizeLevel(pcm: Float32Array, target = 0.7, maxGain = 30): Float32Array {
  let peak = 0;
  for (let i = 0; i < pcm.length; i++) peak = Math.max(peak, Math.abs(pcm[i]));
  if (peak === 0 || peak >= target / 2) return pcm;
  const gain = Math.min(maxGain, target / peak);
  return pcm.map((v) => v * gain);
}

/**
 * Streaming resampler to 16 kHz for browsers whose microphone cannot feed a 16 kHz audio context
 * (Firefox). Windowed-sinc low-pass, so nothing above 8 kHz folds back into the speech band.
 */
export function createDownsampler(fromRate: number): (block: Float32Array) => Float32Array {
  if (fromRate === SAMPLE_RATE) return (b) => b;
  const ratio = fromRate / SAMPLE_RATE;
  const half = Math.ceil(12 * Math.max(1, ratio));
  const cut = Math.min(1, 1 / ratio) * 0.92;
  const kernel = (x: number) => {
    if (Math.abs(x) >= half) return 0;
    const w = 0.5 + 0.5 * Math.cos((Math.PI * x) / half);
    const t = Math.PI * x * cut;
    return cut * w * (t === 0 ? 1 : Math.sin(t) / t);
  };
  let tail: Float32Array = new Float32Array(half);
  let next = half; // position of the next output sample inside tail + block
  return (block) => {
    const buf = new Float32Array(tail.length + block.length);
    buf.set(tail);
    buf.set(block, tail.length);
    const out: number[] = [];
    while (next + half < buf.length) {
      const c = Math.floor(next);
      let sum = 0;
      for (let i = c - half + 1; i <= c + half; i++) sum += (buf[i] ?? 0) * kernel(i - next);
      out.push(sum);
      next += ratio;
    }
    const drop = Math.max(0, Math.floor(next) - half);
    tail = buf.slice(drop);
    next -= drop;
    return Float32Array.from(out);
  };
}

// ---------------------------------------------------------------------------------------------
// Cutting a recording at pauses, so each piece can be transcribed while people are still talking.
// Pieces are never cut at fixed times: Whisper drops words when a window starts mid-sentence.

const FRAME = 320; // 20 ms
/** Below one step of 16-bit audio. */
const DIGITAL_SILENCE = 1 / 32768;

export type Segment = {
  pcm: Float32Array;
  /** Position in the recording, in samples. */
  start: number;
  end: number;
};

export type SegmenterOptions = {
  /** Shortest piece closed at an ordinary pause, seconds. */
  minSec?: number;
  /** After this long, a short breath is enough to cut. */
  softSec?: number;
  /** Whisper reads at most 30 s at once: cut at the quietest moment before this. */
  maxSec?: number;
};

export type Segmenter = {
  push(block: Float32Array): Segment[];
  /** The remaining speech, if any. */
  flush(): Segment[];
  /** Whether any speech has been heard so far. */
  heard(): boolean;
};

export function createSegmenter(opts: SegmenterOptions = {}): Segmenter {
  const min = (opts.minSec ?? 4) * SAMPLE_RATE;
  const soft = (opts.softSec ?? 14) * SAMPLE_RATE;
  const max = (opts.maxSec ?? 27) * SAMPLE_RATE;
  const pad = 0.4 * SAMPLE_RATE;
  let buf = new Float32Array(SAMPLE_RATE * 30);
  let len = 0;
  let base = 0; // recording position of buf[0]
  let scanned = 0;
  let levels: number[] = [];
  let speech: boolean[] = [];
  let floor = 0.01;
  let first = -1; // first speech frame in buf
  let last = -1; // last speech frame in buf
  let voiced = 0;
  let any = false;

  const take = (from: number, to: number): Segment => ({ pcm: buf.slice(from, to), start: base + from, end: base + to });
  const consume = (upTo: number) => {
    const n = Math.floor(Math.min(upTo, len) / FRAME) * FRAME;
    buf.copyWithin(0, n, len);
    len -= n;
    base += n;
    const f = n / FRAME;
    levels = levels.slice(f);
    speech = speech.slice(f);
    scanned -= f;
    first = -1;
    last = -1;
    voiced = 0;
    for (let i = 0; i < levels.length; i++) mark(i);
  };
  const mark = (i: number) => {
    if (!speech[i]) return;
    if (first < 0) first = i;
    last = i;
    voiced++;
  };
  const cut = (out: Segment[], to: number) => {
    // A click or a chair is not speech: a piece needs 0.12 s of voice.
    if (voiced >= 6) {
      any = true;
      out.push(take(Math.max(0, first * FRAME - pad), Math.min(to, (last + 1) * FRAME + pad)));
    }
    consume(to);
  };

  return {
    push(block) {
      const out: Segment[] = [];
      if (len + block.length > buf.length) {
        const bigger = new Float32Array((len + block.length) * 2);
        bigger.set(buf.subarray(0, len));
        buf = bigger;
      }
      buf.set(block, len);
      len += block.length;
      while ((scanned + 1) * FRAME <= len) {
        const r = rms(buf.subarray(scanned * FRAME, (scanned + 1) * FRAME));
        // The room's own level: drops at once, rises slowly so steady noise stops counting as speech.
        // Digital silence (a muted microphone, a quiet call tab, the first moments of a stream) says
        // nothing about the room. Counting it would make the hiss that follows look like speech, and
        // Whisper writes made-up sentences over hiss.
        if (r >= DIGITAL_SILENCE) floor = r < floor ? r : Math.min(floor * 1.004, 0.02);
        levels.push(r);
        // Words start loud and trail off: just after speech, a softer sound still belongs to it.
        const trailing = last >= 0 && scanned - last <= 15;
        speech.push(r > Math.max(SPEECH_FLOOR, floor * (trailing ? 1.7 : 2.5)));
        mark(scanned);
        scanned++;
        const at = scanned * FRAME;
        const quiet = last < 0 ? at : at - (last + 1) * FRAME;
        const spoken = last < 0 ? 0 : (last + 1 - first) * FRAME;
        if (last < 0 && at > 2 * SAMPLE_RATE) consume(at - SAMPLE_RATE / 2);
        else if ((spoken >= min && quiet >= 0.5 * SAMPLE_RATE) || (spoken >= soft && quiet >= 0.24 * SAMPLE_RATE) || (last >= 0 && quiet >= 2 * SAMPLE_RATE)) cut(out, at - Math.min(quiet / 2, pad));
        else if (at - Math.max(0, first * FRAME - pad) >= max) {
          // Nobody paused: cut in the quietest 0.2 s of the last 10 s.
          let best = levels.length - 1;
          let bestLevel = Infinity;
          for (let i = Math.max(first + 1, levels.length - 500); i + 10 <= levels.length; i++) {
            let sum = 0;
            for (let k = i; k < i + 10; k++) sum += levels[k];
            if (sum <= bestLevel) {
              bestLevel = sum;
              best = i + 5;
            }
          }
          const to = best * FRAME;
          any = true;
          out.push(take(Math.max(0, first * FRAME - pad), to));
          consume(to);
        }
      }
      return out;
    },
    flush() {
      const out: Segment[] = [];
      cut(out, len);
      return out;
    },
    heard: () => any,
  };
}

/**
 * The middle of the longest pause inside a piece (0.4 s or more, with at least 0.8 s of sound on both
 * sides), or null. A small speech model can stop writing at such a pause and lose the next sentence.
 */
export function longestPause(pcm: Float32Array): number | null {
  const levels: number[] = [];
  for (let i = 0; i + FRAME <= pcm.length; i += FRAME) levels.push(rms(pcm.subarray(i, i + FRAME)));
  const room = [...levels].sort((a, b) => a - b)[Math.floor(levels.length * 0.1)] ?? 0;
  const line = Math.max(SPEECH_FLOOR, Math.min(room, 0.02) * 2.5);
  const side = Math.ceil((0.8 * SAMPLE_RATE) / FRAME);
  let best: [number, number] | null = null;
  let from = -1;
  for (let i = 0; i <= levels.length; i++) {
    if (i < levels.length && levels[i] <= line) {
      if (from < 0) from = i;
      continue;
    }
    if (from >= side && levels.length - i >= side && i - from >= (0.4 * SAMPLE_RATE) / FRAME && (!best || i - from > best[1] - best[0])) best = [from, i];
    from = -1;
  }
  return best && Math.round(((best[0] + best[1]) / 2) * FRAME);
}
