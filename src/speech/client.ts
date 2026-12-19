// Main-thread side of on-device speech-to-text (D-03, WS-09).
// - Recorder: microphone capture with MediaRecorder, a cheap level meter, and resampling to
//   16 kHz mono via OfflineAudioContext. Audio lives only in memory and is dropped on stop/discard.
// - Worker client: the Whisper worker is created lazily on first use and receives the PCM by
//   transfer. Nothing here uploads or stores audio (enforced by src/speech/boundary.test.ts).
import { MAX_RECORD_SEC, SAMPLE_RATE, rms, smoothLevel } from './audio.ts';
import type { SpeechTask } from './languages.ts';
import type { FromWorker, ToWorker } from './protocol.ts';

// ---------------------------------------------------------------------------------------------
// Errors

export type RecordErrorCode = 'denied' | 'no-mic' | 'unsupported' | 'failed';

export class RecordError extends Error {
  readonly code: RecordErrorCode;
  constructor(code: RecordErrorCode, message?: string) {
    super(message ?? code);
    this.name = 'RecordError';
    this.code = code;
  }
}

// ---------------------------------------------------------------------------------------------
// Recorder

export type Recorder = {
  /** Stops capture, decodes and resamples to 16 kHz mono. The recorded chunks are dropped. */
  stop(): Promise<{ pcm: Float32Array; durationSec: number; peakRms: number }>;
  /** Stops capture and throws the audio away. */
  discard(): void;
  /** Smoothed 0..1 input level. Cheap; read it inside your own requestAnimationFrame loop. */
  level(): number;
  elapsedSec(): number;
  /**
   * Live capture (S-01): decodes a copy of the audio recorded so far to 16 kHz mono and returns
   * the samples from `fromSample` on, plus the total sample count (`endSample`) to pass next time.
   * The first chunk carries the container header, so the concatenation decodes on its own.
   * Memory only: the copied Blob and decoded buffer are dropped once this resolves.
   */
  snapshot(fromSample: number): Promise<{ pcm: Float32Array; endSample: number }>;
};

export function recordingSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    !!navigator.mediaDevices &&
    typeof navigator.mediaDevices.getUserMedia === 'function' &&
    typeof MediaRecorder !== 'undefined' &&
    typeof AudioContext !== 'undefined' &&
    typeof OfflineAudioContext !== 'undefined' &&
    typeof Worker !== 'undefined' &&
    typeof WebAssembly !== 'undefined'
  );
}

const MIME_TYPES = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'];

function mapMediaError(e: unknown): RecordError {
  const name = e instanceof Error || e instanceof DOMException ? e.name : '';
  const message = e instanceof Error || e instanceof DOMException ? e.message : String(e);
  if (name === 'NotAllowedError' || name === 'SecurityError') return new RecordError('denied', message);
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return new RecordError('no-mic', message);
  return new RecordError('failed', message);
}

function stopTracks(stream: MediaStream): void {
  for (const t of stream.getTracks()) t.stop();
}

async function resampleTo16k(blob: Blob): Promise<{ pcm: Float32Array; durationSec: number }> {
  const encoded = await blob.arrayBuffer();
  const decodeCtx = new AudioContext();
  let decoded: AudioBuffer;
  try {
    decoded = await decodeCtx.decodeAudioData(encoded);
  } finally {
    void decodeCtx.close().catch(() => {});
  }
  // Never render more than the 30 minute cap (Pitfall 8).
  const length = Math.max(1, Math.min(Math.ceil(decoded.duration * SAMPLE_RATE), MAX_RECORD_SEC * SAMPLE_RATE));
  const off = new OfflineAudioContext(1, length, SAMPLE_RATE);
  const src = off.createBufferSource();
  src.buffer = decoded;
  src.connect(off.destination);
  src.start();
  const rendered = await off.startRendering();
  return { pcm: rendered.getChannelData(0), durationSec: Math.min(decoded.duration, MAX_RECORD_SEC) };
}

