// Record a meeting (D-03, WS-09). Loaded only through lazy() from Workspace, so this module, the
// speech client and the Whisper worker stay out of the initial /app bundle.
// Audio lives in memory only: the recorder drops its chunks on stop/discard, the 16 kHz PCM is
// kept in a ref solely so a failed download/transcription can be retried, and every exit path
// (success, discard, unmount) drops it. Nothing is uploaded or persisted.
// Live capture (S-01): the recording is cut at pauses and each piece is transcribed while people
// still talk (speech/session.ts), so tasks appear before Stop and only the last piece is left after it.
// Languages switch by themselves, piece by piece. The Hindi and Hinglish model loads up front for
// people likely to use it ("I also speak Hindi or Hinglish", on by default from the browser's
// languages) and otherwise when it is first needed; Whisper small only when another language is
// heard. The picker is an optional override; English-only users download neither.
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Microphone, MicrophoneSlash, Prohibit, SpeakerSlash, WarningCircle, WaveformSlash, X } from '@phosphor-icons/react';
import { Button } from '../components/ui/Button.tsx';
import { Dialog } from '../components/ui/Dialog.tsx';
import { LiveWaveform } from '../components/ui/live-waveform.tsx';
import { ErrorState } from '../components/ui/ErrorState.tsx';
import { IconButton } from '../components/ui/IconButton.tsx';
import { StepList } from '../components/ui/StepList.tsx';
import { Segmented } from '../components/ui/Segmented.tsx';
import { CallError, MAX_CALL_SEC, callSupported, startCall, type CallRecorder, type CallSource } from '../lib/call/capture.ts';
import { blankSnapshot, type CallErrorCode, type CallSnapshot } from '../lib/call/protocol.ts';
import { startTicker } from '../lib/call/ticker.ts';
import { cn } from '../lib/cn.ts';
import { formatDuration } from '../lib/format.ts';
import { prefersReducedMotion } from '../lib/platform.ts';
import { navigate } from '../lib/router.ts';
import { formatRoute } from '../lib/routes.ts';
import { createNote, getState, saveRecording, updateNote } from '../lib/store.ts';
import { todayIso } from '../engine/dates.ts';
import { extract } from '../engine/client.ts';
import { findGaps, resolveBackReferences, type GapInput } from '../engine/gaps.ts';
import { appendSlice, createLive, mergeLive, type LiveItem, type LiveState } from '../engine/incremental.ts';
import { toast } from '../lib/toast.ts';
import { closeRecord, requestAutoExtract, requestImport, type RecordMeeting } from '../lib/ui.ts';
import { meetingLink } from '../lib/schedule.ts';
import { HINGLISH_MODEL_MB, MAX_RECORD_SEC, MODEL_MB, SMALL_MODEL_MB, WARN_AT_SEC, recordingNoteTitle, suspiciousTranscript } from '../speech/audio.ts';
import {
  RecordError,
  cancelTranscription,
  detectLanguage,
  isModelCached,
  preloadModel,
  recordingSupported,
  startRecording,
  transcribe,
  type Recorder,
  type SpeechEvents,
} from '../speech/client.ts';
import { LANGUAGE_CHOICES, composeNoteBody, languageForWorker, languageName, likelyHindiSpeaker, type LanguageChoice, type SpeechResult } from '../speech/languages.ts';
import { createSession, type Models, type Session } from '../speech/session.ts';
import { GapCoach } from './GapCoach.tsx';
import { LiveCapture } from './LiveCapture.tsx';
import { useCallLink } from './useCallLink.ts';
import { setTranscriptView, useTranscriptView, type TranscriptView } from '../lib/transcriptView.ts';
import { initialRecordState, needsDiscardConfirm, recordReducer, stepsFor, type RecordErrorKind } from './recordMachine.ts';

const TITLE_ID = 'record-title';
const LANGUAGE_ID = 'record-language';
const LANGUAGE_HINT_ID = 'record-language-hint';
const CONFIRM_ID = 'record-discard-title';
const CLOSE_MS = 150;
/** Time to say no before a planned meeting starts recording. */
const COUNTDOWN_SEC = 10;
/** How often new audio is handed to the speech session, which decides where to cut it. */
const FEED_EVERY_MS = 300;
const HINDI_KEY = 'deskmind:speaks-hindi';

/** "I also speak Hindi or Hinglish": the saved answer, else a guess from the browser. */
function readSpeaksHindi(): boolean {
  try {
    const saved = localStorage.getItem(HINDI_KEY);
    if (saved !== null) return saved === '1';
  } catch {
    // Storage blocked: use the guess.
  }
  return likelyHindiSpeaker(navigator.languages ?? [], Intl.DateTimeFormat().resolvedOptions().timeZone);
}

/** Adds the spoken-language transcript to a note whose tasks are already on screen. */
async function finishTranscript(session: Session, noteId: string): Promise<void> {
  let result: SpeechResult;
  try {
    result = await session.complete();
  } catch {
    return; // the note keeps its English and its tasks
  }
  const original = (result.original ?? '').trim();
  const note = getState().notes.find((n) => n.id === noteId);
  if (!note || !original || original === (result.english ?? '').trim()) return;
  updateNote(noteId, { body: `${note.body.trimEnd()}\n\nTranscript (${languageName(result.language)})\n${original}` });
}

/** Owner/due filled by a later back-reference ("Marco will do that by Friday"), keyed by live item id. */
type GapOverrides = ReadonlyMap<string, { owner: string | null; due: string | null }>;

