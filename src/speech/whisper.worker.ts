// On-device speech-to-text worker (D-03, WS-09).
// The ONLY module that imports @huggingface/transformers (see src/speech/boundary.test.ts).
// Audio arrives as a transferred 16 kHz mono Float32Array and never leaves this worker. The only
// network traffic is the one-time model download from Deskmind's own origin (/models/<model>/...),
// cached by the browser. The weights are fetched at build from pinned revisions and checked against
// the sha256 manifest (scripts/fetch-whisper.mjs, scripts/whisper-manifest.json), so nothing goes
// to huggingface.co (D-5). Models load on demand (protocol.ts SpeechModel):
// - 'english' whisper-tiny.en: the fast default for English.
// - 'detect' whisper-tiny: one encoder pass plus one decoder step, to tell languages apart.
// - 'hinglish' Whisper-Hindi2Hinglish-Swift: Hindi and Hinglish, written in Latin letters.
// - 'multilingual' whisper-small: any other language, transcribed and translated to English.
// The encoder is most of the work and always reads a 30 s window, so it runs on WebGPU where the
// browser has it (Swift: 2000 ms down to 50 ms per piece on an M5) and on one WASM thread elsewhere. The
// decoder is the same q8 file on WASM in both cases. Threaded WASM would need COOP/COEP headers,
// which Amplify Gen 3 cannot send for a static site.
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
import { SAMPLE_RATE, longestPause, windowCount } from './audio.ts';
import { HINGLISH, collapseRepeats, effectiveTask, fullerText, isWhisperLanguage, looksLooped, looksThin, looksTruncated, type SpeechTask } from './languages.ts';
import { isToWorker, type FromWorker, type SpeechDevice, type SpeechModel, type TranscribeModel } from './protocol.ts';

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
  // Assembled by scripts/fetch-whisper.mjs from two ONNX exports of Oriserve/Whisper-Hindi2Hinglish-Swift.
  hinglish: { id: 'deskmind/whisper-hinglish', revision: '5f3742e111fdb0ee9f6d5356e325a47bd7783b98' },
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

/** Encoder file per model on WebGPU. Accuracy matches q8 on our human test sets (README, Speech accuracy). */
const GPU_ENCODER: Record<SpeechModel, 'fp16' | 'q4'> = { english: 'fp16', detect: 'fp16', hinglish: 'fp16', multilingual: 'q4' };

type Adapter = { features: { has(name: string): boolean }; isFallbackAdapter?: boolean; info?: { isFallbackAdapter?: boolean } };
let gpu: Promise<boolean> | null = null;
/** WebGPU with 16-bit floats, on real hardware. Software adapters are slower than WASM. */
function gpuUsable(): Promise<boolean> {
  gpu ??= (async () => {
    try {
      const api = (navigator as unknown as { gpu?: { requestAdapter(): Promise<Adapter | null> } }).gpu;
      const adapter = await api?.requestAdapter();
      return !!adapter && adapter.features.has('shader-f16') && !(adapter.isFallbackAdapter ?? adapter.info?.isFallbackAdapter);
    } catch {
      return false;
    }
  })();
  return gpu;
}
const devices = new Map<SpeechModel, SpeechDevice>();
const loaded = (model: SpeechModel): FromWorker => ({ type: 'loaded', model, device: devices.get(model) ?? 'wasm' });

function backend(model: SpeechModel, device: SpeechDevice) {
  return device === 'webgpu'
    ? ({ dtype: { encoder_model: GPU_ENCODER[model], decoder_model_merged: 'q8' }, device: { encoder_model: 'webgpu', decoder_model_merged: 'wasm' } } as const)
    : ({ dtype: 'q8', device: 'wasm' } as const);
}

const pipes = new Map<SpeechModel, Promise<AutomaticSpeechRecognitionPipeline>>();

