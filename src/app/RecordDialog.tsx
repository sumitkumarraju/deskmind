// Record a meeting (D-03, WS-09). Loaded only through lazy() from Workspace, so this module, the
// speech client and the Whisper worker stay out of the initial /app bundle.
// Audio lives in memory only: the recorder drops its chunks on stop/discard, the 16 kHz PCM is
// kept in a ref solely so a failed download/transcription can be retried, and every exit path
// (success, discard, unmount) drops it. Nothing is uploaded or persisted.
// Live capture (S-01): while recording, every 8 s the new audio is transcribed on device and the
// uncommitted transcript tail is re-extracted, so tasks appear before Stop. It is best-effort;
// the full transcript produced on Stop is authoritative and goes through the normal review.
// Languages, automatic like dictation apps: every live slice is checked by a small detection model
// (Whisper tiny). English goes through fast tiny.en. When another language is heard, Whisper small
// is downloaded on demand (once, then cached) with a visible progress line; recording continues
// and the audio is buffered until small is ready. Small translates live slices to English for the
// engine; after Stop it transcribes the recording in the spoken language, then translates it as
// one piece (reusing the live slices was measured to drop sentences a slice cut in half). The
// picker is an optional override; English-only users never download small.
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Microphone, MicrophoneSlash, Prohibit, WarningCircle, WaveformSlash, X } from '@phosphor-icons/react';
import { Button } from '../components/ui/Button.tsx';
import { Dialog } from '../components/ui/Dialog.tsx';
import { ErrorState } from '../components/ui/ErrorState.tsx';
import { IconButton } from '../components/ui/IconButton.tsx';
import { StepList } from '../components/ui/StepList.tsx';
import { cn } from '../lib/cn.ts';
import { formatDuration } from '../lib/format.ts';
import { prefersReducedMotion } from '../lib/platform.ts';
import { navigate } from '../lib/router.ts';
import { formatRoute } from '../lib/routes.ts';
import { createNote, getState } from '../lib/store.ts';
import { todayIso } from '../engine/dates.ts';
import { extract } from '../engine/client.ts';
import { findGaps, resolveBackReferences, type GapInput } from '../engine/gaps.ts';
import { appendSlice, createLive, mergeLive, type LiveItem, type LiveState } from '../engine/incremental.ts';
import { toast } from '../lib/toast.ts';
import { closeRecord, requestAutoExtract, requestImport } from '../lib/ui.ts';
import { MAX_RECORD_SEC, MODEL_MB, SILENCE_RMS, SMALL_MODEL_MB, WARN_AT_SEC, isSilent, recordingNoteTitle, rms, suspiciousTranscript } from '../speech/audio.ts';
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
import {
  LANGUAGE_CHOICES,
  classifyDetection,
  composeNoteBody,
  languageForWorker,
  languageName,
  type LanguageChoice,
} from '../speech/languages.ts';
import { GapCoach } from './GapCoach.tsx';
import { LiveCapture } from './LiveCapture.tsx';
import { initialRecordState, needsDiscardConfirm, recordReducer, stepsFor, type RecordErrorKind } from './recordMachine.ts';

const TITLE_ID = 'record-title';
const LANGUAGE_ID = 'record-language';
const LANGUAGE_HINT_ID = 'record-language-hint';
const CONFIRM_ID = 'record-discard-title';
const BAR_COUNT = 24;
const CLOSE_MS = 150;
/** Live capture cadence and the minimum new audio worth transcribing (3 s at 16 kHz). */
const LIVE_EVERY_MS = 8000;
const LIVE_MIN_SAMPLES = 48_000;

/**
 * Drops Whisper's non-speech tags such as [BLANK_AUDIO] or (music) from a live slice, and the
 * ellipses it adds where audio was cut mid-sentence (they would read as a sentence break).
 */
