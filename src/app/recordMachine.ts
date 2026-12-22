// Pure state machine for the record flow (D-03). No DOM, no speech imports: RecordDialog drives
// it with actions and renders from it. Invalid transitions return the same state object.
import { formatDuration } from '../lib/format.ts';

export type RecordErrorKind = 'denied' | 'no-mic' | 'unsupported' | 'download' | 'transcribe' | 'silent' | 'no-tab-audio' | 'call-unsupported' | 'call-failed';

export type RecordState =
  | { phase: 'ready'; cached: boolean | null }
  | { phase: 'permission' }
  | { phase: 'recording'; startedAt: number }
  | {
      phase: 'transcribing';
      durationSec: number;
      download: { loaded: number; total: number } | null;
      modelReady: boolean;
      done: number;
      total: number;
      creating: boolean;
    }
  | { phase: 'error'; kind: RecordErrorKind; canRetryTranscription: boolean }
  | { phase: 'done'; noteId: string };

export type RecordAction =
  | { type: 'cached'; cached: boolean }
  | { type: 'start' }
  | { type: 'granted'; at: number }
  | { type: 'fail'; kind: RecordErrorKind; keepAudio?: boolean }
  | { type: 'stop'; durationSec: number }
  | { type: 'download'; loaded: number; total: number }
  | { type: 'modelReady' }
  /** Seconds of speech transcribed, of the seconds of speech recorded. */
  | { type: 'progress'; done: number; total: number }
  | { type: 'creating' }
  | { type: 'finished'; noteId: string }
  | { type: 'cancel' }
  | { type: 'reset' };

export const initialRecordState: RecordState = { phase: 'ready', cached: null };

export function recordReducer(s: RecordState, a: RecordAction): RecordState {
  switch (a.type) {
    case 'cached':
      return s.phase === 'ready' && s.cached !== a.cached ? { phase: 'ready', cached: a.cached } : s;
    case 'start':
      return s.phase === 'ready' ? { phase: 'permission' } : s;
    case 'granted':
      return s.phase === 'permission' ? { phase: 'recording', startedAt: a.at } : s;
    case 'cancel':
      // The tab picker was closed without choosing anything: back to the start, not an error.
      return s.phase === 'permission' ? initialRecordState : s;
    case 'fail':
      if (s.phase === 'error' || s.phase === 'done') return s;
      return { phase: 'error', kind: a.kind, canRetryTranscription: !!a.keepAudio };
    case 'stop':
      // From recording, or a retry from a download/transcription error whose audio was kept.
      if (s.phase !== 'recording' && !(s.phase === 'error' && s.canRetryTranscription)) return s;
      return { phase: 'transcribing', durationSec: a.durationSec, download: null, modelReady: false, done: 0, total: 0, creating: false };
    case 'download':
      return s.phase === 'transcribing' && !s.modelReady ? { ...s, download: { loaded: a.loaded, total: a.total } } : s;
    case 'modelReady':
      return s.phase === 'transcribing' && !s.modelReady ? { ...s, modelReady: true } : s;
    case 'progress':
      return s.phase === 'transcribing' ? { ...s, modelReady: true, done: a.done, total: a.total } : s;
    case 'creating':
      return s.phase === 'transcribing' && !s.creating ? { ...s, modelReady: true, creating: true } : s;
    case 'finished':
      return s.phase === 'transcribing' ? { phase: 'done', noteId: a.noteId } : s;
    case 'reset':
      return s.phase === 'error' || s.phase === 'done' ? initialRecordState : s;
  }
}

/** Closing now would lose audio that has not become a note yet. */
export function needsDiscardConfirm(s: RecordState): boolean {
  return s.phase === 'recording' || s.phase === 'transcribing';
}

export type RecordStep = {
  id: string;
  label: string;
  state: 'pending' | 'active' | 'done' | 'error';
  detail?: string;
  progress?: number | null;
};

const mb = (bytes: number) => Math.round(bytes / 1e6);

export function stepsFor(s: RecordState, sizes: { totalMb: number }): RecordStep[] {
  if (s.phase === 'error') {
    if (s.kind === 'download') {
      return [
        { id: 'model', label: 'Speech model', state: 'error' },
        { id: 'transcribe', label: 'Transcribing', state: 'pending' },
        { id: 'create', label: 'Creating note', state: 'pending' },
      ];
    }
    if (s.kind === 'transcribe') {
      return [
        { id: 'model', label: 'Speech model', state: 'done', detail: 'Ready' },
        { id: 'transcribe', label: 'Transcribing', state: 'error' },
        { id: 'create', label: 'Creating note', state: 'pending' },
      ];
    }
    return [];
  }
  if (s.phase === 'done') {
    // Shown for the 150 ms the dialog takes to close.
    return [
      { id: 'model', label: 'Speech model', state: 'done', detail: 'Ready' },
      { id: 'transcribe', label: 'Transcribing', state: 'done' },
      { id: 'create', label: 'Creating note', state: 'done' },
    ];
  }
  if (s.phase !== 'transcribing') return [];

  let model: RecordStep;
  if (s.modelReady) {
    model = { id: 'model', label: 'Speech model', state: 'done', detail: 'Ready' };
  } else {
    const loaded = s.download?.loaded ?? 0;
    const total = s.download && s.download.total > 0 ? s.download.total : sizes.totalMb * 1e6;
    model = {
      id: 'model',
      label: 'Speech model',
      state: 'active',
      detail: `${mb(loaded)} of ${mb(total)} MB`,
      progress: total > 0 ? Math.min(1, loaded / total) : null,
    };
  }

  let transcribe: RecordStep;
  if (!s.modelReady) {
    transcribe = { id: 'transcribe', label: 'Transcribing', state: 'pending' };
  } else if (s.creating) {
    transcribe = { id: 'transcribe', label: 'Transcribing', state: 'done' };
  } else {
    // Most of it was transcribed while recording; pauses count as done with the speech around them.
    const heard = s.total > 0 ? (s.done / s.total) * s.durationSec : 0;
    transcribe = {
      id: 'transcribe',
      label: 'Transcribing',
      state: 'active',
      detail: `${formatDuration(heard)} of ${formatDuration(s.durationSec)}`,
      progress: s.total > 0 ? s.done / s.total : null,
    };
  }

  const create: RecordStep = { id: 'create', label: 'Creating note', state: s.creating ? 'active' : 'pending' };
  return [model, transcribe, create];
}
