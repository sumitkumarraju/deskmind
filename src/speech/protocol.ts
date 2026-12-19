// Messages between the main thread and the speech worker. Pure types and validators.
import { isWhisperLanguage, type SpeechTask } from './languages.ts';

export type ToWorker =
  | { type: 'load' }
  | { type: 'cached' }
  | {
      type: 'transcribe';
      id: number;
      audio: Float32Array;
      /** Whisper language code, or null to detect it from the audio. */
      language: string | null;
      /** 'transcribe': text in the spoken language. 'translate': English text. */
      task: SpeechTask;
    };

export type FromWorker =
  | { type: 'download'; loaded: number; total: number }
  | { type: 'loaded' }
  | { type: 'cached'; cached: boolean }
  | { type: 'language'; id: number; language: string; detected: boolean }
  | { type: 'progress'; id: number; done: number; total: number }
  | { type: 'partial'; id: number; text: string }
  | { type: 'result'; id: number; text: string; language: string; task: SpeechTask }
  | { type: 'error'; id: number | null; stage: 'load' | 'transcribe'; message: string };

/** 30 minutes of 16 kHz mono audio. */
export const MAX_SAMPLES = 30 * 60 * 16000;

export function isToWorker(x: unknown): x is ToWorker {
  if (typeof x !== 'object' || x === null) return false;
  const m = x as { type?: unknown; id?: unknown; audio?: unknown; language?: unknown; task?: unknown };
  if (m.type === 'load' || m.type === 'cached') return true;
  if (m.type !== 'transcribe') return false;
  return (
    typeof m.id === 'number' &&
    Number.isInteger(m.id) &&
    m.audio instanceof Float32Array &&
    m.audio.length <= MAX_SAMPLES &&
    (m.language === null || isWhisperLanguage(m.language)) &&
    (m.task === 'transcribe' || m.task === 'translate')
  );
}