function cleanSlice(text: string): string {
  return text
    .replace(/\[[^\]]*\]|\([^)]*\)/g, ' ')
    .replace(/^\s*(?:\.{2,}|…)\s*/, '')
    .replace(/\s*(?:\.{2,}|…)\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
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
const BAR_SHAPE = Array.from({ length: BAR_COUNT }, (_, i) => 0.55 + 0.45 * Math.abs(Math.sin(i * 1.7 + 0.4)));

type Background = { loaded: number; total: number; ready: boolean; error: boolean };
/** The on-demand Whisper small download, for non-English speech. */
type SmallState = { phase: 'idle' | 'loading' | 'ready' | 'error'; loaded: number; total: number };
const pct = (s: SmallState) => (s.total > 0 ? Math.min(100, Math.floor((s.loaded / s.total) * 100)) : 0);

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
  silent: {
    heading: 'No speech detected',
    body: 'The recording was silent or too quiet. Move closer to the microphone and record again.',
    action: 'Record again',
    icon: WaveformSlash,
  },
};

function errorKindFor(e: unknown): RecordErrorKind {
  if (e instanceof RecordError) {
    if (e.code === 'denied') return 'denied';
    if (e.code === 'unsupported') return 'unsupported';
    // 'no-mic' and unknown capture failures share the closest copy.
    return 'no-mic';
  }
  return 'no-mic';
}

const mb = (bytes: number) => Math.round(bytes / 1e6);

