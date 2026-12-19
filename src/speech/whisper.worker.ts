// On-device speech-to-text worker (D-03, WS-09).
// The ONLY module that imports @huggingface/transformers (see src/speech/boundary.test.ts).
// Audio arrives as a transferred 16 kHz mono Float32Array and never leaves this worker. The only
// network traffic is the one-time model download from Deskmind's own origin (/models/<model>/...),
// cached by the browser. The weights are fetched at build from pinned revisions and checked against
// the sha256 manifest (scripts/fetch-whisper.mjs, scripts/whisper-manifest.json), so nothing goes
// to huggingface.co (D-5). All models run q8 on single-threaded WASM.
// Three models, loaded on demand (protocol.ts SpeechModel):
// - 'english' whisper-tiny.en: the fast default for English (kept because multilingual tiny lost a
//   task and the decision in the English smoke).
// - 'detect' whisper-tiny: one encoder pass plus one decoder step per slice, to tell English from
//   other languages.
// - 'multilingual' whisper-small: loaded only once non-English speech is heard. 'transcribe'
//   writes what was said in that language, 'translate' writes it in English.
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
import { isToWorker, type FromWorker, type SpeechModel } from './protocol.ts';

// Weights come only from our own origin: transformers requests `${localModelPath}${model}/<file>`.
env.allowRemoteModels = false;
env.allowLocalModels = true;
env.localModelPath = '/models/';
env.backends.onnx.wasm!.wasmPaths = { wasm: ortWasm, mjs: ortMjs };

const TASK = 'automatic-speech-recognition';
/** Pinned revisions (T-02-16); scripts/whisper-manifest.test.ts checks they match the manifest. */
const MODELS: Record<SpeechModel, { id: string; revision: string }> = {
  english: { id: 'onnx-community/whisper-tiny.en', revision: '794207fec2761281fe63a23a94b7e9f53a4efbc1' },
  detect: { id: 'onnx-community/whisper-tiny', revision: 'ff4177021cc41f7db950912b73ea4fdf7d01d8e7' },
  multilingual: { id: 'onnx-community/whisper-small', revision: '36050c46d777d46dc4b5f43f6d90574fc38f8732' },
};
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

const pipes = new Map<SpeechModel, Promise<AutomaticSpeechRecognitionPipeline>>();

function load(model: SpeechModel): Promise<AutomaticSpeechRecognitionPipeline> {
  const existing = pipes.get(model);
  if (existing) return existing;
  const { id, revision } = MODELS[model];
  const p = pipeline(TASK, id, {
    revision,
    dtype: 'q8',
    device: 'wasm',
    progress_callback: (info: unknown) => {
      // v4 aggregates bytes across every model file in 'progress_total' events.
      const i = info as { status?: string; loaded?: number; total?: number };
      if (i.status === 'progress_total' && typeof i.loaded === 'number' && typeof i.total === 'number') {
        post({ type: 'download', model, loaded: i.loaded, total: i.total });
      }
    },
  }) as Promise<AutomaticSpeechRecognitionPipeline>;
  // A failed download must not stay memoized, or retry would never fetch again (Pitfall 7).
  const memo = p.catch((e: unknown) => {
    pipes.delete(model);
    throw e;
  });
  pipes.set(model, memo);
  return memo;
}

/** Language probabilities for the opening 30 s: softmax over Whisper's language tokens after <|startoftranscript|>. */
async function languageScores(
  p: AutomaticSpeechRecognitionPipeline,
  audio: Float32Array,
): Promise<{ language: string; probability: number; english: number }> {
  const config = p.model.generation_config as unknown as { decoder_start_token_id: number; lang_to_id: Record<string, number> };
  const { input_features } = (await p.processor(audio.subarray(0, CHUNK_S * SAMPLE_RATE))) as { input_features: Tensor };
  const start = new Tensor('int64', BigInt64Array.from([BigInt(config.decoder_start_token_id)]), [1, 1]);
  const out = (await p.model({ input_features, decoder_input_ids: start })) as { logits: Tensor };
  const logits = out.logits.data as Float32Array;
  const vocab = out.logits.dims[out.logits.dims.length - 1];
  const offset = logits.length - vocab;
  const scores: [string, number][] = [];
  for (const [token, tokenId] of Object.entries(config.lang_to_id)) {
    const code = token.slice(2, -2); // '<|hi|>' → 'hi'
    if (isWhisperLanguage(code)) scores.push([code, logits[offset + tokenId]]);
  }
  const max = Math.max(...scores.map((s) => s[1]));
  let sum = 0;
  for (const s of scores) sum += Math.exp(s[1] - max);
  let best = 'en';
  let bestP = 0;
  let english = 0;
  for (const [code, v] of scores) {
    const prob = Math.exp(v - max) / sum;
    if (code === 'en') english = prob;
    if (prob > bestP) {
      bestP = prob;
      best = code;
    }
  }
  return { language: best, probability: bestP, english };
}

