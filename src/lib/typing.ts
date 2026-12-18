// D-15 typing reveal schedule. Pure: no DOM, no timers.

export const TYPE_RATE_MS = 12;
export const TYPE_CAP_MS = 400;
export const TYPE_STAGGER_MS = 60;
export const TYPE_ITEM_CAP = 12;
/** Fade duration for items past the cap. */
const FADE_MS = 150;

export type TypeSlot = { start: number; duration: number; perChar: number; typed: boolean };

/** One slot per item. Items overlap: item n starts at n * 60 ms whatever the others do. */
export function schedule(lengths: readonly number[]): TypeSlot[] {
  return lengths.map((len, i) => {
    const typed = i < TYPE_ITEM_CAP;
    const perChar = len * TYPE_RATE_MS > TYPE_CAP_MS ? TYPE_CAP_MS / len : TYPE_RATE_MS;
    const duration = len === 0 ? 0 : typed ? len * perChar : FADE_MS;
    return { start: i * TYPE_STAGGER_MS, duration, perChar, typed };
  });
}

/** Characters visible at `elapsedMs` after the batch started (0..length). Faded items show all at their start. */
export function charsAt(slot: TypeSlot, length: number, elapsedMs: number): number {
  const t = elapsedMs - slot.start;
  if (t < 0) return 0;
  if (!slot.typed || slot.perChar <= 0) return length;
  return Math.max(0, Math.min(length, Math.floor(t / slot.perChar)));
}

const revealed = new Set<string>();

/** Keys are `noteId:resultHash`. Revealed batches never retype. */
export function hasRevealed(key: string): boolean {
  return revealed.has(key);
}

export function markRevealed(key: string): void {
  revealed.add(key);
}