function load(model: SpeechModel): Promise<AutomaticSpeechRecognitionPipeline> {
  const existing = pipes.get(model);
  if (existing) return existing;
  const { id, revision } = MODELS[model];
  const create = async (device: SpeechDevice): Promise<AutomaticSpeechRecognitionPipeline> => {
    const pipe = (await pipeline(TASK, id, {
      revision,
      ...backend(model, device),
      progress_callback: (info: unknown) => {
        // v4 aggregates bytes across every model file in 'progress_total' events.
        const i = info as { status?: string; loaded?: number; total?: number };
        if (i.status === 'progress_total' && typeof i.loaded === 'number' && typeof i.total === 'number') {
          post({ type: 'download', model, loaded: i.loaded, total: i.total });
        }
      },
    })) as AutomaticSpeechRecognitionPipeline;
    // Compiles the shaders now, not on the first sentence.
    if (device === 'webgpu') await warmUp(pipe);
    devices.set(model, device);
    return pipe;
  };
  const p = (async () => {
    if (!(await gpuUsable())) return create('wasm');
    try {
      return await create('webgpu');
    } catch (e) {
      // A driver that cannot run the encoder: use WASM for every model from here on.
      console.warn('Speech: WebGPU failed, using WebAssembly.', errMessage(e));
      gpu = Promise.resolve(false);
      return create('wasm');
    }
  })();
  // A failed download must not stay memoized, or retry would never fetch again (Pitfall 7).
  const memo = p.catch((e: unknown) => {
    pipes.delete(model);
    throw e;
  });
  pipes.set(model, memo);
  return memo;
}

async function warmUp(p: AutomaticSpeechRecognitionPipeline): Promise<void> {
  const config = p.model.generation_config as unknown as { decoder_start_token_id: number };
  const { input_features } = (await p.processor(new Float32Array(SAMPLE_RATE))) as { input_features: Tensor };
  const start = new Tensor('int64', BigInt64Array.from([BigInt(config.decoder_start_token_id)]), [1, 1]);
  await p.model({ input_features, decoder_input_ids: start });
}

/** Language probabilities for the opening 30 s: softmax over Whisper's language tokens after <|startoftranscript|>. */
async function languageScores(p: AutomaticSpeechRecognitionPipeline, audio: Float32Array): Promise<Record<string, number>> {
  const config = p.model.generation_config as unknown as { decoder_start_token_id: number; lang_to_id: Record<string, number> };
  const { input_features } = (await p.processor(audio.subarray(0, CHUNK_S * SAMPLE_RATE))) as { input_features: Tensor };
  const start = new Tensor('int64', BigInt64Array.from([BigInt(config.decoder_start_token_id)]), [1, 1]);
  const out = (await p.model({ input_features, decoder_input_ids: start })) as { logits: Tensor };
  const logits = out.logits.data as Float32Array;
  const vocab = out.logits.dims[out.logits.dims.length - 1];
  const offset = logits.length - vocab;
  const raw: [string, number][] = [];
  for (const [token, tokenId] of Object.entries(config.lang_to_id)) {
    const code = token.slice(2, -2); // '<|hi|>' → 'hi'
    if (isWhisperLanguage(code)) raw.push([code, logits[offset + tokenId]]);
  }
  const max = Math.max(...raw.map((s) => s[1]));
  const sum = raw.reduce((t, s) => t + Math.exp(s[1] - max), 0);
  return Object.fromEntries(raw.map(([code, v]) => [code, Math.exp(v - max) / sum]));
}

const topLanguage = (scores: Record<string, number>) => Object.entries(scores).reduce((a, b) => (b[1] > a[1] ? b : a), ['en', 0])[0];

async function detect(id: number, audio: Float32Array): Promise<void> {
  let p: AutomaticSpeechRecognitionPipeline;
  try {
    p = await load('detect');
    post(loaded('detect'));
  } catch (e) {
    post({ type: 'error', id, model: 'detect', stage: 'load', message: errMessage(e) });
    return;
  }
  try {
    post({ type: 'detected', id, scores: await languageScores(p, audio) });
  } catch (e) {
    post({ type: 'error', id, model: 'detect', stage: 'transcribe', message: errMessage(e) });
  }
}