/** A live item as gap-coach input, with any back-reference fill applied over its own fields. */
function gapInput(item: LiveItem, overrides: GapOverrides): GapInput {
  const o = overrides.get(item.id);
  return {
    id: item.id,
    kind: item.kind,
    title: item.title,
    owner: item.owner ?? o?.owner ?? null,
    due: item.due ?? o?.due ?? null,
    confidence: item.confidence,
  };
}

/**
 * Slices are cut at arbitrary points, so a slice that starts lowercase continues the previous
 * sentence: drop the terminator Whisper put at the end of the previous slice. Safe for the live
 * state because the final sentence is never committed nor merged (see liveCut).
 */
function joinContinuation(s: LiveState, slice: string): LiveState {
  if (!/^[a-z]/.test(slice)) return s;
  const m = /[.!?]+\s*$/.exec(s.text);
  if (!m || m.index < s.committed) return s;
  return { ...s, text: s.text.slice(0, m.index) };
}

/** Start of the window's final sentence: items from it wait for the next slice, which may finish it. */
function liveCut(window: string): number {
  const re = /[.!?]+\s+/g;
  let cut = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(window))) {
    const end = m.index + m[0].length;
    if (end < window.length) cut = end;
  }
  return cut;
}

/** Fixed per-bar shape so the meter reads as a waveform rather than a block. */

type Background = { loaded: number; total: number; ready: boolean; error: boolean };
type ExtraModel = 'hinglish' | 'multilingual';
/** A model outside the default download: Hindi and Hinglish, or Whisper small for other languages. */
type ExtraState = { phase: 'idle' | 'loading' | 'ready' | 'error'; loaded: number; total: number };
const EXTRA_MB: Record<ExtraModel, number> = { hinglish: HINGLISH_MODEL_MB, multilingual: SMALL_MODEL_MB };
const idleExtra = (model: ExtraModel): ExtraState => ({ phase: 'idle', loaded: 0, total: EXTRA_MB[model] * 1e6 });
const pct = (s: ExtraState) => Math.min(99, Math.floor((s.loaded / s.total) * 100));

const ERRORS: Record<RecordErrorKind, { heading: string; body: string; action: string; icon: typeof WarningCircle }> = {
  denied: {
    heading: 'Microphone access is blocked',
    body: 'Allow microphone access for this site in your browser settings, then try again.',
    action: 'Try again',
    icon: MicrophoneSlash,
  },
  'no-mic': {
    heading: 'No microphone found',
    body: 'Connect a microphone and try again.',
    action: 'Try again',
    icon: MicrophoneSlash,
  },
  unsupported: {
    heading: 'Recording is not supported in this browser',
    body: 'Use a recent version of Chrome, Edge, Firefox or Safari, or import a transcript file instead.',
    action: 'Import file',
    icon: Prohibit,
  },
  download: {
    heading: 'Could not download the speech model',
    body: 'Check your connection and retry. Your recording is kept until you close this window.',
    action: 'Retry download',
    icon: WarningCircle,
  },
  transcribe: {
    heading: 'Transcription stopped',
    body: 'Something went wrong while turning speech into text. Your recording is kept until you close this window.',
    action: 'Try again',
    icon: WarningCircle,
  },
  'no-tab-audio': {
    heading: 'That was shared without sound',
    body: 'Share the call again: choose its tab and switch on "Also share tab audio" in the same window.',
    action: 'Share again',
    icon: SpeakerSlash,
  },
  'call-unsupported': {
    heading: 'This browser cannot share the sound of a tab',
    body: 'Record calls in Chrome, Edge or Brave on a computer. The microphone still works here.',
    action: 'Use the microphone',
    icon: Prohibit,
  },
  'call-failed': {
    heading: 'The call could not be recorded',
    body: 'The browser did not hand over the sound of that tab. Reload the call and try again.',
    action: 'Try again',
    icon: WarningCircle,
  },
  silent: {
    heading: 'No speech detected',
    body: 'The recording was silent or too quiet. Move closer to the microphone and record again.',
    action: 'Record again',
    icon: WaveformSlash,
  },
};

function errorKindFor(e: unknown): RecordErrorKind {
  if (e instanceof CallError) {
    if (e.code === 'no-tab-audio') return 'no-tab-audio';
    return e.code === 'unsupported' ? 'call-unsupported' : 'call-failed';
  }
  if (e instanceof RecordError) {
    if (e.code === 'denied') return 'denied';
    if (e.code === 'unsupported') return 'unsupported';
    // 'no-mic' and unknown capture failures share the closest copy.
    return 'no-mic';
  }
  return 'no-mic';
}

const mb = (bytes: number) => Math.round(bytes / 1e6);

/** In the room: the microphone. On a call: a browser tab's sound mixed with the microphone. */
type Mode = 'mic' | 'call';
const MODES = [
  { value: 'mic', label: 'In the room' },
  { value: 'call', label: 'On a call' },
] as const;

const PANEL_ERROR: Partial<Record<RecordErrorKind, CallErrorCode>> = { silent: 'silent', download: 'download', 'no-tab-audio': 'no-tab-audio' };

