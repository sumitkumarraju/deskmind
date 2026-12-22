// Messages between the main thread and the speech worker. Pure types and validators.
import { isWhisperLanguage, type LanguageScores, type SpeechTask } from './languages.ts';

/**
 * The Whisper models the worker can load (pinned in scripts/whisper-manifest.json):
 * - 'english': whisper-tiny.en, the fast default for English speech.
 * - 'detect': multilingual whisper-tiny, used only to tell English from other languages.
 * - 'hinglish': whisper-base fine-tuned by Oriserve to write Hindi and Hinglish in Latin letters.
 * - 'multilingual': whisper-small, loaded only once another language is heard.
 */
export type SpeechModel = 'english' | 'detect' | 'hinglish' | 'multilingual';
export type TranscribeModel = Exclude<SpeechModel, 'detect'>;
/** Where a model's encoder runs. The decoder always runs on WebAssembly. */
export type SpeechDevice = 'webgpu' | 'wasm';

export function isSpeechModel(x: unknown): x is SpeechModel {
  return x === 'english' || x === 'detect' || x === 'hinglish' || x === 'multilingual';
}

export type ToWorker =
  | { type: 'load'; model: SpeechModel }
  | { type: 'cached'; model: SpeechModel }
  | { type: 'detect'; id: number; audio: Float32Array }
  | {
      type: 'transcribe';
      id: number;
      audio: Float32Array;
      model: TranscribeModel;
      /** Whisper language code, or null for small to detect it. Ignored by the other two. */
      language: string | null;
      /** 'transcribe': text in the spoken language. 'translate': English text. */
      task: SpeechTask;
    };

export type FromWorker =
  | { type: 'download'; model: SpeechModel; loaded: number; total: number }
  | { type: 'loaded'; model: SpeechModel; device: SpeechDevice }
  | { type: 'cached'; model: SpeechModel; cached: boolean }
  | { type: 'detected'; id: number; scores: LanguageScores }
  | { type: 'language'; id: number; language: string; detected: boolean }
  | { type: 'progress'; id: number; done: number; total: number }
  | { type: 'partial'; id: number; text: string }
  | { type: 'result'; id: number; text: string; language: string; task: SpeechTask }
  | { type: 'error'; id: number | null; model: SpeechModel | null; stage: 'load' | 'transcribe'; message: string };

/** 30 minutes of 16 kHz mono audio. */
export const MAX_SAMPLES = 30 * 60 * 16000;

export function isToWorker(x: unknown): x is ToWorker {
  if (typeof x !== 'object' || x === null) return false;
  const m = x as { type?: unknown; id?: unknown; audio?: unknown; language?: unknown; task?: unknown; model?: unknown };
  if (m.type === 'load' || m.type === 'cached') return isSpeechModel(m.model);
  const job = typeof m.id === 'number' && Number.isInteger(m.id) && m.audio instanceof Float32Array && m.audio.length <= MAX_SAMPLES;
  if (m.type === 'detect') return job;
  if (m.type !== 'transcribe') return false;
  return (
    job &&
    isSpeechModel(m.model) &&
    m.model !== 'detect' &&
    (m.language === null || isWhisperLanguage(m.language)) &&
    (m.task === 'transcribe' || m.task === 'translate')
  );
}