async function detect(id: number, audio: Float32Array): Promise<void> {
  let p: AutomaticSpeechRecognitionPipeline;
  try {
    p = await load('detect');
    post({ type: 'loaded', model: 'detect' });
  } catch (e) {
    post({ type: 'error', id, model: 'detect', stage: 'load', message: errMessage(e) });
    return;
  }
  try {
    post({ type: 'detected', id, ...(await languageScores(p, audio)) });
  } catch (e) {
    post({ type: 'error', id, model: 'detect', stage: 'transcribe', message: errMessage(e) });
  }
}

async function transcribe(
  id: number,
  audio: Float32Array,
  model: 'english' | 'multilingual',
  picked: string | null,
  requested: SpeechTask,
): Promise<void> {
  let p: AutomaticSpeechRecognitionPipeline;
  try {
    p = await load(model);
    post({ type: 'loaded', model });
  } catch (e) {
    post({ type: 'error', id, model, stage: 'load', message: errMessage(e) });
    return;
  }
  try {
    const english = model === 'english';
    // tiny.en is English-only and rejects language/task options.
    const language = english ? 'en' : (picked ?? (await languageScores(p, audio)).language);
    post({ type: 'language', id, language, detected: !english && picked === null });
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
        ...(english ? {} : { language, task }),
        ...(penalty ? { repetition_penalty: penalty } : {}),
        streamer,
      });
      const first = Array.isArray(out) ? out[0] : out;
      return typeof first?.text === 'string' ? first.text : '';
    };
    let text = await run(undefined, true);
    if (!english && looksLooped(text)) {
      const again = await run(REPETITION_PENALTY, false);
      if (!looksLooped(again) || collapseRepeats(again).length > collapseRepeats(text).length) text = again;
    }
    // A single window that came back nearly empty: decode it once more without timestamps, which
    // cannot skip ahead. Longer audio keeps the timestamped, chunked result.
    const seconds = audio.length / SAMPLE_RATE;
    if (!english && seconds <= CHUNK_S && looksTruncated(collapseRepeats(text), seconds)) {
      const again = await run(undefined, false, false);
      if (collapseRepeats(again).trim().length > collapseRepeats(text).trim().length) text = again;
    }
    post({ type: 'result', id, text: (english ? text : collapseRepeats(text)).trim(), language, task });
  } catch (e) {
    post({ type: 'error', id, model, stage: 'transcribe', message: errMessage(e) });
  }
}

self.onmessage = async (e: MessageEvent) => {
  const msg: unknown = e.data;
  if (!isToWorker(msg)) {
    post({ type: 'error', id: null, model: null, stage: 'transcribe', message: 'invalid request' });
    return;
  }
  switch (msg.type) {
    case 'load':
      try {
        await load(msg.model);
        post({ type: 'loaded', model: msg.model });
      } catch (err) {
        post({ type: 'error', id: null, model: msg.model, stage: 'load', message: errMessage(err) });
      }
      return;
    case 'cached': {
      let cached = false;
      try {
        const { id, revision } = MODELS[msg.model];
        cached = await ModelRegistry.is_pipeline_cached(TASK, id, { revision, dtype: 'q8' });
      } catch {
        cached = false;
      }
      post({ type: 'cached', model: msg.model, cached });
      return;
    }
    case 'detect':
      await detect(msg.id, msg.audio);
      return;
    case 'transcribe':
      await transcribe(msg.id, msg.audio, msg.model, msg.language, msg.task);
  }
};
