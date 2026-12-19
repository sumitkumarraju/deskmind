// Note tags (P-01: folders are simple note tags). Pure, zero app imports so persist.ts can use it
// without an import cycle. Untrusted values are cleaned here (T-3.2-01).

export const MAX_TAGS = 5;
export const MAX_TAG_LEN = 24;
export const TAG_COLORS = 5;

/** Trim, collapse inner whitespace, lowercase; null when empty or longer than 24 chars. */
export function normalizeTag(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const t = raw.trim().split(/\s+/).join(' ').toLowerCase();
  return t.length >= 1 && t.length <= MAX_TAG_LEN ? t : null;
}

/** Strings only, normalized, deduped, at most 5. */
export function cleanTags(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  const out: string[] = [];
  for (const v of list.slice(0, 100)) {
    const t = normalizeTag(v);
    if (!t || out.includes(t)) continue;
    out.push(t);
    if (out.length >= MAX_TAGS) break;
  }
  return out;
}

/** Stable color slot 1..5 (FNV-1a hash), maps to --color-tag-N. */
export function tagColor(tag: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < tag.length; i++) {
    h ^= tag.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return ((h >>> 0) % TAG_COLORS) + 1;
}

export type FolderCount = { tag: string; count: number };

/** Tags with note counts, most used first, then by name. */
export function folderCounts(notes: readonly { tags: readonly string[] }[]): FolderCount[] {
  const counts = new Map<string, number>();
  for (const n of notes) for (const t of new Set(n.tags)) counts.set(t, (counts.get(t) ?? 0) + 1);
  return [...counts.entries()]
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || (a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0));
}
