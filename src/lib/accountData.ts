// Which local data belongs to a signed-in account, and when it must leave the device (04 review HI-02).
// Pure: storage is injected. store.clearAccountData() does the actual reset.
//
// - Sign-out offers "Remove from this device" (default) or "Keep on this device".
// - An account signed in without "Remember me" is tab-scoped: its id is kept under EPHEMERAL_KEY,
//   and the next start by anyone else (a guest, another account) clears the workspace, unless a tab
//   holding that account is still open (it holds a Web Lock named accountLockName(id)).
import type { KV } from './persist.ts';

export const EPHEMERAL_KEY = 'deskmind:ephemeral-owner';
const PREFIX = 'deskmind:';
/** Device preferences and the current sign-in, never account data. */
const KEEP = new Set(['deskmind:session', 'deskmind:account-used', 'deskmind:auth-store', 'deskmind:tour-seen', 'deskmind:theme']);

export const accountLockName = (userId: string) => `deskmind-account:${userId}`;

/** Every deskmind: key that holds workspace or team data (notes, tasks, sync state, owner, filters). */
export function accountKeys(kv: Pick<KV, 'key' | 'length'>): string[] {
  const out: string[] = [];
  try {
    for (let i = 0; i < kv.length; i++) {
      const k = kv.key(i);
      if (k && k.startsWith(PREFIX) && !KEEP.has(k)) out.push(k);
    }
  } catch {
    // blocked storage: nothing readable to clear
  }
  return out;
}

/** Records whether this account's local data lives only as long as its tab session. */
export function markSessionScope(kv: Pick<KV, 'getItem' | 'setItem' | 'removeItem'>, userId: string, remember: boolean): void {
  try {
    if (!remember) kv.setItem(EPHEMERAL_KEY, userId);
    else if (kv.getItem(EPHEMERAL_KEY) === userId) kv.removeItem(EPHEMERAL_KEY);
  } catch {
    // blocked storage: there is no stored workspace either
  }
}

/** "Keep on this device" at sign-out: the data is no longer tab-scoped. */
export function keepOnDevice(kv: Pick<KV, 'removeItem'>): void {
  try {
    kv.removeItem(EPHEMERAL_KEY);
  } catch {
    // blocked storage
  }
}

/**
 * True when the workspace belongs to a not-remembered account whose tab session is gone and someone
 * else (a guest, another account) is starting: that account's data must not be shown to them.
 */
export function orphanedEphemeralOwner(
  kv: Pick<KV, 'getItem'>,
  currentUserId: string | null,
  heldLocks: readonly string[],
): string | null {
  let owner: string | null = null;
  try {
    owner = kv.getItem(EPHEMERAL_KEY);
  } catch {
    return null;
  }
  if (!owner || owner === currentUserId) return null;
  return heldLocks.includes(accountLockName(owner)) ? null : owner;
}

/** Names of Web Locks held by any tab of this origin ([] where the API is missing). */
export async function heldLockNames(): Promise<string[]> {
  try {
    const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
    if (!locks) return [];
    const q = await locks.query();
    return (q.held ?? []).map((l) => l.name ?? '').filter(Boolean);
  } catch {
    return [];
  }
}

/** Holds a shared Web Lock until the returned function is called (no-op where the API is missing). */
export function holdLock(name: string): () => void {
  const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
  if (!locks) return () => {};
  let release: () => void = () => {};
  const held = new Promise<void>((r) => (release = r));
  void locks.request(name, { mode: 'shared' }, () => held).catch(() => {});
  return () => release();
}
