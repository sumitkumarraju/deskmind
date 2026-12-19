// Pure audio helpers for recording and transcription (D-03). No DOM, no imports.

export const SAMPLE_RATE = 16000;
/** Hard cap on one recording (Pitfall 8): 30 minutes. */
export const MAX_RECORD_SEC = 1800;
/** Show the countdown from minute 28. */
export const WARN_AT_SEC = 1680;
/** Peak RMS below this means nothing was said (Pitfall 3). */
export const SILENCE_RMS = 0.01;
/** One-time download for English and language detection (Whisper tiny.en + tiny, q8), for copy. */
export const MODEL_MB = 87;
/** Extra one-time download for other languages (Whisper small, q8), only when one is heard. */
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

export function isSilent(durationSec: number, peakRms: number): boolean {
  return durationSec < 1 || peakRms < SILENCE_RMS;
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