export default function RecordDialog({ onClose }: { onClose(): void }) {
  const [state, dispatch] = useReducer(recordReducer, initialRecordState);
  const [open, setOpen] = useState(true);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [bg, setBg] = useState<Background>({ loaded: 0, total: MODEL_MB * 1e6, ready: false, error: false });
  const [choice, setChoice] = useState<LanguageChoice>('auto');
  /** Language of the current recording: picked, or detected by the first live slice / the final pass. */
  const [heard, setHeard] = useState<{ language: string; detected: boolean } | null>(null);
  /** After Stop: the English translation pass is running. */
  const [translating, setTranslating] = useState(false);
  const choiceRef = useRef<LanguageChoice>('auto');
  /** Non-English language heard in this recording (tiny's guess, or small's once it has run). */
  const otherRef = useRef<string | null>(null);
  /** The language Whisper small itself detected, which is more reliable than tiny's guess. */
  const smallLangRef = useRef<string | null>(null);
  const defaultsRef = useRef<Promise<void> | null>(null);
  // On-demand Whisper small: download state for the "Downloading Hindi support… N%" line.
  const [small, setSmall] = useState<SmallState>({ phase: 'idle', loaded: 0, total: SMALL_MODEL_MB * 1e6 });
  const smallRef = useRef(small);
  const smallLoadRef = useRef<Promise<void> | null>(null);

  const mounted = useRef(true);
  const recorderRef = useRef<Recorder | null>(null);
  const pcmRef = useRef<Float32Array | null>(null);
  const durationRef = useRef(0);
  const bgRef = useRef(bg);
  const transcribingRef = useRef(false);
  const stoppingRef = useRef(false);
  const keepRef = useRef<HTMLButtonElement>(null);
  const startRef = useRef<HTMLButtonElement>(null);

  // Live capture state. The busy flag keeps a single live job in flight (T-03-07).
  const liveRef = useRef<LiveState>(createLive());
  const liveSampleRef = useRef(0);
  const liveBusyRef = useRef(false);
  const liveJobRef = useRef<Promise<void> | null>(null);
  const [live, setLive] = useState<LiveState>(() => createLive());
  // Gap coach (F-1): back-reference fills live in a ref for the async loop, mirrored to state for render.
  const overridesRef = useRef<Map<string, { owner: string | null; due: string | null }>>(new Map());
  const [overrides, setOverrides] = useState<GapOverrides>(() => new Map());
  const liveGaps = useMemo(() => findGaps(live.items.map((i) => gapInput(i, overrides))), [live, overrides]);

  // Live meter nodes (written from rAF, never through React state).
  const timerRef = useRef<HTMLSpanElement>(null);
  const warnRef = useRef<HTMLParagraphElement>(null);
  const glowRef = useRef<HTMLDivElement>(null);
  const barsRef = useRef<HTMLDivElement>(null);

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

  const updateSmall = useCallback((patch: Partial<SmallState>) => {
    const prev = smallRef.current;
    const next = { ...prev, ...patch };
    smallRef.current = next;
    if (next.phase !== prev.phase || pct(next) !== pct(prev)) {
      if (mounted.current) setSmall(next);
    }
  }, []);

  /** Starts (once) the on-demand Whisper small download. The browser caches it for next time. */
  const ensureSmall = useCallback((): Promise<void> => {
    if (smallLoadRef.current) return smallLoadRef.current;
    updateSmall({ phase: 'loading' });
    const p = preloadModel('multilingual', {
      onDownload: (loaded, total) => updateSmall({ loaded, total: total > 0 ? total : smallRef.current.total }),
    }).then(
      () => updateSmall({ phase: 'ready' }),
      (e: unknown) => {
        smallLoadRef.current = null;
        const msg = e instanceof Error ? e.message : String(e);
        if (msg !== 'cancelled') updateSmall({ phase: 'error' });
        throw e;
      },
    );
    smallLoadRef.current = p;
    p.catch(() => {});
    return p;
  }, [updateSmall]);

  const dropAudio = useCallback(() => {
    pcmRef.current = null;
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
    void Promise.all([isModelCached('english'), isModelCached('detect')]).then(([a, b]) => {
      if (mounted.current) dispatch({ type: 'cached', cached: a && b });
    });
  }, [updateBg]);

  // Unmount: always release the microphone and drop audio.
  useEffect(
    () => () => {
      mounted.current = false;
      recorderRef.current?.discard();
      recorderRef.current = null;
      pcmRef.current = null;
      if (transcribingRef.current) {
        transcribingRef.current = false;
        cancelTranscription();
      }
    },
    [],
  );

  const runTranscription = useCallback(async () => {
    const pcm = pcmRef.current;
    if (!pcm) return;
    if (bgRef.current.error) {
      dispatch({ type: 'fail', kind: 'download', keepAudio: true });
      return;
    }
    transcribingRef.current = true;
    let original: string;
    let english: string;
    let language: string;
    const progress: SpeechEvents = {
      onProgress: (done, total) => {
        if (mounted.current) dispatch({ type: 'progress', done, total });
      },
    };
    try {
      await loadDefaults();
      if (!mounted.current) return;
      const picked = languageForWorker(choiceRef.current);
      // Which path: the picked language, else what live slices heard, else one check of the start.
      let other = picked && picked !== 'en' ? picked : picked === 'en' ? null : otherRef.current;
      if (!picked && !other && rms(pcm.subarray(0, 30 * 16000)) >= SILENCE_RMS / 4) {
        const d = await detectLanguage(pcm.slice(0, 30 * 16000));
        if (classifyDetection(d) === 'other') other = d.language;
      }
      if (!mounted.current) return;
      if (!other) {
        // English: fast tiny.en. Transfer a copy; the original stays for retries.
        setHeard({ language: 'en', detected: !picked });
        const spoken = await transcribe(new Float32Array(pcm), { model: 'english', language: null, task: 'transcribe' }, progress);
        original = spoken.text;
        english = original;
        language = 'en';
      } else {
        otherRef.current = other;
        setHeard({ language: smallLangRef.current ?? other, detected: !picked });
        await ensureSmall();
        if (!mounted.current) return;
        // Small names the language itself unless the user picked one or a live slice already did.
        const spoken = await transcribe(
          new Float32Array(pcm),
          { model: 'multilingual', language: picked ?? smallLangRef.current, task: 'transcribe' },
          {
            ...progress,
            onLanguage: (lang, detected) => {
              if (mounted.current) setHeard({ language: lang, detected });
            },
          },
        );
        original = spoken.text;
        language = spoken.language;
        english = language === 'en' ? original : '';
        if (language !== 'en' && mounted.current) {
          setTranslating(true);
          try {
            english = cleanSlice((await transcribe(new Float32Array(pcm), { model: 'multilingual', language, task: 'translate' })).text);
          } finally {
            if (mounted.current) setTranslating(false);
          }
        }
      }
    } catch (e) {
      transcribingRef.current = false;
      if (!mounted.current) return;
      const msg = e instanceof Error ? e.message : String(e);
      if (msg === 'cancelled') return;
      if (msg.startsWith('download:')) {
        updateBg({ error: true, ready: false });
        dispatch({ type: 'fail', kind: 'download', keepAudio: true });
      } else {
        dispatch({ type: 'fail', kind: 'transcribe', keepAudio: true });
      }
      return;
    }
    transcribingRef.current = false;
    if (!mounted.current) return;
    if (suspiciousTranscript(original, durationRef.current)) {
      dropAudio();
      dispatch({ type: 'fail', kind: 'silent' });
      return;
    }
    dispatch({ type: 'creating' });
    const note = createNote(recordingNoteTitle(new Date()), composeNoteBody({ original, english, language }));
    requestAutoExtract(note.id);
    navigate(formatRoute({ view: 'note', id: note.id, decisionStart: null, query: null }));
    dropAudio();
    dispatch({ type: 'finished', noteId: note.id });
    toast({ text: 'Transcript ready. Audio was not saved.' });
    finish();
  }, [dropAudio, ensureSmall, finish, loadDefaults, updateBg]);

  const start = useCallback(async () => {
    dispatch({ type: 'start' });
    // Download (or load from cache) the default models while the user talks.
    if (!bgRef.current.ready) void loadDefaults().catch(() => {});
    // A picked non-English language needs small straight away.
    const picked = languageForWorker(choiceRef.current);
    if (picked && picked !== 'en') void ensureSmall().catch(() => {});
    let rec: Recorder;
    try {
      rec = await startRecording();
    } catch (e) {
      if (mounted.current) dispatch({ type: 'fail', kind: errorKindFor(e) });
      return;
    }
    if (!mounted.current) {
      rec.discard();
      return;
    }
    recorderRef.current = rec;
    stoppingRef.current = false;
    liveRef.current = createLive();
    liveSampleRef.current = 0;
    otherRef.current = picked && picked !== 'en' ? picked : null;
    smallLangRef.current = otherRef.current;
    setHeard(picked ? { language: picked, detected: false } : null);
    setLive(liveRef.current);
    overridesRef.current = new Map();
    setOverrides(new Map());
    dispatch({ type: 'granted', at: Date.now() });
  }, [ensureSmall, loadDefaults]);

  const stop = useCallback(async () => {
    const rec = recorderRef.current;
    if (!rec || stoppingRef.current) return;
    stoppingRef.current = true;
    recorderRef.current = null;
    // Move straight to the step list; decoding the audio happens behind it.
    dispatch({ type: 'stop', durationSec: Math.min(rec.elapsedSec(), MAX_RECORD_SEC) });
    const b = bgRef.current;
    if (b.ready) dispatch({ type: 'modelReady' });
    else if (b.loaded > 0) dispatch({ type: 'download', loaded: b.loaded, total: b.total });
    let res: { pcm: Float32Array; durationSec: number; peakRms: number };
    try {
      res = await rec.stop();
    } catch {
      if (mounted.current) dispatch({ type: 'fail', kind: 'transcribe' });
      return;
    }
    if (!mounted.current) return;
    if (isSilent(res.durationSec, res.peakRms)) {
      dispatch({ type: 'fail', kind: 'silent' });
      return;
    }
    // The speech worker runs one job at a time: let an in-flight live slice finish first so the
    // final transcription never sees 'busy'.
    const pendingLive = liveJobRef.current;
    if (pendingLive) await pendingLive;
    if (!mounted.current) return;
    pcmRef.current = res.pcm;
    durationRef.current = res.durationSec;
    void runTranscription();
  }, [runTranscription]);

  /** One live capture step: snapshot new audio, transcribe it, re-extract the open tail. */
  const liveTick = useCallback(() => {
    const rec = recorderRef.current;
    if (!rec || liveBusyRef.current || !bgRef.current.ready || transcribingRef.current) return;
    liveBusyRef.current = true;
    const job = (async () => {
      try {
        const { pcm, endSample } = await rec.snapshot(liveSampleRef.current);
        if (pcm.length < LIVE_MIN_SAMPLES || !mounted.current || recorderRef.current !== rec) return;
        const picked = languageForWorker(choiceRef.current);
        let other: string | null = picked && picked !== 'en' ? picked : null;
        if (!picked) {
          // Waiting for small: keep buffering (the next tick takes everything since liveSampleRef).
          if (otherRef.current && smallRef.current.phase !== 'ready') return;
          other = otherRef.current;
          // Check every slice, so a meeting that switches language is caught. Quiet slices keep the current path.
          if (rms(pcm) >= SILENCE_RMS / 4) {
            const d = await detectLanguage(pcm.slice(0, 30 * 16000));
            if (!mounted.current || recorderRef.current !== rec) return;
            const kind = classifyDetection(d);
            if (kind === 'other') other = d.language;
            else if (kind === 'en') other = null;
          }
        }
        let slice;
        if (other) {
          if (!otherRef.current) otherRef.current = other;
          setHeard({ language: smallLangRef.current ?? other, detected: !picked });
          void ensureSmall().catch(() => {});
          if (smallRef.current.phase !== 'ready') return;
          // English for the engine; small names the language on its first slice.
          slice = await transcribe(pcm, { model: 'multilingual', language: picked ?? smallLangRef.current, task: 'translate' });
          if (!mounted.current || recorderRef.current !== rec) return;
          if (!smallLangRef.current && slice.language !== 'en') {
            smallLangRef.current = slice.language;
            otherRef.current = slice.language;
            setHeard({ language: slice.language, detected: !picked });
          }
        } else {
          if (!picked) setHeard({ language: 'en', detected: true });
          slice = await transcribe(pcm, { model: 'english', language: null, task: 'transcribe' });
          if (!mounted.current || recorderRef.current !== rec) return;
        }
        const text = cleanSlice(slice.text);
        liveSampleRef.current = endSample;
        if (!text) return;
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
        if (fresh && next.items.length > 0) {
          const opts = { roster: getState().members, meetingDate: todayIso() };
          let inputs: readonly GapInput[] = next.items.map((i) => gapInput(i, overridesRef.current));
          let changed = false;
          for (const sentence of fresh.split(/(?<=[.!?])\s+/)) {
            const resolved = resolveBackReferences(inputs, sentence, opts);
            if (resolved === inputs) continue;
            inputs = resolved;
            changed = true;
          }
          if (changed) {
            const map = new Map(overridesRef.current);
            for (const g of inputs) if (g.owner || g.due) map.set(g.id, { owner: g.owner, due: g.due });
            overridesRef.current = map;
            setOverrides(map);
          }
        }
      } catch {
        // Best-effort: the full pass on Stop is authoritative.
      } finally {
        liveBusyRef.current = false;
        liveJobRef.current = null;
      }
    })();
    liveJobRef.current = job;
  }, [ensureSmall]);

  const stopRef = useRef(stop);
  useEffect(() => {
    stopRef.current = stop;
  }, [stop]);

  const retry = useCallback(async () => {
    if (!pcmRef.current) {
      dispatch({ type: 'reset' });
      return;
    }
    const download = state.phase === 'error' && state.kind === 'download';
    dispatch({ type: 'stop', durationSec: durationRef.current });
    if (download) {
      updateBg({ error: false, loaded: 0 });
      try {
        await loadDefaults();
      } catch (e) {
        if (!mounted.current) return;
        const msg = e instanceof Error ? e.message : String(e);
        if (msg === 'cancelled') return;
        updateBg({ error: true });
        dispatch({ type: 'fail', kind: 'download', keepAudio: true });
        return;
      }
      if (!mounted.current) return;
    } else if (bgRef.current.ready) {
      dispatch({ type: 'modelReady' });
    }
    void runTranscription();
  }, [loadDefaults, runTranscription, state, updateBg]);

  const discard = useCallback(() => {
    recorderRef.current?.discard();
    recorderRef.current = null;
    if (state.phase === 'transcribing' || transcribingRef.current) {
      transcribingRef.current = false;
      cancelTranscription();
    }
    dropAudio();
    finish();
  }, [dropAudio, finish, state.phase]);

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
      case 'unsupported':
        requestImport();
        closeRecord();
        navigate('/app');
        return;
      case 'download':
      case 'transcribe':
        if (state.canRetryTranscription && pcmRef.current) {
          void retry();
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
    const loop = (now: number) => {
      const rec = recorderRef.current;
      if (!rec) return;
      const elapsed = rec.elapsedSec();
      const level = rec.level();
      if (timerRef.current) timerRef.current.textContent = formatDuration(elapsed);
      if (!warned && elapsed >= WARN_AT_SEC) {
        warned = true;
        timerRef.current?.classList.add('text-danger');
        if (warnRef.current) warnRef.current.hidden = false;
      }
      const bars = barsRef.current?.children;
      if (bars) {
        if (reduced) {
          const el = bars[0] as HTMLElement | undefined;
          if (el) el.style.opacity = String(0.25 + 0.75 * level);
        } else {
          for (let i = 0; i < bars.length; i++) {
            const wobble = 0.85 + 0.15 * Math.sin(now / 180 + i * 0.9);
            const v = Math.max(0.06, Math.min(1, level * BAR_SHAPE[i] * wobble * 1.4));
            (bars[i] as HTMLElement).style.transform = `scaleY(${v.toFixed(3)})`;
          }
        }
      }
      if (glowRef.current && !reduced) glowRef.current.style.transform = `scale(${(0.9 + 0.25 * level).toFixed(3)})`;
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    // rAF pauses in background tabs; the 30:00 cap must still hold there.
    const cap = window.setInterval(() => {
      const rec = recorderRef.current;
      if (rec && rec.elapsedSec() >= MAX_RECORD_SEC) void stopRef.current();
    }, 1000);
    return () => {
      cancelAnimationFrame(raf);
      window.clearInterval(cap);
    };
  }, [recording, reduced]);

  // Live capture loop; cleared on stop, discard and unmount (the phase leaves 'recording').
  useEffect(() => {
    if (!recording) return undefined;
    const id = window.setInterval(liveTick, LIVE_EVERY_MS);
    return () => window.clearInterval(id);
  }, [recording, liveTick]);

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
          Recording stops at 30:00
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
          <div ref={barsRef} aria-hidden className="relative flex h-10 items-center gap-[4px]">
            {(reduced ? [0] : BAR_SHAPE).map((_, i) => (
              <span
                key={i}
                className={cn('block h-10 rounded-[2px] bg-accent', reduced ? 'w-[24px] opacity-25' : 'w-[3px]')}
                style={reduced ? undefined : { transform: 'scaleY(0.06)' }}
              />
            ))}
          </div>
        </div>
        <ModelLine bg={bg} />
        <LanguageLine heard={heard} small={small} />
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
          Record a meeting
        </h2>
        <div className="mt-6">
          <StepList steps={steps} />
        </div>
        <LanguageLine heard={heard} small={small} translating={translating} align="start" />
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
          Record a meeting
        </h2>
        {waiting ? (
          <p className="mt-2 text-[14px] leading-5 text-muted" role="status">
            Allow microphone access in your browser to start.
          </p>
        ) : (
          <>
            <p className="mt-2 text-[14px] leading-5 text-muted">
              Audio stays on this device. A speech model running in this tab turns it into text, then Deskmind finds the tasks.
            </p>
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
                Auto switches when it hears another language and downloads {SMALL_MODEL_MB} MB more the first time. Tasks are written in English; the note keeps what was said.
              </p>
            </div>
          </>
        )}
        <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:justify-end">
          <Button variant="ghost" size="lg" onClick={requestClose}>
            Not now
          </Button>
          <Button ref={startRef} variant="primary" size="lg" disabled={waiting} onClick={() => void start()}>
            {waiting ? 'Waiting for microphone' : 'Start recording'}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <>
      <Dialog open={open} onClose={requestClose} labelledBy={TITLE_ID} initialFocusRef={state.phase === 'ready' ? startRef : undefined}>
        <div className="relative">
          <IconButton label="Close" tooltip={false} onClick={requestClose} className="absolute -right-2 -top-2 z-10">
            <X size={16} aria-hidden />
          </IconButton>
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
  small,
  translating = false,
  align = 'center',
}: {
  heard: { language: string; detected: boolean } | null;
  small: SmallState;
  translating?: boolean;
  align?: 'center' | 'start';
}) {
  const name = heard && heard.language !== 'en' ? languageName(heard.language) : 'other language';
  let text = heard ? `Language: ${languageName(heard.language)}${heard.detected ? ' (detected)' : ''}${translating ? '. Translating to English' : ''}` : '';
  if (small.phase === 'loading') text = `Downloading ${name} support… ${pct(small)}%. Recording continues.`;
  else if (small.phase === 'error') text = `Could not download ${name} support. It will retry after you stop.`;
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
