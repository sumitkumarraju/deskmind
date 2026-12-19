// Task ids deleted on this device and not yet pushed to the team as tombstones (04 review CR-01).
// Stored under its own key, so the v4 workspace format is unchanged: an older build ignores the key,
// and a store without it reads as "nothing deleted" (a missing task is then pulled again, never
// tombstoned). Pure: storage is read by the caller.

export const DELETED_KEY = 'deskmind:deleted-tasks';
export const MAX_DELETED = 1000;
const MAX_ID = 100;

/** Untrusted JSON -> unique task ids (newest kept when over the cap). Anything malformed reads as []. */
export function parseDeletedIds(raw: string | null): string[] {
  if (!raw) return [];
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const id of v) {
    if (typeof id !== 'string' || !id || id.length > MAX_ID || id === '__proto__' || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out.slice(-MAX_DELETED);
}
