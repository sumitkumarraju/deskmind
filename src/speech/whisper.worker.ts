// On-device speech-to-text worker (D-03, WS-09).
// The ONLY module that imports @huggingface/transformers (see src/speech/boundary.test.ts).
// Runs open-weight multilingual Whisper small (q8, single-threaded WASM). Audio arrives as a
// transferred 16 kHz mono Float32Array and never leaves this worker. The only network traffic is
// the one-time model download from Deskmind's own origin (/models/<model>/...), cached by the
// browser. The weights are fetched at build from the pinned revision and checked against the
// sha256 manifest (scripts/fetch-whisper.mjs, scripts/whisper-manifest.json), so nothing goes to
// huggingface.co (D-5).
// Languages: Whisper detects the spoken language from the first 30 s (one encoder pass plus one
// decoder step) unless the caller picked one, then runs one pass: 'transcribe' writes what was
// said in that language, 'translate' writes it in English for the English-only extraction engine.
import {
  env,
  ModelRegistry,
  pipeline,
  Tensor,
  WhisperTextStreamer,
  type AutomaticSpeechRecognitionPipeline,
} from '@huggingface/transformers';
// Self-host the ONNX Runtime wasm so nothing is requested from a third-party CDN (Pitfall 2).
import ortWasm from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url';
import ortMjs from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url';
import { SAMPLE_RATE, windowCount } from './audio.ts';
import { collapseRepeats, effectiveTask, isWhisperLanguage, looksLooped, looksTruncated, type SpeechTask } from './languages.ts';
import { isToWorker, type FromWorker } from './protocol.ts';

// Weights come only from our own origin: transformers requests `${localModelPath}${MODEL}/<file>`.
env.allowRemoteModels = false;
env.allowLocalModels = true;
env.localModelPath = '/models/';
env.backends.onnx.wasm!.wasmPaths = { wasm: ortWasm, mjs: ortMjs };

const TASK = 'automatic-speech-recognition';
const MODEL = 'onnx-community/whisper-small';
const REVISION = '36050c46d777d46dc4b5f43f6d90574fc38f8732'; // pinned (T-02-16)
// The ASR pipeline for a Whisper model always carries a WhisperTokenizer; the pipeline type is generic.
type WhisperTokenizer = ConstructorParameters<typeof WhisperTextStreamer>[0];

const CHUNK_S = 30;
const STRIDE_S = 5;
/**
 * Whisper small sometimes loops on a syllable in Indic transcripts ("अगर अगर अगर …"). Only then
 * is the pass run again with a mild repetition penalty: always applying it strips repeated
 * punctuation, and the extraction engine needs the full stops. collapseRepeats() is the safety
 * net for what remains.
 */
const REPETITION_PENALTY = 1.15;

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

/** The language Whisper would name first for the opening 30 s: argmax over its language tokens. */
async function detectLanguage(p: AutomaticSpeechRecognitionPipeline, audio: Float32Array): Promise<string> {
  const config = p.model.generation_config as unknown as { decoder_start_token_id: number; lang_to_id: Record<string, number> };
  const { input_features } = (await p.processor(audio.subarray(0, CHUNK_S * SAMPLE_RATE))) as { input_features: Tensor };
  const start = new Tensor('int64', BigInt64Array.from([BigInt(config.decoder_start_token_id)]), [1, 1]);
  const out = (await p.model({ input_features, decoder_input_ids: start })) as { logits: Tensor };
  const logits = out.logits.data as Float32Array;
  const vocab = out.logits.dims[out.logits.dims.length - 1];
  const offset = logits.length - vocab;
  let best = 'en';
  let bestScore = -Infinity;
  for (const [token, id] of Object.entries(config.lang_to_id)) {
    const code = token.slice(2, -2); // '<|hi|>' → 'hi'
    if (!isWhisperLanguage(code)) continue;
    const score = logits[offset + id];
    if (score > bestScore) {
      bestScore = score;
      best = code;
    }
  }
  return best;
}

async function transcribe(id: number, audio: Float32Array, picked: string | null, requested: SpeechTask): Promise<void> {
  let p: AutomaticSpeechRecognitionPipeline;
  try {
    p = await load();
    post({ type: 'loaded' });
  } catch (e) {
    post({ type: 'error', id, stage: 'load', message: errMessage(e) });
    return;
  }
  try {
    const language = picked ?? (await detectLanguage(p, audio));
    post({ type: 'language', id, language, detected: picked === null });
    const task = effectiveTask(language, requested);
    const total = windowCount(audio.length);
    let done = 0;
    const run = async (penalty: number | undefined, counts: boolean, timestamps = true): Promise<string> => {
      const streamer = new WhisperTextStreamer(p.tokenizer as WhisperTokenizer, {
        callback_function: (text: string) => post({ type: 'partial', id, text }),
        // end() runs once per 30 s window.
        on_finalize: () => {
          if (!counts) return;
          done = Math.min(total, done + 1);
          post({ type: 'progress', id, done, total });
        },
      });
      const out = await p(audio, {
        chunk_length_s: CHUNK_S,
        stride_length_s: STRIDE_S,
        ...(timestamps ? { return_timestamps: true } : { return_timestamps: false }),
        language,
        task,
        ...(penalty ? { repetition_penalty: penalty } : {}),
        streamer,
      });
      const first = Array.isArray(out) ? out[0] : out;
      return typeof first?.text === 'string' ? first.text : '';
    };
    let text = await run(undefined, true);
    if (looksLooped(text)) {
      const again = await run(REPETITION_PENALTY, false);
      if (!looksLooped(again) || collapseRepeats(again).length > collapseRepeats(text).length) text = again;
    }
    // A single window that came back nearly empty: decode it once more without timestamps, which
    // cannot skip ahead. Longer audio keeps the timestamped, chunked result.
    const seconds = audio.length / SAMPLE_RATE;
    if (seconds <= CHUNK_S && looksTruncated(collapseRepeats(text), seconds)) {
      const again = await run(undefined, false, false);
      if (collapseRepeats(again).trim().length > collapseRepeats(text).trim().length) text = again;
    }
    post({ type: 'result', id, text: collapseRepeats(text).trim(), language, task });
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
  await transcribe(msg.id, msg.audio, msg.language, msg.task);
};
