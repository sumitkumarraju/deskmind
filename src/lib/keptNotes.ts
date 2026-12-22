// "Keep on this device" at sign-out leaves an account's notes in this browser. The extension's panel
// must not list them for whoever comes next, so their ids are remembered per account and hidden from
// everyone else until that account signs in again. Pure: storage is injected.
import type { KV } from './persist.ts';

export const KEPT_KEY = 'deskmind:kept-notes';
type Kept = Record<string, string[]>;

function read(kv: Pick<KV, 'getItem'>): Kept {
  try {
    const v: unknown = JSON.parse(kv.getItem(KEPT_KEY) ?? '{}');
    if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
    return Object.fromEntries(Object.entries(v).filter((e): e is [string, string[]] => Array.isArray(e[1]) && e[1].every((x) => typeof x === 'string')));
  } catch {
    return {};
  }
}

/** Ids of notes that belong to another account than the one signed in now (null: a guest). */
export function hiddenNotes(kv: Pick<KV, 'getItem'>, userId: string | null): Set<string> {
  return new Set(Object.entries(read(kv)).flatMap(([owner, ids]) => (owner === userId ? [] : ids)));
}

/** Called when `userId` leaves and its notes stay. */
export function rememberKept(kv: Pick<KV, 'getItem' | 'setItem'>, userId: string, noteIds: readonly string[]): void {
  const others = hiddenNotes(kv, userId);
  try {
    kv.setItem(KEPT_KEY, JSON.stringify({ ...read(kv), [userId]: noteIds.filter((id) => !others.has(id)) }));
  } catch {
    // Storage full or blocked: extensionHistory still sends an empty list at sign-out.
  }
}
