// Decisions about a call's sound, kept apart from the Web Audio code so they can be tested in Node.

/** 'share': the browser's own tab picker. 'extension': tab capture started by the Deskmind extension. */
export type CallVia = 'share' | 'extension';

export type MixPlan = {
  /** Tab capture silences the tab for the user, so its sound must be played back. The picker does not. */
  playBack: boolean;
  /** Per-source gain. Two voices at once would clip at full scale, so each side leaves headroom. */
  tabGain: number;
  micGain: number;
  sides: 'both' | 'others';
};

/** Null when the shared tab or screen came without sound: there is no call to record. */
export function planMix({ via, tabTracks, micTracks }: { via: CallVia; tabTracks: number; micTracks: number }): MixPlan | null {
  if (tabTracks < 1) return null;
  const both = micTracks > 0;
  return { playBack: via === 'extension', tabGain: both ? 0.8 : 1, micGain: both ? 0.8 : 0, sides: both ? 'both' : 'others' };
}

/**
 * Whether this browser can share a tab with its sound. Safari and Firefox have getDisplayMedia but
 * never return audio, and there is no feature test for that, so Chromium is recognised by its own API.
 */
export function canShareTabAudio(env: { getDisplayMedia: boolean; chromium: boolean; mobile: boolean }): boolean {
  return env.getDisplayMedia && env.chromium && !env.mobile;
}

/** Joins 16 kHz blocks from sample `from` on. Blocks never change once recorded. */
export function joinFrom(blocks: readonly Float32Array[], total: number, from: number): Float32Array {
  const start = Math.max(0, Math.min(from, total));
  const out = new Float32Array(total - start);
  let at = 0;
  for (const b of blocks) {
    const end = at + b.length;
    if (end > start) {
      const skip = Math.max(0, start - at);
      out.set(skip ? b.subarray(skip) : b, at + skip - start);
    }
    at = end;
  }
  return out;
}
