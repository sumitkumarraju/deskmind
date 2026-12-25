// A recording in another language holds two texts: what was said, and its English. This finds them in a
// note and remembers which one the person wants to read. The note always keeps both, because the tasks
// come from the English.
import { useSyncExternalStore } from 'react';
import { TRANSLATION_HEADING } from '../speech/languages.ts';

export type TranscriptView = 'both' | 'spoken' | 'english';
export type Range = { start: number; end: number };
export type TranscriptParts = { spoken: Range; english: Range; language: string };

const SPOKEN = /(?:^|\n\n)Transcript \(([^)\n]{2,40})\)\n/;

/** Where the two texts are, without their headings; null when a note does not hold both. */
export function transcriptParts(body: string): TranscriptParts | null {
  const s = SPOKEN.exec(body);
  const heading = `${TRANSLATION_HEADING}\n`;
  const e = body.startsWith(heading) ? 0 : body.indexOf(`\n\n${heading}`);
  if (!s || e < 0) return null;
  const spokenAt = s.index;
  const spokenFrom = spokenAt + s[0].length;
  const englishFrom = e + (e === 0 && body.startsWith(heading) ? 0 : 2) + heading.length;
  const english = { start: englishFrom, end: spokenAt > e ? spokenAt : body.length };
  const spoken = { start: spokenFrom, end: spokenAt > e ? body.length : e };
  return english.end < english.start || spoken.end < spoken.start ? null : { spoken, english, language: s[1] };
}

/** The part of the note a view shows, or null for the whole note. */
export function viewRange(body: string, view: TranscriptView): Range | null {
  const parts = view === 'both' ? null : transcriptParts(body);
  return parts && view !== 'both' ? parts[view] : null;
}

export function viewText(body: string, view: TranscriptView): string {
  const r = viewRange(body, view);
  return r ? body.slice(r.start, r.end) : body;
}

/** Marks inside the shown part, moved to where they are on screen. */
export function shiftSpans<T extends Range>(spans: readonly T[], r: Range): T[] {
  return spans.filter((x) => x.start >= r.start && x.end <= r.end).map((x) => ({ ...x, start: x.start - r.start, end: x.end - r.start }));
}

const KEY = 'deskmind:transcript-view';
const listeners = new Set<() => void>();
let current: TranscriptView | null = null;

export function getTranscriptView(): TranscriptView {
  if (current) return current;
  try {
    const saved = localStorage.getItem(KEY);
    current = saved === 'spoken' || saved === 'english' ? saved : 'both';
  } catch {
    current = 'both'; // Storage blocked: the choice lasts until the tab closes.
  }
  return current;
}

export function setTranscriptView(view: TranscriptView): void {
  current = view;
  try {
    localStorage.setItem(KEY, view);
  } catch {
    // Storage blocked: see above.
  }
  for (const l of listeners) l();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

export const useTranscriptView = () => useSyncExternalStore(subscribe, getTranscriptView, () => 'both' as const);
