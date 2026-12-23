// Records a call: the meeting tab's sound mixed with the microphone, as 16 kHz mono in memory.
// Two ways in: the browser's tab picker (getDisplayMedia) and a stream id from the Deskmind
// extension (tabCapture). Nothing is encoded, stored or uploaded; stop() and discard() drop it all.
//
// Two audio contexts on purpose: one at 16 kHz for the speech models, so a long call never has to
// be decoded or resampled again, and one at the device rate that plays a captured tab back to the
// user at full quality. Both are created after the capture starts: a background tab may not run an
// AudioContext until the page is capturing.
import { recordingContext } from '../recordingContext.ts';
import { SAMPLE_RATE, rms, smoothLevel } from '../../speech/audio.ts';
import { canShareTabAudio, dropBefore, joinFrom, planMix, type MixPlan } from './mix.ts';
import tapUrl from './tap.worklet.ts?worker&url';

export type CallCaptureError = 'unsupported' | 'cancelled' | 'no-tab-audio' | 'failed';

export class CallError extends Error {
  readonly code: CallCaptureError;
  constructor(code: CallCaptureError, message?: string) {
    super(message ?? code);
    this.name = 'CallError';
    this.code = code;
  }
}

/**
 * Same shape as the microphone recorder in the speech client, so the record flow can drive either.
 * One difference: snapshot(from) lets go of everything before `from`, which the caller already has.
 * A call can run for hours, and this way it holds seconds of audio, not all of it. stop() returns
 * what is left; `startSample` is its position in the recording.
 */
export type CallRecorder = {
  stop(): Promise<{ pcm: Float32Array; durationSec: number; peakRms: number; startSample: number }>;
  discard(): void;
  level(): number;
  elapsedSec(): number;
  snapshot(fromSample: number): Promise<{ pcm: Float32Array; endSample: number }>;
};

/** Calls run longer than room recordings, and their audio is not kept, so the limit is higher: 2 hours. */
export const MAX_CALL_SEC = 7200;

export type CallSource = { via: 'share' } | { via: 'extension'; streamId: string };

export type CallEvents = {
  /** 'asking' while the browser asks for the microphone; the call itself is already being recorded. */
  onMic?: (state: 'asking' | 'on' | 'off') => void;
  /** The tab was closed, or sharing was stopped from the browser's own bar. */
  onEnded?: () => void;
};

export function callSupported(): boolean {
  if (typeof navigator === 'undefined' || typeof AudioWorkletNode === 'undefined') return false;
  const ua = (navigator as Navigator & { userAgentData?: { mobile: boolean } }).userAgentData;
  return canShareTabAudio({
    getDisplayMedia: typeof navigator.mediaDevices?.getDisplayMedia === 'function',
    chromium: ua !== undefined,
    mobile: ua?.mobile ?? false,
  });
}

function stopAll(stream: MediaStream | null): void {
  for (const t of stream?.getTracks() ?? []) t.stop();
}

async function openTab(source: CallSource): Promise<MediaStream> {
  if (source.via === 'extension') {
    const constraints = { audio: { mandatory: { chromeMediaSource: 'tab', chromeMediaSourceId: source.streamId } } };
    // Chromium-only constraint names, so the DOM types do not know them.
    return navigator.mediaDevices.getUserMedia(constraints as unknown as MediaStreamConstraints);
  }
  const options = {
    // The picker requires video; the video track is dropped as soon as the tab is chosen.
    video: { displaySurface: 'browser' },
    audio: { suppressLocalAudioPlayback: false },
    selfBrowserSurface: 'exclude',
    systemAudio: 'include',
  };
  return navigator.mediaDevices.getDisplayMedia(options as DisplayMediaStreamOptions);
}

async function running(ctx: AudioContext): Promise<void> {
  if (ctx.state === 'running') return;
  await Promise.race([ctx.resume(), new Promise((r) => setTimeout(r, 2000))]);
  if ((ctx.state as string) !== 'running') throw new CallError('failed', 'audio is blocked in this tab');
}

async function micWillAsk(): Promise<boolean> {
  try {
    return (await navigator.permissions.query({ name: 'microphone' as PermissionName })).state === 'prompt';
  } catch {
    return false;
  }
}