/** `callCode`: opened by the browser extension, which hands over the call and shows the live state. */
export default function RecordDialog({ onClose, callCode = null, meeting = null }: { onClose(): void; callCode?: string | null; meeting?: RecordMeeting | null }) {
  const [state, dispatch] = useReducer(recordReducer, initialRecordState);
  const [open, setOpen] = useState(true);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [mode, setMode] = useState<Mode>(callCode ? 'call' : (meeting?.mode ?? 'mic'));
  /** The planned meeting this records, as it was when the dialog opened. */
  const [planned] = useState(() => (meeting ? (getState().notes.find((n) => n.id === meeting.id) ?? null) : null));
  const [countdown, setCountdown] = useState<number | null>(meeting?.auto && meeting.mode === 'mic' ? COUNTDOWN_SEC : null);
  const modeRef = useRef<Mode>(mode);
  const fromExtension = useRef(callCode !== null);
  const [callMic, setCallMic] = useState<'asking' | 'on' | 'off'>('on');
  const [canCall] = useState(callSupported);
  const limitSec = mode === 'call' ? MAX_CALL_SEC : MAX_RECORD_SEC;
  const stopRef = useRef<() => Promise<void>>(async () => {});
  const callDoneRef = useRef<() => void>(() => {});
  const [bg, setBg] = useState<Background>({ loaded: 0, total: MODEL_MB * 1e6, ready: false, error: false });
  const [choice, setChoice] = useState<LanguageChoice>('auto');
  /** Language of the current recording: picked, or detected by the first live slice / the final pass. */
  const [heard, setHeard] = useState<{ language: string; detected: boolean } | null>(null);
  const [hindi, setHindi] = useState(readSpeaksHindi);
  const transcriptView = useTranscriptView();
  const hindiRef = useRef(hindi);
  const choiceRef = useRef<LanguageChoice>('auto');
  const defaultsRef = useRef<Promise<void> | null>(null);
  // Models that load only when needed: download state for the "Downloading Hindi support… N%" line.
  const [extra, setExtra] = useState<Record<ExtraModel, ExtraState>>(() => ({ hinglish: idleExtra('hinglish'), multilingual: idleExtra('multilingual') }));
  const extraRef = useRef(extra);
  const extraLoadRef = useRef<Partial<Record<ExtraModel, Promise<void>>>>({});

  const mounted = useRef(true);
  const recorderRef = useRef<Recorder | CallRecorder | null>(null);
  const sessionRef = useRef<Session | null>(null);
  /** Samples already handed to the session. */
  const fedRef = useRef(0);
  const durationRef = useRef(0);
  const bgRef = useRef(bg);
  const transcribingRef = useRef(false);
  const stoppingRef = useRef(false);
  const keepRef = useRef<HTMLButtonElement>(null);
  const startRef = useRef<HTMLButtonElement>(null);

  // Live capture state. Pieces are extracted one after another, in order (T-03-07).
  const liveRef = useRef<LiveState>(createLive());
  const liveChainRef = useRef<Promise<void>>(Promise.resolve());
  const [live, setLive] = useState<LiveState>(() => createLive());
  // Gap coach (F-1): back-reference fills live in a ref for the async loop, mirrored to state for render.
  const overridesRef = useRef<Map<string, { owner: string | null; due: string | null }>>(new Map());
  const [overrides, setOverrides] = useState<GapOverrides>(() => new Map());
  const liveGaps = useMemo(() => findGaps(live.items.map((i) => gapInput(i, overrides))), [live, overrides]);

  // Live meter nodes (written from rAF, never through React state).
  const timerRef = useRef<HTMLSpanElement>(null);
  const warnRef = useRef<HTMLParagraphElement>(null);
  const glowRef = useRef<HTMLDivElement>(null);
  const stillRef = useRef<HTMLSpanElement>(null);
  const readLevel = useCallback(() => Math.min(1, (recorderRef.current?.level() ?? 0) * 1.4), []);

  const reduced = prefersReducedMotion();

  const updateBg = useCallback((patch: Partial<Background>) => {
    const prev = bgRef.current;
    const next = { ...prev, ...patch };
    bgRef.current = next;
    // Re-render only when something visible changes (whole MB, ready, error).
    if (mb(next.loaded) !== mb(prev.loaded) || mb(next.total) !== mb(prev.total) || next.ready !== prev.ready || next.error !== prev.error) {
      if (mounted.current) setBg(next);
    }
  }, []);

  /** Loads the default models (tiny.en for English, tiny for detection), reporting their combined bytes. */
  const loadDefaults = useCallback((): Promise<void> => {
    if (defaultsRef.current) return defaultsRef.current;
    updateBg({ error: false });
    const seen = { english: 0, detect: 0 };
    const ev = (model: 'english' | 'detect'): SpeechEvents => ({
      onDownload: (loaded) => {
        seen[model] = loaded;
        const sum = seen.english + seen.detect;
        updateBg({ loaded: sum, total: MODEL_MB * 1e6 });
        if (mounted.current) dispatch({ type: 'download', loaded: sum, total: MODEL_MB * 1e6 });
      },
    });
    const p = (async () => {
      await preloadModel('english', ev('english'));
      await preloadModel('detect', ev('detect'));
      updateBg({ ready: true, error: false });
      if (mounted.current) dispatch({ type: 'modelReady' });
    })();
    defaultsRef.current = p;
    p.catch((e: unknown) => {
      defaultsRef.current = null;
      const msg = e instanceof Error ? e.message : String(e);
      if (msg !== 'cancelled') updateBg({ error: true, ready: false });
    });
    return p;
  }, [updateBg]);

  const updateExtra = useCallback((model: ExtraModel, patch: Partial<ExtraState>) => {
    const prev = extraRef.current[model];
    const next = { ...prev, ...patch };
    extraRef.current = { ...extraRef.current, [model]: next };
    if ((next.phase !== prev.phase || pct(next) !== pct(prev)) && mounted.current) setExtra(extraRef.current);
  }, []);

  /** Loads (once) a model outside the default download. The browser caches it for next time. */
  const ensureExtra = useCallback(
    (model: ExtraModel): Promise<void> => {
      const running = extraLoadRef.current[model];
      if (running) return running;
      updateExtra(model, { phase: 'loading' });
      const p = preloadModel(model, {
        // The reported total is wrong when the host compresses the files (no Content-Length), so the known size is used.
        onDownload: (loaded) => updateExtra(model, { loaded }),
      }).then(
        () => updateExtra(model, { phase: 'ready' }),
        (e: unknown) => {
          delete extraLoadRef.current[model];
          const msg = e instanceof Error ? e.message : String(e);
          if (msg !== 'cancelled') updateExtra(model, { phase: 'error' });
          throw e;
        },
      );
      extraLoadRef.current[model] = p;
      p.catch(() => {});
      return p;
    },
    [updateExtra],
  );

  const dropAudio = useCallback(() => {
    sessionRef.current?.cancel();
    sessionRef.current = null;
  }, []);

  /** Closes with the 150 ms exit animation, then unmounts via onClose. */
  const finish = useCallback(() => {
    // From here on no async result (decode, transcription, mic grant) may act on this dialog.
    mounted.current = false;
    setConfirmOpen(false);
    setOpen(false);
    window.setTimeout(onClose, CLOSE_MS);
  }, [onClose]);

  // Ready: probe support and the model cache.
  useEffect(() => {
    mounted.current = true;
    if (!recordingSupported()) {
      dispatch({ type: 'fail', kind: 'unsupported' });
      return;
    }
    // Models already on this device are loaded now, so they are warm before the first word.
    void (async () => {
      const [a, b] = await Promise.all([isModelCached('english'), isModelCached('detect')]);
      if (!mounted.current) return;
      dispatch({ type: 'cached', cached: a && b });
      if (a && b) await loadDefaults();
      for (const model of ['hinglish', 'multilingual'] as const) {
        const wanted = model === 'hinglish' ? hindiRef.current : true;
        if (wanted && (await isModelCached(model)) && mounted.current) await ensureExtra(model);
      }
    })().catch(() => {});
  }, [ensureExtra, loadDefaults]);

  // Unmount: always release the microphone and drop audio.
  useEffect(
    () => () => {
      mounted.current = false;
      recorderRef.current?.discard();
      recorderRef.current = null;
      if (transcribingRef.current || sessionRef.current) {
        transcribingRef.current = false;
        sessionRef.current?.cancel();
        sessionRef.current = null;
        cancelTranscription();
      }
    },
    [],
  );

  /** After Stop: waits for the last piece, then opens the note with its tasks. */
  const runTranscription = useCallback(
    async (again = false) => {
      const session = sessionRef.current;
      if (!session) return;
      transcribingRef.current = true;
      let result: SpeechResult;
      try {
        result = await (again ? session.retry() : session.finish());
      } catch (e) {
        transcribingRef.current = false;
        if (!mounted.current) return;
        const msg = e instanceof Error ? e.message : String(e);
        if (msg === 'cancelled') return;
        dispatch({ type: 'fail', kind: msg.startsWith('download:') ? 'download' : 'transcribe', keepAudio: true });
        return;
      }
      transcribingRef.current = false;
      if (!mounted.current) return;
      if (!session.heard() || suspiciousTranscript(result.original || result.english || '', durationRef.current)) {
        dropAudio();
        dispatch({ type: 'fail', kind: 'silent' });
        return;
      }
      dispatch({ type: 'creating' });
      const text = composeNoteBody(result);
      const source = modeRef.current !== 'call' ? 'recording' : fromExtension.current ? 'extension' : 'call';
      const title = recordingNoteTitle(new Date());
      const note = (planned && saveRecording(planned.id, text, source)) ?? createNote(source === 'recording' ? title : title.replace('Recording', 'Call'), text, source);
      requestAutoExtract(note.id);
      navigate(formatRoute({ view: 'note', id: note.id, decisionStart: null, query: null }));
      // The session lives on only to write the rest of the transcript, then its audio is gone.
      sessionRef.current = null;
      dispatch({ type: 'finished', noteId: note.id });
      callDoneRef.current();
      if (result.original === null) {
        void finishTranscript(session, note.id);
        toast({ text: 'Tasks ready. Finishing the transcript in the background.' });
      } else toast({ text: 'Transcript ready. Audio was not saved.' });
      finish();
    },
    [dropAudio, finish, planned],
  );

  /** One finished piece of speech, in English: re-extract the open tail of the live transcript. */
  const addLive = useCallback((text: string) => {
    const step = async () => {
      if (!mounted.current) return;
      const { state: appended, window, windowStart } = appendSlice(joinContinuation(liveRef.current, text), text);
      liveRef.current = appended;
      if (!window.trim()) return;
      const result = await extract(window, { meetingDate: todayIso(), roster: getState().members });
      if (!mounted.current) return;
      const cut = liveCut(window);
      const settled = { actions: result.actions.filter((a) => a.end <= cut), decisions: result.decisions.filter((d) => d.end <= cut) };
      const prevCommitted = liveRef.current.committed;
      const next = mergeLive(liveRef.current, settled, windowStart);
      liveRef.current = next;
      setLive(next);
      // Later speech can answer an earlier gap: fill owner/due from back-references.
      const fresh = next.text.slice(prevCommitted, next.committed).trim();
      if (!fresh || next.items.length === 0) return;
      const opts = { roster: getState().members, meetingDate: todayIso() };
      let inputs: readonly GapInput[] = next.items.map((i) => gapInput(i, overridesRef.current));
      let changed = false;
      for (const sentence of fresh.split(/(?<=[.!?])\s+/)) {
        const resolved = resolveBackReferences(inputs, sentence, opts);
        if (resolved === inputs) continue;
        inputs = resolved;
        changed = true;
      }
      if (!changed) return;
      const map = new Map(overridesRef.current);
      for (const g of inputs) if (g.owner || g.due) map.set(g.id, { owner: g.owner, due: g.due });
      overridesRef.current = map;
      setOverrides(map);
    };
    // Best-effort: the note's own extraction after Stop is authoritative.
    liveChainRef.current = liveChainRef.current.then(step).catch(() => {});
  }, []);

  const start = useCallback(async (source: CallSource = { via: 'share' }) => {
    dispatch({ type: 'start' });
    setCountdown(null);
    // Download (or load from cache) the models while the user talks.
    const defaults = bgRef.current.ready ? Promise.resolve() : loadDefaults();
    defaults.catch(() => {});
    const picked = languageForWorker(choiceRef.current);
    if (picked === 'hi') void ensureExtra('hinglish').catch(() => {});
    // After the default models, so the two downloads do not slow each other down.
    else if (!picked && hindiRef.current) void defaults.then(() => (mounted.current ? ensureExtra('hinglish') : undefined)).catch(() => {});
    else if (picked && picked !== 'en') void ensureExtra('multilingual').catch(() => {});
    let rec: Recorder | CallRecorder;
    try {
      if (modeRef.current === 'call') {
        setCallMic('on');
        rec = await startCall(source, {
          onMic: (s) => mounted.current && setCallMic(s),
          // The tab was closed or sharing was stopped: the call is over, so keep what was heard.
          onEnded: () => void stopRef.current(),
        });
      } else rec = await startRecording();
    } catch (e) {
      if (e instanceof CallError && e.code === 'cancelled') {
        if (mounted.current) dispatch({ type: 'cancel' });
      } else if (mounted.current) dispatch({ type: 'fail', kind: errorKindFor(e) });
      return;
    }
    if (!mounted.current) {
      rec.discard();
      return;
    }
    recorderRef.current = rec;
    stoppingRef.current = false;
    fedRef.current = 0;
    liveRef.current = createLive();
    liveChainRef.current = Promise.resolve();
    const models: Models = {
      detect: (pcm) => detectLanguage(pcm),
      transcribe: (pcm, opts) => transcribe(pcm, opts),
      ensure: ensureExtra,
      ready: (model) => extraRef.current[model].phase === 'ready',
    };
    sessionRef.current = createSession({
      models,
      // Asked again on every use, so a retry after a failed download starts a new one.
      defaults: loadDefaults,
      picked,
      hindi: hindiRef.current,
      onEnglish: addLive,
      onLanguage: (language) => {
        if (mounted.current) setHeard({ language, detected: !picked });
      },
      onProgress: (done, total) => {
        if (mounted.current) dispatch({ type: 'progress', done, total });
      },
    });
    setHeard(picked ? { language: picked, detected: false } : null);
    setLive(liveRef.current);
    overridesRef.current = new Map();
    setOverrides(new Map());
    dispatch({ type: 'granted', at: Date.now() });
  }, [addLive, ensureExtra, loadDefaults]);

  const counting = countdown !== null && state.phase === 'ready';
  useEffect(() => {
    if (!counting) return undefined;
    const end = Date.now() + COUNTDOWN_SEC * 1000;
    return startTicker(() => {
      const left = Math.ceil((end - Date.now()) / 1000);
      if (left > 0) setCountdown(left);
      else void start();
    });
  }, [counting, start]);

  const stop = useCallback(async () => {
    const rec = recorderRef.current;
    if (!rec || stoppingRef.current) return;
    stoppingRef.current = true;
    recorderRef.current = null;
    dispatch({ type: 'stop', durationSec: rec.elapsedSec() });
    const b = bgRef.current;
    if (b.ready) dispatch({ type: 'modelReady' });
    else if (b.loaded > 0) dispatch({ type: 'download', loaded: b.loaded, total: b.total });
    let res: Awaited<ReturnType<Recorder['stop']>>;
    try {
      res = await rec.stop();
    } catch {
      if (mounted.current) dispatch({ type: 'fail', kind: 'transcribe' });
      return;
    }
    if (!mounted.current) return;
    durationRef.current = res.durationSec;
    sessionRef.current?.push(res.pcm.subarray(Math.max(0, fedRef.current - res.startSample)));
    void runTranscription();
  }, [runTranscription]);

  /** Hands new audio to the session, which cuts it at pauses and transcribes each piece. */
  const feed = useCallback(async () => {
    const rec = recorderRef.current;
    if (!rec || stoppingRef.current) return;
    try {
      const { pcm, endSample } = await rec.snapshot(fedRef.current);
      if (recorderRef.current !== rec || endSample <= fedRef.current) return;
      fedRef.current = endSample;
      sessionRef.current?.push(pcm);
    } catch {
      // Stopped in between: stop() hands over the rest.
    }
  }, []);

  useEffect(() => {
    stopRef.current = stop;
  }, [stop]);

  const retry = useCallback(() => {
    if (!sessionRef.current) {
      dispatch({ type: 'reset' });
      return;
    }
    dispatch({ type: 'stop', durationSec: durationRef.current });
    if (bgRef.current.ready) dispatch({ type: 'modelReady' });
    else updateBg({ error: false, loaded: 0 });
    void runTranscription(true);
  }, [runTranscription, updateBg]);

  const discard = useCallback(() => {
    recorderRef.current?.discard();
    recorderRef.current = null;
    const busy = sessionRef.current !== null || transcribingRef.current;
    transcribingRef.current = false;
    dropAudio();
    if (busy) cancelTranscription();
    finish();
  }, [dropAudio, finish]);

  const requestClose = useCallback(() => {
    if (needsDiscardConfirm(state)) {
      setConfirmOpen(true);
      return;
    }
    recorderRef.current?.discard();
    recorderRef.current = null;
    dropAudio();
    finish();
  }, [dropAudio, finish, state]);

  const onErrorAction = useCallback(() => {
    if (state.phase !== 'error') return;
    switch (state.kind) {
      case 'call-unsupported':
        modeRef.current = 'mic';
        setMode('mic');
        dispatch({ type: 'reset' });
        return;
      case 'unsupported':
        requestImport();
        closeRecord();
        navigate('/app');
        return;
      case 'download':
      case 'transcribe':
        if (state.canRetryTranscription && sessionRef.current) {
          retry();
          return;
        }
        dispatch({ type: 'reset' });
        return;
      default:
        // denied, no-mic, silent: ask for the microphone again straight away.
        dropAudio();
        dispatch({ type: 'reset' });
        void start();
    }
  }, [dropAudio, retry, start, state]);

  // Recording: timer, level meter and glow, written by one rAF loop.
  const recording = state.phase === 'recording';
  useEffect(() => {
    if (!recording) return undefined;
    let raf = 0;
    let warned = false;
    const loop = () => {
      const rec = recorderRef.current;
      if (!rec) return;
      const elapsed = rec.elapsedSec();
      const level = rec.level();
      if (timerRef.current) timerRef.current.textContent = formatDuration(elapsed);
      if (!warned && elapsed >= limitSec - (MAX_RECORD_SEC - WARN_AT_SEC)) {
        warned = true;
        timerRef.current?.classList.add('text-danger');
        if (warnRef.current) warnRef.current.hidden = false;
      }
      if (stillRef.current) stillRef.current.style.opacity = String(0.25 + 0.75 * level);
      if (glowRef.current && !reduced) glowRef.current.style.transform = `scale(${(0.9 + 0.25 * level).toFixed(3)})`;
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [recording, reduced, limitSec]);

  // Feed loop and time limit; cleared on stop, discard and unmount (the phase leaves 'recording').
  useEffect(() => {
    if (!recording) return undefined;
    let last = 0;
    // A worker's clock: page timers slow down, and rAF stops, in the background tab a call records in.
    return startTicker(() => {
      const rec = recorderRef.current;
      if (rec && rec.elapsedSec() >= limitSec) void stopRef.current();
      const now = performance.now();
      if (now - last < FEED_EVERY_MS) return;
      last = now;
      void feed();
    });
  }, [recording, feed, limitSec]);

  const callSnapshot = (): CallSnapshot => {
    const phase =
      state.phase === 'ready' || state.phase === 'permission' ? 'opening' : state.phase === 'recording' && callMic === 'asking' ? 'microphone' : state.phase;
    return blankSnapshot(phase, {
      elapsedSec: recorderRef.current?.elapsedSec() ?? durationRef.current,
      limitSec,
      level: recorderRef.current?.level() ?? 0,
      mic: callMic !== 'off',
      modelProgress: bg.ready ? null : bg.total > 0 ? Math.min(1, bg.loaded / bg.total) : 0,
      progress: state.phase === 'transcribing' && state.total > 0 ? state.done / state.total : null,
      items: live.items.map((i) => {
        const g = gapInput(i, overrides);
        return { id: i.id, kind: i.kind, title: i.title, owner: g.owner, due: g.due };
      }),
      gaps: liveGaps.map((g) => ({ id: g.id, prompt: g.prompt })),
      error: state.phase === 'error' ? (PANEL_ERROR[state.kind] ?? 'failed') : null,
    });
  };
  const { connecting, done: callDone } = useCallLink(callCode, callSnapshot, {
    start: (streamId) => void start({ via: 'extension', streamId }),
    stop: () => void stop(),
    discard,
  });
  useEffect(() => {
    callDoneRef.current = callDone;
  }, [callDone]);

  const callUrl = planned ? meetingLink(planned.body) : null;
  const steps = stepsFor(state, { totalMb: MODEL_MB });
  const transcribingNow = state.phase === 'transcribing';

  let body;
  if (state.phase === 'error') {
    const err = ERRORS[state.kind];
    body = (
      <ErrorState
        compact
        icon={err.icon}
        headingId={TITLE_ID}
        heading={err.heading}
        body={err.body}
        actions={
          <>
            <Button variant={state.kind === 'unsupported' ? 'secondary' : 'ink'} onClick={onErrorAction}>
              {err.action}
            </Button>
            <Button variant="ghost" onClick={requestClose}>
              Not now
            </Button>
          </>
        }
      />
    );
  } else if (state.phase === 'recording') {
    body = (
      <div className="flex flex-col items-center pt-2 text-center">
        <h2 id={TITLE_ID} className="flex items-center gap-2 text-[12px] font-medium leading-4 text-ink">
          <span aria-hidden className="size-2 rounded-full bg-danger" />
          Recording
        </h2>
        <span ref={timerRef} role="timer" aria-live="off" className="mt-2 font-mono text-[20px] font-medium leading-6 tabular-nums text-ink">
          00:00
        </span>
        <p ref={warnRef} hidden className="mt-1 text-[12px] leading-4 text-danger">
          Recording stops at {formatDuration(limitSec)}
        </p>
        <div className="relative mt-6 grid h-[160px] w-full place-items-center">
          {!reduced && (
            <div
              ref={glowRef}
              aria-hidden
              className="absolute left-1/2 top-1/2 -ml-[80px] -mt-[80px] size-[160px] rounded-full"
              style={{ background: 'radial-gradient(circle, var(--accent-soft) 0%, transparent 70%)', transform: 'scale(0.9)' }}
            />
          )}
          {reduced ? (
            <span ref={stillRef} aria-hidden className="block h-10 w-6 rounded-[2px] bg-accent opacity-25" />
          ) : (
            <LiveWaveform level={readLevel} className="relative h-24" />
          )}
        </div>
        {mode === 'call' && callMic !== 'on' && (
          <p role="status" className="mt-4 text-[12px] leading-4 text-muted">
            {callMic === 'asking' ? 'Allow the microphone to add your own voice. The call is already recording.' : 'No microphone. Only the others on the call are recorded.'}
          </p>
        )}
        <ModelLine bg={bg} />
        <LanguageLine heard={heard} extra={extra} />
        <LiveCapture items={live.items} listening={bg.ready} />
        {live.items.length > 0 && <GapCoach gaps={liveGaps} heading="Before you hang up" />}
        <div className="mt-6 flex w-full flex-col gap-2 sm:flex-row sm:justify-center">
          <Button variant="ink" size="lg" onClick={() => void stop()}>
            Stop and transcribe
          </Button>
          <Button variant="ghost" size="lg" onClick={() => setConfirmOpen(true)}>
            Discard recording
          </Button>
        </div>
      </div>
    );
  } else if (transcribingNow || state.phase === 'done') {
    body = (
      <div>
        <h2 id={TITLE_ID} className="text-[20px] font-medium leading-6 tracking-[-0.01em] text-ink">
          {mode === 'call' ? 'Record a call' : 'Record a meeting'}
        </h2>
        <div className="mt-6">
          <StepList steps={steps} />
        </div>
        <LanguageLine heard={heard} extra={extra} align="start" />
        <p className="mt-4 text-[12px] leading-4 text-muted">Recordings have no speaker names. Check owners in the review step.</p>
        {transcribingNow && (
          <div className="mt-6 flex justify-end">
            <Button variant="ghost" onClick={() => setConfirmOpen(true)}>
              Stop transcribing
            </Button>
          </div>
        )}
      </div>
    );
  } else {
    const waiting = state.phase === 'permission';
    const cached = state.phase === 'ready' ? state.cached : null;
    body = (
      <div>
        <div className="grid size-10 place-items-center rounded-xl bg-sunken">
          <Microphone size={24} aria-hidden className="text-muted" />
        </div>
        <h2 id={TITLE_ID} className="mt-4 text-[20px] font-medium leading-6 tracking-[-0.01em] text-ink">
          {mode === 'call' ? 'Record a call' : 'Record a meeting'}
        </h2>
        {waiting || connecting ? (
          <p className="mt-2 text-[14px] leading-5 text-muted" role="status">
            {connecting
              ? 'Connecting to the call in your other tab.'
              : mode === 'call'
                ? 'Choose the tab with the call and leave its audio switched on.'
                : 'Allow microphone access in your browser to start.'}
          </p>
        ) : (
          <>
            {planned && (
              <p dir="auto" className="mt-1 truncate text-[14px] leading-5 text-muted">
                {planned.title}
              </p>
            )}
            {counting && (
              <p role="timer" aria-live="off" className="mt-3 text-[14px] font-medium leading-5 text-ink">
                Recording starts in <span className="tabular-nums">{countdown}</span> {countdown === 1 ? 'second' : 'seconds'}. Tell everyone they are being recorded.
              </p>
            )}
            {mode === 'call' && callUrl && (
              <a href={callUrl} target="_blank" rel="noopener noreferrer" className="press mt-3 inline-flex h-9 items-center rounded-full border border-line-strong px-4 text-[14px] font-medium leading-5 text-ink hover:bg-sunken max-md:h-11">
                Open the call
              </a>
            )}
            <Segmented
              label="What to record"
              layoutId="record-mode"
              className="mt-4 w-full"
              value={mode}
              options={MODES}
              onChange={(m) => {
                modeRef.current = m;
                setMode(m);
                setCountdown(null);
              }}
            />
            <p className="mt-4 text-[14px] leading-5 text-muted">
              {mode === 'mic'
                ? 'Audio stays on this device. A speech model running in this tab turns it into text, then Deskmind finds the tasks.'
                : canCall
                  ? 'For a call in a browser tab. Your browser asks which tab to share: pick the call and leave tab audio on. Deskmind hears that tab and your microphone, and the audio stays on this device.'
                  : 'This browser cannot share the sound of a tab. Use Chrome, Edge or Brave on a computer to record a call.'}
            </p>
            {mode === 'call' && canCall && <p className="mt-3 text-[14px] font-medium leading-5 text-ink">Tell everyone on the call that you are recording.</p>}
            {cached === false && (
              <p className="mt-2 text-[12px] leading-4 text-muted">
                First use downloads a {MODEL_MB} MB speech model. Your browser keeps it for next time.
              </p>
            )}
            <div className="mt-4">
              <label htmlFor={LANGUAGE_ID} className="mb-1 block text-[12px] font-medium leading-4 text-muted">
                Spoken language (optional)
              </label>
              <select
                id={LANGUAGE_ID}
                value={choice}
                aria-describedby={LANGUAGE_HINT_ID}
                onChange={(e) => {
                  choiceRef.current = e.target.value;
                  setChoice(e.target.value);
                }}
                className="h-9 w-full rounded-lg border border-line-strong bg-surface px-3 text-[14px] leading-5 text-ink focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 max-md:text-[16px] sm:w-60"
              >
                {LANGUAGE_CHOICES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.label}
                  </option>
                ))}
              </select>
              <p id={LANGUAGE_HINT_ID} className="mt-1 text-[12px] leading-4 text-muted">
                Auto switches by itself when it hears another language, and downloads up to {SMALL_MODEL_MB} MB more the first time. Tasks are written in English.
              </p>
              <label className="mt-3 flex min-h-6 cursor-pointer items-center gap-2 text-[14px] leading-5 text-ink">
                <input
                  type="checkbox"
                  checked={hindi}
                  onChange={(e) => {
                    const on = e.target.checked;
                    hindiRef.current = on;
                    setHindi(on);
                    try {
                      localStorage.setItem(HINDI_KEY, on ? '1' : '0');
                    } catch {
                      // Storage blocked: applies to this recording only.
                    }
                  }}
                  className="size-4 accent-[var(--accent)]"
                />
                I also speak Hindi or Hinglish
              </label>
              {hindi && extra.hinglish.phase === 'idle' && cached === false && (
                <p className="mt-1 text-[12px] leading-4 text-muted">Adds a {HINGLISH_MODEL_MB} MB download the first time.</p>
              )}
              <div className="mt-4">
                <p className="mb-1 text-[12px] font-medium leading-4 text-muted">If people speak another language, show the transcript in</p>
                <Segmented<TranscriptView>
                  label="Transcript language"
                  layoutId="record-transcript-language"
                  value={transcriptView}
                  onChange={setTranscriptView}
                  options={[
                    { value: 'spoken', label: 'Their language' },
                    { value: 'english', label: 'English' },
                    { value: 'both', label: 'Both' },
                  ]}
                  className="w-full"
                />
              </div>
            </div>
          </>
        )}
        <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:justify-end">
          <Button variant="ghost" size="lg" onClick={requestClose}>
            {counting ? 'Do not record' : 'Not now'}
          </Button>
          <Button ref={startRef} variant="primary" size="lg" disabled={waiting || connecting || (mode === 'call' && !canCall)} onClick={() => void start()}>
            {connecting ? 'Connecting' : waiting ? (mode === 'call' ? 'Waiting for the tab' : 'Waiting for microphone') : mode === 'call' ? 'Choose the call' : counting ? 'Start now' : 'Start recording'}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <>
      <Dialog open={open} onClose={requestClose} labelledBy={TITLE_ID} initialFocusRef={state.phase === 'ready' ? startRef : undefined}>
        <div className="relative">
          <div className="absolute -right-2 -top-2 z-10">
            <IconButton label="Close" tooltip={false} onClick={requestClose}>
              <X size={16} aria-hidden />
            </IconButton>
          </div>
          {body}
        </div>
      </Dialog>
      <Dialog open={confirmOpen} onClose={() => setConfirmOpen(false)} labelledBy={CONFIRM_ID} size="sm" initialFocusRef={keepRef}>
        <h2 id={CONFIRM_ID} className="text-[20px] font-medium leading-6 tracking-[-0.01em] text-ink">
          Discard this recording?
        </h2>
        <p className="mt-2 text-[14px] leading-5 text-muted">The audio has not been transcribed and will be lost.</p>
        <div className="mt-6 flex flex-wrap justify-end gap-2">
          <Button ref={keepRef} variant="secondary" onClick={() => setConfirmOpen(false)}>
            {state.phase === 'recording' ? 'Keep recording' : 'Keep transcribing'}
          </Button>
          <Button variant="danger" onClick={discard}>
            Discard
          </Button>
        </div>
      </Dialog>
    </>
  );
}

