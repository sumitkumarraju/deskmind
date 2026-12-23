// Main-thread side of on-device speech-to-text (D-03, WS-09).
// - Recorder: microphone samples straight from an AudioWorklet as 16 kHz mono, so nothing is
//   encoded, decoded or resampled again, and Stop is instant however long the recording is.
//   Audio lives only in memory and is dropped on stop/discard.
// - Worker client: the Whisper worker is created lazily on first use and receives the PCM by
//   transfer. Nothing here uploads or stores audio (enforced by src/speech/boundary.test.ts).
import { recordingContext } from '../lib/recordingContext.ts';
import { dropBefore, joinFrom } from '../lib/call/mix.ts';
import tapUrl from '../lib/call/tap.worklet.ts?worker&url';
import { MAX_RECORD_SEC, SAMPLE_RATE, createDownsampler, rms, smoothLevel } from './audio.ts';
import type { LanguageScores, SpeechTask } from './languages.ts';
import type { FromWorker, SpeechDevice, SpeechModel, ToWorker, TranscribeModel } from './protocol.ts';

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
  /** Stops capture and returns the audio not handed over yet. `startSample` is its position in the recording. */
  stop(): Promise<{ pcm: Float32Array; durationSec: number; peakRms: number; startSample: number }>;
  /** Stops capture and throws the audio away. */
  discard(): void;
  /** Smoothed 0..1 input level. Cheap; read it inside your own requestAnimationFrame loop. */
  level(): number;
  elapsedSec(): number;
  /** The 16 kHz mono samples from `fromSample` on, plus the total to pass next time. Earlier audio is let go. */
  snapshot(fromSample: number): Promise<{ pcm: Float32Array; endSample: number }>;
};

export function recordingSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    !!navigator.mediaDevices &&
    typeof navigator.mediaDevices.getUserMedia === 'function' &&
    typeof AudioContext !== 'undefined' &&
    typeof AudioWorkletNode !== 'undefined' &&
    typeof Worker !== 'undefined' &&
    typeof WebAssembly !== 'undefined'
  );
}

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

/** Connects the microphone to the tap at 16 kHz, or at the device rate where the browser insists on it (Firefox). */
async function openTap(stream: MediaStream): Promise<{ ctx: AudioContext; tap: AudioWorkletNode }> {
  const connect = async (ctx: AudioContext) => {
    try {
      const source = ctx.createMediaStreamSource(stream);
      await ctx.audioWorklet.addModule(tapUrl);
      const tap = new AudioWorkletNode(ctx, 'deskmind-tap', { numberOfInputs: 1, numberOfOutputs: 0 });
      source.connect(tap);
      if (ctx.state !== 'running') await ctx.resume();
      return { ctx, tap };
    } catch (e) {
      void ctx.close().catch(() => {});
      throw e;
    }
  };
  try {
    return await connect(recordingContext({ sampleRate: SAMPLE_RATE }));
  } catch {
    return connect(recordingContext());
  }
}

export async function startRecording(): Promise<Recorder> {
  if (!recordingSupported()) throw new RecordError('unsupported', 'Recording is not supported in this browser');

  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
  } catch (e) {
    throw mapMediaError(e);
  }

  let ctx: AudioContext;
  let tap: AudioWorkletNode;
  try {
    ({ ctx, tap } = await openTap(stream));
  } catch (e) {
    stopTracks(stream);
    throw new RecordError('failed', e instanceof Error ? e.message : String(e));
  }

  // In-memory only; dropped as soon as the audio has been handed over or discarded.
  let blocks: Float32Array[] = [];
  let base = 0;
  let total = 0;
  let peakRms = 0;
  let target = 0;
  let smoothed = 0;
  let lastLevelAt = performance.now();
  let closed = false;
  let onBlock: (() => void) | null = null;
  const toSpeechRate = createDownsampler(ctx.sampleRate);

  tap.port.onmessage = (e: MessageEvent<Float32Array>) => {
    if (closed) return;
    const block = toSpeechRate(e.data);
    if (total < MAX_RECORD_SEC * SAMPLE_RATE && block.length > 0) {
      blocks.push(block);
      total += block.length;
    }
    const r = rms(block);
    if (r > peakRms) peakRms = r;
    target = Math.min(1, r * 4);
    onBlock?.();
  };

  const teardown = () => {
    closed = true;
    stopTracks(stream);
    void ctx.close().catch(() => {});
  };

  return {
    level() {
      if (closed) return 0;
      const now = performance.now();
      smoothed = smoothLevel(smoothed, target, now - lastLevelAt);
      lastLevelAt = now;
      return smoothed;
    },
    elapsedSec: () => total / SAMPLE_RATE,
    async snapshot(fromSample: number) {
      if (closed) throw new RecordError('failed', 'Recording already stopped');
      base = dropBefore(blocks, base, fromSample);
      return { pcm: joinFrom(blocks, total, fromSample, base), endSample: total };
    },
    async stop() {
      if (closed) throw new RecordError('failed', 'Recording already stopped');
      // The tap posts every 0.1 s: wait for the block being filled, so the last word is not clipped.
      await Promise.race([new Promise<void>((resolve) => (onBlock = resolve)), new Promise((resolve) => setTimeout(resolve, 200))]);
      if (closed) throw new RecordError('failed', 'Recording already stopped');
      teardown();
      const pcm = joinFrom(blocks, total, base, base);
      blocks = [];
      return { pcm, durationSec: total / SAMPLE_RATE, peakRms, startSample: base };
    },
    discard() {
      if (closed) return;
      teardown();
      blocks = [];
      total = 0;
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

/** One pass of the speech model. `task` is what actually ran ('transcribe' for English speech). */
export type Transcript = { text: string; language: string; task: SpeechTask };

/** Where each loaded model runs, as reported by the worker. */
const devices = new Map<SpeechModel, SpeechDevice>();
export const deviceOf = (model: SpeechModel): SpeechDevice | null => devices.get(model) ?? null;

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

/** Jobs run one at a time, in order; a reset drops the ones still waiting. */
let tail: Promise<unknown> = Promise.resolve();
let epoch = 0;

function reset(err: Error): void {
  epoch++;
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
      devices.set(msg.model, msg.device);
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
      settle(msg.id, (j) => j.resolve(msg.scores));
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
  const mine = epoch;
  const start = () => {
    if (mine !== epoch) return Promise.reject(new Error('cancelled'));
    return startJob<T>(model, msg, transfer, timeoutMs, ev);
  };
  const next = tail.then(start, start);
  tail = next.catch(() => {});
  return next;
}

function startJob<T>(model: SpeechModel, msg: (id: number) => ToWorker, transfer: Transferable[], timeoutMs: number, ev?: SpeechEvents): Promise<T> {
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
export function detectLanguage(pcm: Float32Array, ev?: SpeechEvents): Promise<LanguageScores> {
  return runJob<LanguageScores>('detect', (id) => ({ type: 'detect', id, audio: pcm }), [pcm.buffer], 120_000, ev);
}

export type TranscribeOptions = {
  model: TranscribeModel;
  /** Whisper language code, or null to let small detect it. Ignored by the other models. */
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
  const timeoutMs = Math.max(180_000, durationSec * (opts.model === 'multilingual' ? 8_000 : 4_000));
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
