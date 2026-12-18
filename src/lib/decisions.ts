// Decisions view logic (D-06): group by note, filter by query, resolve jump-to spans.
import { fold, words } from '../engine/normalize.ts';

export type DecisionNote = {
  id: string;
  title: string;
  updatedAt: string;
  body: string;
  extraction: { bodyHash: number; decisions: readonly { text: string; start: number; end: number; confidence: number }[] } | null;
};
export type DecisionItem = { text: string; start: number; end: number };
export type DecisionGroup = { noteId: string; title: string; updatedAt: string; items: DecisionItem[] };

export function groupDecisions(notes: readonly DecisionNote[], query = ''): DecisionGroup[] {
  const q = words(query);
  const groups: DecisionGroup[] = [];
  for (const n of notes) {
    if (!n.extraction) continue;
    const items: DecisionItem[] = [];
    for (const d of n.extraction.decisions) {
      if (q.length) {
        const folded = fold(d.text);
        if (!q.every((w) => folded.includes(w))) continue;
      }
      items.push({ text: d.text, start: d.start, end: d.end });
    }
    if (items.length) groups.push({ noteId: n.id, title: n.title, updatedAt: n.updatedAt, items });
  }
  return groups.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0));
}

/** Saved span when the body is unchanged, else the first occurrence of the text, else null. */
export function resolveSpan(
  body: string,
  currentHash: number,
  savedHash: number,
  d: { text: string; start: number; end: number },
): { start: number; end: number } | null {
  if (currentHash === savedHash && d.start >= 0 && d.end <= body.length && d.start < d.end) return { start: d.start, end: d.end };
  if (!d.text) return null;
  const i = body.indexOf(d.text);
  return i < 0 ? null : { start: i, end: i + d.text.length };
}

export function countDecisions(notes: readonly DecisionNote[]): number {
  let n = 0;
  for (const note of notes) n += note.extraction?.decisions.length ?? 0;
  return n;
}