/** The language Whisper is using for this recording, once known. Announced politely. */
function LanguageLine({
  heard,
  extra,
  align = 'center',
}: {
  heard: { language: string; detected: boolean } | null;
  extra: Record<ExtraModel, ExtraState>;
  align?: 'center' | 'start';
}) {
  const other = heard && heard.language !== 'en' && heard.language !== 'hinglish' ? languageName(heard.language) : 'other language';
  const names: Record<ExtraModel, string> = { hinglish: 'Hindi and Hinglish', multilingual: other };
  const busy = (['hinglish', 'multilingual'] as const).find((m) => extra[m].phase === 'loading' && extra[m].loaded > 0);
  const failed = (['hinglish', 'multilingual'] as const).find((m) => extra[m].phase === 'error');
  let text = heard ? `Language: ${languageName(heard.language)}${heard.detected ? ' (detected)' : ''}` : '';
  if (busy) text = `Downloading ${names[busy]} support… ${pct(extra[busy])}%.`;
  else if (failed) text = `Could not download ${names[failed]} support. It will retry after you stop.`;
  return (
    <p
      role="status"
      className={cn('mt-2 min-h-4 text-[12px] leading-4 text-muted', align === 'center' ? 'text-center' : 'text-left')}
    >
      {text}
    </p>
  );
}

/** One muted line under the meter: background model download status. */
function ModelLine({ bg }: { bg: Background }) {
  let text: string;
  let pct: number | null = null;
  if (bg.ready) text = 'Speech model ready';
  else if (bg.error) text = 'Speech model download failed. You can retry after you stop.';
  else {
    text = `Speech model ${mb(bg.loaded)} of ${mb(bg.total)} MB`;
    pct = bg.total > 0 ? Math.min(1, bg.loaded / bg.total) : 0;
  }
  return (
    <div className="mt-4 flex items-center justify-center gap-2 text-[12px] leading-4 text-muted">
      <span className="font-mono tabular-nums">{text}</span>
      {pct !== null && (
        <span aria-hidden className="h-[2px] w-12 overflow-hidden rounded-full bg-sunken">
          <span className="block h-full origin-left bg-accent transition-transform duration-200 ease-out" style={{ transform: `scaleX(${pct})` }} />
        </span>
      )}
    </div>
  );
}