export async function startRecording(): Promise<Recorder> {
  if (!recordingSupported()) throw new RecordError('unsupported', 'Recording is not supported in this browser');

  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
    });
  } catch (e) {
    throw mapMediaError(e);
  }

  let rec: MediaRecorder;
  let live: AudioContext;
  let analyser: AnalyserNode;
  try {
    const mime = MIME_TYPES.find((t) => MediaRecorder.isTypeSupported(t));
    rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    live = new AudioContext();
    analyser = live.createAnalyser();
    analyser.fftSize = 1024;
    live.createMediaStreamSource(stream).connect(analyser);
  } catch (e) {
    stopTracks(stream);
    throw new RecordError('failed', e instanceof Error ? e.message : String(e));
  }

  // In-memory only; cleared as soon as the audio has been decoded or discarded.
  let chunks: Blob[] = [];
  const frame = new Float32Array(analyser.fftSize);
  let smoothed = 0;
  let peakRms = 0;
  let lastLevelAt = performance.now();
  const startedAt = performance.now();
  let stoppedAt: number | null = null;
  let closed = false;

  const sample = (): number => {
    analyser.getFloatTimeDomainData(frame);
    const r = rms(frame);
    if (r > peakRms) peakRms = r;
    return r;
  };

  rec.ondataavailable = (e: BlobEvent) => {
    if (closed) return;
    if (e.data.size > 0) chunks.push(e.data);
    // Also sample here so peakRms is meaningful even if nobody reads level().
    sample();
  };

  const teardown = () => {
    closed = true;
    stopTracks(stream);
    void live.close().catch(() => {});
  };

  try {
    rec.start(1000);
  } catch (e) {
    teardown();
    throw new RecordError('failed', e instanceof Error ? e.message : String(e));
  }

  return {
    level() {
      if (closed) return 0;
      const now = performance.now();
      const target = Math.min(1, sample() * 4);
      smoothed = smoothLevel(smoothed, target, now - lastLevelAt);
      lastLevelAt = now;
      return smoothed;
    },
    elapsedSec() {
      return ((stoppedAt ?? performance.now()) - startedAt) / 1000;
    },
    async snapshot(fromSample: number) {
      if (closed) throw new RecordError('failed', 'Recording already stopped');
      const parts = chunks.slice();
      if (parts.length === 0) return { pcm: new Float32Array(0), endSample: fromSample };
      try {
        const mimeType = rec.mimeType;
        const blob = new Blob(parts, mimeType ? { type: mimeType } : undefined);
        parts.length = 0;
        const { pcm } = await resampleTo16k(blob);
        const from = Math.max(0, Math.min(fromSample, pcm.length));
        return { pcm: new Float32Array(pcm.subarray(from)), endSample: pcm.length };
      } catch (e) {
        throw new RecordError('failed', e instanceof Error ? e.message : String(e));
      }
    },
    async stop() {
      if (closed) throw new RecordError('failed', 'Recording already stopped');
      stoppedAt = performance.now();
      if (rec.state !== 'inactive') {
        // The final dataavailable event fires before stop.
        await new Promise<void>((resolve) => {
          rec.addEventListener('stop', () => resolve(), { once: true });
          rec.stop();
        });
      }
      const mimeType = rec.mimeType;
      const parts = chunks;
      chunks = [];
      teardown();
      if (parts.length === 0) return { pcm: new Float32Array(0), durationSec: 0, peakRms };
      try {
        const blob = new Blob(parts, mimeType ? { type: mimeType } : undefined);
        parts.length = 0;
        const { pcm, durationSec } = await resampleTo16k(blob);
        return { pcm, durationSec, peakRms };
      } catch (e) {
        throw new RecordError('failed', e instanceof Error ? e.message : String(e));
      }
    },
    discard() {
      if (closed) return;
      stoppedAt = performance.now();
      closed = true;
      try {
        if (rec.state !== 'inactive') rec.stop();
      } catch {
        // already stopped
      }
      chunks = [];
      teardown();
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Worker client

export type SpeechEvents = {
  onDownload?: (loaded: number, total: number) => void;
  onLoaded?: () => void;
  onProgress?: (done: number, total: number) => void;
  onPartial?: (text: string) => void;
  /** The language this job uses: detected from the audio, or the one the user picked. */
  onLanguage?: (language: string, detected: boolean) => void;
};

type Waiter<T> = { resolve: (v: T) => void; reject: (e: Error) => void; ev?: SpeechEvents };
type Job = Waiter<Transcript> & { id: number; timer: ReturnType<typeof setTimeout> };

let worker: Worker | null = null;
let seq = 0;
let job: Job | null = null;
let loadWaiters: Waiter<void>[] = [];
let cachedWaiters: Waiter<boolean>[] = [];

function rejectAll(err: Error): void {
  if (job) {
    clearTimeout(job.timer);
    job.reject(err);
    job = null;
  }
  for (const w of loadWaiters) w.reject(err);
  loadWaiters = [];
  // A cache probe never fails loudly; it just answers "not cached".
  for (const w of cachedWaiters) w.resolve(false);
  cachedWaiters = [];
}

function reset(err: Error): void {
  if (worker) {
    worker.terminate();
    worker = null;
  }
  rejectAll(err);
}

function eventTargets(): SpeechEvents[] {
  const out: SpeechEvents[] = [];
  for (const w of loadWaiters) if (w.ev) out.push(w.ev);
  if (job?.ev) out.push(job.ev);
  return out;
}

function onWorkerMessage(e: MessageEvent): void {
  const msg = e.data as FromWorker | null;
  if (!msg || typeof msg !== 'object') return;
  switch (msg.type) {
    case 'download':
      for (const ev of eventTargets()) ev.onDownload?.(msg.loaded, msg.total);
      return;
    case 'loaded': {
      const waiters = loadWaiters;
      loadWaiters = [];
      for (const w of waiters) {
        w.ev?.onLoaded?.();
        w.resolve();
      }
      job?.ev?.onLoaded?.();
      return;
    }
    case 'cached': {
      const waiters = cachedWaiters;
      cachedWaiters = [];
      for (const w of waiters) w.resolve(msg.cached);
      return;
    }
    case 'progress':
      if (job && job.id === msg.id) {
        job.ev?.onProgress?.(msg.done, msg.total);
      }
      return;
    case 'partial':
      if (job && job.id === msg.id) job.ev?.onPartial?.(msg.text);
      return;
    case 'language':
      if (job && job.id === msg.id) job.ev?.onLanguage?.(msg.language, msg.detected);
      return;
    case 'result':
      if (job && job.id === msg.id) {
        const j = job;
        job = null;
        clearTimeout(j.timer);
        j.resolve({ text: msg.text, language: msg.language, task: msg.task });
      }
      return;
    case 'error': {
      if (msg.stage === 'load' && msg.id === null) {
        const waiters = loadWaiters;
        loadWaiters = [];
        for (const w of waiters) w.reject(new Error('download: ' + msg.message));
        return;
      }
      if (job && (msg.id === job.id || msg.id === null)) {
        const j = job;
        job = null;
        clearTimeout(j.timer);
        j.reject(new Error((msg.stage === 'load' ? 'download: ' : 'transcribe: ') + msg.message));
      }
      return;
    }
  }
}

function getWorker(): Worker {
  if (worker) return worker;
  const w = new Worker(new URL('./whisper.worker.ts', import.meta.url), { type: 'module' });
  w.onmessage = onWorkerMessage;
  w.onerror = (e: ErrorEvent) => {
    e.preventDefault();
    reset(new Error('worker: ' + (e.message || 'unknown error')));
  };
  w.onmessageerror = () => reset(new Error('worker: message could not be read'));
  worker = w;
  return w;
}

function send(msg: ToWorker, transfer?: Transferable[]): void {
  const w = getWorker();
  if (transfer) w.postMessage(msg, transfer);
  else w.postMessage(msg);
}

/** Downloads (first time) or loads from the browser cache the speech model. */
export function preloadModel(ev?: SpeechEvents): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    try {
      loadWaiters.push({ resolve, reject, ev });
      send({ type: 'load' });
    } catch (e) {
      loadWaiters = loadWaiters.filter((w) => w.resolve !== resolve);
      reject(new Error('download: ' + (e instanceof Error ? e.message : String(e))));
    }
  });
}

