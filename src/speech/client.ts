// Main-thread side of on-device speech-to-text (D-03, WS-09).
// - Recorder: microphone capture with MediaRecorder, a cheap level meter, and resampling to
//   16 kHz mono via OfflineAudioContext. Audio lives only in memory and is dropped on stop/discard.
// - Worker client: the Whisper worker is created lazily on first use and receives the PCM by
//   transfer. Nothing here uploads or stores audio (enforced by src/speech/boundary.test.ts).
import { MAX_RECORD_SEC, SAMPLE_RATE, rms, smoothLevel } from './audio.ts';
import type { SpeechTask } from './languages.ts';
import type { FromWorker, SpeechModel, ToWorker } from './protocol.ts';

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

/** Language probabilities from the small detection model. */
export type Detection = { language: string; probability: number; english: number };

/** One pass of the speech model. `task` is what actually ran ('transcribe' for English speech). */
export type Transcript = { text: string; language: string; task: SpeechTask };

type Waiter<T> = { resolve: (v: T) => void; reject: (e: Error) => void; ev?: SpeechEvents };
type Job = Waiter<unknown> & { id: number; model: SpeechModel; timer: ReturnType<typeof setTimeout> };

let worker: Worker | null = null;
let seq = 0;
let job: Job | null = null;
let loadWaiters: (Waiter<void> & { model: SpeechModel })[] = [];
let cachedWaiters: (Waiter<boolean> & { model: SpeechModel })[] = [];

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

function eventTargets(model: SpeechModel): SpeechEvents[] {
  const out: SpeechEvents[] = [];
  for (const w of loadWaiters) if (w.ev && w.model === model) out.push(w.ev);
  if (job?.ev && job.model === model) out.push(job.ev);
  return out;
}

function settle(id: number, fn: (j: Job) => void): void {
  if (!job || job.id !== id) return;
  const j = job;
  job = null;
  clearTimeout(j.timer);
  fn(j);
}

function onWorkerMessage(e: MessageEvent): void {
  const msg = e.data as FromWorker | null;
  if (!msg || typeof msg !== 'object') return;
  switch (msg.type) {
    case 'download':
      for (const ev of eventTargets(msg.model)) ev.onDownload?.(msg.loaded, msg.total);
      return;
    case 'loaded': {
      const waiters = loadWaiters.filter((w) => w.model === msg.model);
      loadWaiters = loadWaiters.filter((w) => w.model !== msg.model);
      for (const w of waiters) {
        w.ev?.onLoaded?.();
        w.resolve();
      }
      if (job?.model === msg.model) job.ev?.onLoaded?.();
      return;
    }
    case 'cached': {
      const waiters = cachedWaiters.filter((w) => w.model === msg.model);
      cachedWaiters = cachedWaiters.filter((w) => w.model !== msg.model);
      for (const w of waiters) w.resolve(msg.cached);
      return;
    }
    case 'progress':
      if (job && job.id === msg.id) job.ev?.onProgress?.(msg.done, msg.total);
      return;
    case 'partial':
      if (job && job.id === msg.id) job.ev?.onPartial?.(msg.text);
      return;
    case 'language':
      if (job && job.id === msg.id) job.ev?.onLanguage?.(msg.language, msg.detected);
      return;
    case 'detected':
      settle(msg.id, (j) => j.resolve({ language: msg.language, probability: msg.probability, english: msg.english } satisfies Detection));
      return;
    case 'result':
      settle(msg.id, (j) => j.resolve({ text: msg.text, language: msg.language, task: msg.task } satisfies Transcript));
      return;
    case 'error': {
      if (msg.stage === 'load' && msg.id === null) {
        const waiters = loadWaiters.filter((w) => msg.model === null || w.model === msg.model);
        loadWaiters = loadWaiters.filter((w) => !waiters.includes(w));
        for (const w of waiters) w.reject(new Error('download: ' + msg.message));
        return;
      }
      if (job && (msg.id === job.id || msg.id === null)) {
        settle(job.id, (j) => j.reject(new Error((msg.stage === 'load' ? 'download: ' : 'transcribe: ') + msg.message)));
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

/** Downloads (first time) or loads from the browser cache one speech model. Loads may overlap a running job. */
export function preloadModel(model: SpeechModel, ev?: SpeechEvents): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const waiter = { resolve, reject, ev, model };
    try {
      loadWaiters.push(waiter);
      send({ type: 'load', model });
    } catch (e) {
      loadWaiters = loadWaiters.filter((w) => w !== waiter);
      reject(new Error('download: ' + (e instanceof Error ? e.message : String(e))));
    }
  });
}

function runJob<T>(model: SpeechModel, msg: (id: number) => ToWorker, transfer: Transferable[], timeoutMs: number, ev?: SpeechEvents): Promise<T> {
  if (job) return Promise.reject(new Error('busy'));
  const id = ++seq;
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      if (job?.id !== id) return;
      job = null;
      reject(new Error('timeout'));
      reset(new Error('timeout'));
    }, timeoutMs);
    job = { id, model, resolve: resolve as (v: unknown) => void, reject, ev, timer };
    try {
      send(msg(id), transfer);
    } catch (e) {
      clearTimeout(timer);
      job = null;
      reject(e instanceof Error ? e : new Error(String(e)));
    }
  });
}

/**
 * Language probabilities for the first 30 s of `pcm` from the small detection model
 * (multilingual Whisper tiny). The buffer is transferred.
 */
export function detectLanguage(pcm: Float32Array, ev?: SpeechEvents): Promise<Detection> {
  return runJob<Detection>('detect', (id) => ({ type: 'detect', id, audio: pcm }), [pcm.buffer], 120_000, ev);
}

export type TranscribeOptions = {
  /** 'english': fast tiny.en. 'multilingual': Whisper small, for any language. */
  model: 'english' | 'multilingual';
  /** Whisper language code, or null to let small detect it. Ignored by 'english'. */
  language: string | null;
  /** 'transcribe': text in the spoken language. 'translate': English text. */
  task: SpeechTask;
};

/**
 * Turns 16 kHz mono PCM into text in the spoken language, or into English. The buffer is
 * transferred, so `pcm` is unusable afterwards.
 */
export function transcribe(pcm: Float32Array, opts: TranscribeOptions, ev?: SpeechEvents): Promise<Transcript> {
  const durationSec = pcm.length / SAMPLE_RATE;
  // A hang guard, not a speed target: one pass on one WASM thread, plus a retry, plus a first download.
  const timeoutMs = Math.max(180_000, durationSec * (opts.model === 'english' ? 4_000 : 8_000));
  return runJob<Transcript>(
    opts.model,
    (id) => ({ type: 'transcribe', id, audio: pcm, model: opts.model, language: opts.language, task: opts.task }),
    [pcm.buffer],
    timeoutMs,
    ev,
  );
}

/** Stops a running transcription by terminating the worker. Pending promises reject with Error('cancelled'). */
export function cancelTranscription(): void {
  reset(new Error('cancelled'));
}

/** True when a speech model is already in the browser cache (no download needed). */
export function isModelCached(model: SpeechModel): Promise<boolean> {
  if (typeof Worker === 'undefined') return Promise.resolve(false);
  return new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => {
      cachedWaiters = cachedWaiters.filter((w) => w !== waiter);
      resolve(false);
    }, 10_000);
    const waiter: Waiter<boolean> & { model: SpeechModel } = {
      model,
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
      send({ type: 'cached', model });
    } catch {
      cachedWaiters = cachedWaiters.filter((w) => w !== waiter);
      waiter.resolve(false);
    }
  });
}
