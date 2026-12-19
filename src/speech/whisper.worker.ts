// On-device speech-to-text worker (D-03, WS-09).
// The ONLY module that imports @huggingface/transformers (see src/speech/boundary.test.ts).
// Runs open-weight Whisper tiny.en (q8, single-threaded WASM). Audio arrives as a transferred
// 16 kHz mono Float32Array and never leaves this worker. The only network traffic is the one-time
// model download from Deskmind's own origin (/models/<model>/...), cached by the browser. The
// weights are fetched at build from the pinned revision and checked against the sha256 manifest
// (scripts/fetch-whisper.mjs, scripts/whisper-manifest.json), so nothing goes to huggingface.co (D-5).
import { env, ModelRegistry, pipeline, WhisperTextStreamer, type AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers';
// Self-host the ONNX Runtime wasm so nothing is requested from a third-party CDN (Pitfall 2).
import ortWasm from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url';
import ortMjs from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url';
import { windowCount } from './audio.ts';
import { isToWorker, type FromWorker } from './protocol.ts';

// Weights come only from our own origin: transformers requests `${localModelPath}${MODEL}/<file>`.
env.allowRemoteModels = false;
env.allowLocalModels = true;
env.localModelPath = '/models/';
env.backends.onnx.wasm!.wasmPaths = { wasm: ortWasm, mjs: ortMjs };

const TASK = 'automatic-speech-recognition';
const MODEL = 'onnx-community/whisper-tiny.en';
const REVISION = '794207fec2761281fe63a23a94b7e9f53a4efbc1'; // pinned (T-02-16)
// The ASR pipeline for a Whisper model always carries a WhisperTokenizer; the pipeline type is generic.
type WhisperTokenizer = ConstructorParameters<typeof WhisperTextStreamer>[0];

const CHUNK_S = 30;
const STRIDE_S = 5;

const post = (msg: FromWorker) => self.postMessage(msg);
const errMessage = (e: unknown) => (e instanceof Error ? e.message : String(e));

let asr: Promise<AutomaticSpeechRecognitionPipeline> | null = null;

function load(): Promise<AutomaticSpeechRecognitionPipeline> {
  if (asr) return asr;
  const p = pipeline(TASK, MODEL, {
    revision: REVISION,
    dtype: 'q8',
    device: 'wasm',
    progress_callback: (info: unknown) => {
      // v4 aggregates bytes across every model file in 'progress_total' events.
      const i = info as { status?: string; loaded?: number; total?: number };
      if (i.status === 'progress_total' && typeof i.loaded === 'number' && typeof i.total === 'number') {
        post({ type: 'download', loaded: i.loaded, total: i.total });
      }
    },
  }) as Promise<AutomaticSpeechRecognitionPipeline>;
  // A failed download must not stay memoized, or retry would never fetch again (Pitfall 7).
  asr = p.catch((e: unknown) => {
    asr = null;
    throw e;
  });
  return asr;
}

async function transcribe(id: number, audio: Float32Array): Promise<void> {
  let p: AutomaticSpeechRecognitionPipeline;
  try {
    p = await load();
    post({ type: 'loaded' });
  } catch (e) {
    post({ type: 'error', id, stage: 'load', message: errMessage(e) });
    return;
  }
  try {
    const total = windowCount(audio.length);
    let done = 0;
    const streamer = new WhisperTextStreamer(p.tokenizer as WhisperTokenizer, {
      callback_function: (text: string) => post({ type: 'partial', id, text }),
      // end() runs once per 30 s window.
      on_finalize: () => {
        done = Math.min(total, done + 1);
        post({ type: 'progress', id, done, total });
      },
    });
    const out = await p(audio, { chunk_length_s: CHUNK_S, stride_length_s: STRIDE_S, return_timestamps: true, streamer });
    const first = Array.isArray(out) ? out[0] : out;
    const text = typeof first?.text === 'string' ? first.text : '';
    post({ type: 'result', id, text: text.trim() });
  } catch (e) {
    post({ type: 'error', id, stage: 'transcribe', message: errMessage(e) });
  }
}

self.onmessage = async (e: MessageEvent) => {
  const msg: unknown = e.data;
  if (!isToWorker(msg)) {
    post({ type: 'error', id: null, stage: 'transcribe', message: 'invalid request' });
    return;
  }
  if (msg.type === 'load') {
    try {
      await load();
      post({ type: 'loaded' });
    } catch (err) {
      post({ type: 'error', id: null, stage: 'load', message: errMessage(err) });
    }
    return;
  }
  if (msg.type === 'cached') {
    let cached = false;
    try {
      cached = await ModelRegistry.is_pipeline_cached(TASK, MODEL, { revision: REVISION, dtype: 'q8' });
    } catch {
      cached = false;
    }
    post({ type: 'cached', cached });
    return;
  }
  await transcribe(msg.id, msg.audio);
};