export async function startCall(source: CallSource, events: CallEvents = {}): Promise<CallRecorder> {
  if (source.via === 'share' && !callSupported()) throw new CallError('unsupported');

  let tab: MediaStream;
  try {
    tab = await openTab(source);
  } catch (e) {
    const name = e instanceof Error ? e.name : '';
    throw new CallError(source.via === 'share' && name === 'NotAllowedError' ? 'cancelled' : 'failed', String(e));
  }
  for (const t of tab.getVideoTracks()) t.stop();

  const plan: MixPlan | null = planMix({ via: source.via, tabTracks: tab.getAudioTracks().length, micTracks: 0 });
  if (!plan) {
    stopAll(tab);
    throw new CallError('no-tab-audio');
  }

  let playback: AudioContext | null = null;
  let mixer: AudioContext | null = null;
  let mic: MediaStream | null = null;
  let closed = false;
  let blocks: Float32Array[] = [];
  let base = 0;
  let total = 0;
  let peakRms = 0;
  let target = 0;
  let smoothed = 0;
  let lastLevelAt = performance.now();
  let onBlock: (() => void) | null = null;

  const teardown = () => {
    closed = true;
    stopAll(tab);
    stopAll(mic);
    void playback?.close().catch(() => {});
    void mixer?.close().catch(() => {});
  };

  let ctx: AudioContext;
  let tabGain: GainNode;
  let tap: AudioWorkletNode;
  try {
    if (plan.playBack) {
      // First, so the user hears the call again as soon as possible.
      playback = new AudioContext();
      playback.createMediaStreamSource(tab).connect(playback.destination);
      await running(playback);
    }
    ctx = mixer = recordingContext({ sampleRate: SAMPLE_RATE });
    await running(ctx);
    await ctx.audioWorklet.addModule(tapUrl);
    tap = new AudioWorkletNode(ctx, 'deskmind-tap', { numberOfInputs: 1, numberOfOutputs: 0 });
    tabGain = ctx.createGain();
    tabGain.gain.value = plan.tabGain;
    ctx.createMediaStreamSource(tab).connect(tabGain).connect(tap);
  } catch (e) {
    teardown();
    throw e instanceof CallError ? e : new CallError('failed', String(e));
  }

  tap.port.onmessage = (e: MessageEvent<Float32Array>) => {
    if (closed) return;
    blocks.push(e.data);
    total += e.data.length;
    const r = rms(e.data);
    if (r > peakRms) peakRms = r;
    target = Math.min(1, r * 4);
    onBlock?.();
  };

  for (const t of tab.getAudioTracks()) {
    t.addEventListener('ended', () => {
      if (!closed) events.onEnded?.();
    });
  }

  // The microphone joins when it is ready. Without one, the other side is still recorded.
  const addMic = async () => {
    if (await micWillAsk()) events.onMic?.('asking');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      if (closed) {
        stopAll(stream);
        return;
      }
      mic = stream;
      const both = planMix({ via: source.via, tabTracks: 1, micTracks: stream.getAudioTracks().length });
      const gain = ctx.createGain();
      gain.gain.value = both?.micGain ?? 0;
      if (both) tabGain.gain.value = both.tabGain;
      ctx.createMediaStreamSource(stream).connect(gain).connect(tap);
      stream.getAudioTracks()[0]?.addEventListener('ended', () => {
        if (!closed) events.onMic?.('off');
      });
      events.onMic?.('on');
    } catch {
      if (!closed) events.onMic?.('off');
    }
  };
  void addMic();

  return {
    level() {
      if (closed) return 0;
      const now = performance.now();
      smoothed = smoothLevel(smoothed, target, now - lastLevelAt);
      lastLevelAt = now;
      return smoothed;
    },
    elapsedSec: () => total / SAMPLE_RATE,
    async snapshot(fromSample) {
      if (closed) throw new CallError('failed', 'already stopped');
      base = dropBefore(blocks, base, fromSample);
      return { pcm: joinFrom(blocks, total, fromSample, base), endSample: total };
    },
    async stop() {
      if (closed) throw new CallError('failed', 'already stopped');
      // Blocks arrive every 0.1 s: wait for the one being filled, so the last word is not clipped.
      await Promise.race([new Promise<void>((resolve) => (onBlock = resolve)), new Promise((resolve) => setTimeout(resolve, 200))]);
      if (closed) throw new CallError('failed', 'already stopped');
      teardown();
      const pcm = joinFrom(blocks, total, base, base);
      blocks = [];
      return { pcm, durationSec: total / SAMPLE_RATE, peakRms, startSample: base };
    },
    discard() {
      if (closed) return;
      teardown();
      blocks = [];
      total = 0;
    },
  };
}