async function transcribe(
  id: number,
  audio: Float32Array,
  model: TranscribeModel,
  picked: string | null,
  requested: SpeechTask,
): Promise<void> {
  let p: AutomaticSpeechRecognitionPipeline;
  try {
    p = await load(model);
    post(loaded(model));
  } catch (e) {
    post({ type: 'error', id, model, stage: 'load', message: errMessage(e) });
    return;
  }
  try {
    const english = model === 'english';
    // tiny.en is English-only and rejects language/task options.
    // Swift is asked for 'en' because it writes Latin letters; what it hears is Hindi, English or both.
    const own = english || model === 'hinglish';
    const language = own ? 'en' : (picked ?? topLanguage(await languageScores(p, audio)));
    const reported = model === 'hinglish' ? HINGLISH : language;
    post({ type: 'language', id, language: reported, detected: !own && picked === null });
    const task = own ? 'transcribe' : effectiveTask(language, requested);
    const short = audio.length <= CHUNK_S * SAMPLE_RATE;
    const total = windowCount(audio.length);
    let done = 0;
    const run = async (penalty: number | undefined, counts: boolean, timestamps = true, sound = audio): Promise<string> => {
      const streamer = new WhisperTextStreamer(p.tokenizer as WhisperTokenizer, {
        callback_function: (text: string) => post({ type: 'partial', id, text }),
        // end() runs once per 30 s window.
        on_finalize: () => {
          if (!counts) return;
          done = Math.min(total, done + 1);
          post({ type: 'progress', id, done, total });
        },
      });
      const pass = p(sound, {
        ...(short ? {} : { chunk_length_s: CHUNK_S, stride_length_s: STRIDE_S }),
        ...(timestamps ? { return_timestamps: true } : { return_timestamps: false }),
        ...(english ? {} : { language, task }),
        ...(penalty ? { repetition_penalty: penalty } : {}),
        streamer,
      });
      // transformers.js throws when the model writes no words at all: that is an empty piece, not a failure.
      const out = await pass.catch((e: unknown) => {
        if (/non-empty array of integers/.test(errMessage(e))) return { text: '' };
        throw e;
      });
      const first = Array.isArray(out) ? out[0] : out;
      return typeof first?.text === 'string' ? first.text : '';
    };
    // Small skips ahead when it may write timestamps, and one window does not need them.
    let text = await run(undefined, true, model !== 'multilingual' || !short);
    if (!english && looksLooped(text)) {
      const again = await run(REPETITION_PENALTY, false, model !== 'multilingual' || !short);
      if (!looksLooped(again) || collapseRepeats(again).length > collapseRepeats(text).length) text = again;
    }
    // A single window that came back nearly empty: decode it once more without timestamps, which
    // cannot skip ahead. Longer audio keeps the timestamped, chunked result.
    const seconds = audio.length / SAMPLE_RATE;
    if (model === 'hinglish' && short && looksTruncated(collapseRepeats(text), seconds)) {
      const again = await run(undefined, false, false);
      if (collapseRepeats(again).trim().length > collapseRepeats(text).trim().length) text = again;
    }
    // The English model can end at a pause and drop the sentence after it: hear both sides alone.
    const pause = english && short && looksThin(text, seconds) ? longestPause(audio) : null;
    if (pause !== null) {
      const sides = [await run(undefined, false, true, audio.slice(0, pause)), await run(undefined, false, true, audio.slice(pause))];
      text = fullerText(text, sides.map((s) => s.trim()).filter(Boolean).join(' '));
    }
    post({ type: 'result', id, text: (english ? text : collapseRepeats(text)).trim(), language: reported, task });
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
        post(loaded(msg.model));
      } catch (err) {
        post({ type: 'error', id: null, model: msg.model, stage: 'load', message: errMessage(err) });
      }
      return;
    case 'cached': {
      let cached = false;
      try {
        const { id, revision } = MODELS[msg.model];
        cached = await ModelRegistry.is_pipeline_cached(TASK, id, { revision, ...backend(msg.model, (await gpuUsable()) ? 'webgpu' : 'wasm') });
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