export type TranscribeOptions = {
  /** Whisper language code, or null to detect it. */
  language: string | null;
  /** 'transcribe': text in the spoken language. 'translate': English text. */
  task: SpeechTask;
};

/** One pass of the speech model. `task` is what actually ran ('transcribe' for English speech). */
export type Transcript = { text: string; language: string; task: SpeechTask };

/**
 * Turns 16 kHz mono PCM into text in the spoken language, or into English. The buffer is
 * transferred, so `pcm` is unusable afterwards.
 */
export function transcribe(pcm: Float32Array, opts: TranscribeOptions, ev?: SpeechEvents): Promise<Transcript> {
  if (job) return Promise.reject(new Error('busy'));
  const durationSec = pcm.length / SAMPLE_RATE;
  // A hang guard, not a speed target: one pass of Whisper small on one WASM thread, plus a retry.
  const timeoutMs = Math.max(180_000, durationSec * 8_000);
  const id = ++seq;
  return new Promise<Transcript>((resolve, reject) => {
    const timer = setTimeout(() => {
      if (job?.id !== id) return;
      job = null;
      reject(new Error('timeout'));
      reset(new Error('timeout'));
    }, timeoutMs);
    job = { id, resolve, reject, ev, timer };
    try {
      send({ type: 'transcribe', id, audio: pcm, language: opts.language, task: opts.task }, [pcm.buffer]);
    } catch (e) {
      clearTimeout(timer);
      job = null;
      reject(e instanceof Error ? e : new Error(String(e)));
    }
  });
}

/** Stops a running transcription by terminating the worker. Pending promises reject with Error('cancelled'). */
export function cancelTranscription(): void {
  reset(new Error('cancelled'));
}

/** True when the speech model is already in the browser cache (no download needed). */
export function isModelCached(): Promise<boolean> {
  if (typeof Worker === 'undefined') return Promise.resolve(false);
  return new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => {
      cachedWaiters = cachedWaiters.filter((w) => w !== waiter);
      resolve(false);
    }, 10_000);
    const waiter: Waiter<boolean> = {
      resolve: (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      reject: () => {
        clearTimeout(timer);
        resolve(false);
      },
    };
    cachedWaiters.push(waiter);
    try {
      send({ type: 'cached' });
    } catch {
      cachedWaiters = cachedWaiters.filter((w) => w !== waiter);
      waiter.resolve(false);
    }
  });
}
