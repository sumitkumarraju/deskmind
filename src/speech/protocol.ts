// Messages between the main thread and the speech worker. Pure types and validators.
import { isWhisperLanguage, type SpeechTask } from './languages.ts';

/**
 * The three Whisper models the worker can load (pinned in scripts/whisper-manifest.json):
 * - 'english': whisper-tiny.en, the fast default for English speech.
 * - 'detect': multilingual whisper-tiny, used only to tell English from other languages.
 * - 'multilingual': whisper-small, loaded only once non-English speech is heard.
 */
export type SpeechModel = 'english' | 'detect' | 'multilingual';

export function isSpeechModel(x: unknown): x is SpeechModel {
  return x === 'english' || x === 'detect' || x === 'multilingual';
}

export type ToWorker =
  | { type: 'load'; model: SpeechModel }
  | { type: 'cached'; model: SpeechModel }
  | { type: 'detect'; id: number; audio: Float32Array }
  | {
      type: 'transcribe';
      id: number;
      audio: Float32Array;
      /** 'english' (tiny.en, English only) or 'multilingual' (small). */
      model: 'english' | 'multilingual';
      /** Whisper language code, or null for small to detect it. Ignored by 'english'. */
      language: string | null;
      /** 'transcribe': text in the spoken language. 'translate': English text. */
      task: SpeechTask;
    };

export type FromWorker =
  | { type: 'download'; model: SpeechModel; loaded: number; total: number }
  | { type: 'loaded'; model: SpeechModel }
  | { type: 'cached'; model: SpeechModel; cached: boolean }
  | { type: 'detected'; id: number; language: string; probability: number; english: number }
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
    (m.model === 'english' || m.model === 'multilingual') &&
    (m.language === null || isWhisperLanguage(m.language)) &&
    (m.task === 'transcribe' || m.task === 'translate')
  );
}
