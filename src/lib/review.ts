// Review panel logic: dedupe against tasks already added from the same note (D-05)
// and flag low-confidence actions (D-04). Main-thread safe: never imports the engine extractor.
import { hash32 } from '../engine/hash.ts';
import { engineText, stem, TITLE_STOP, words } from '../engine/normalize.ts';
import type { Action, MeetingResult, Priority } from '../engine/types.ts';

export const LOW_CONFIDENCE = 0.6;

type Existing = { sourceNoteId: string | null; title: string };

export function normalizeTitle(title: string): string {
  return words(title).filter((w) => !TITLE_STOP.has(w)).map(stem).join(' ');
}

export function taskKey(sourceNoteId: string, title: string): string {
  return sourceNoteId + '\u0000' + normalizeTitle(title);
}

export type ReviewItem = {
  key: string;
  title: string;
  owner: string | null;
  due: string | null;
  duePhrase: string | null;
  priority: Priority;
  confidence: number;
  lowConfidence: boolean;
  onBoard: boolean;
  include: boolean;
  start: number;
  end: number;
};

function existingKeys(noteId: string, existing: readonly Existing[]): Set<string> {
  const keys = new Set<string>();
  for (const t of existing) if (t.sourceNoteId === noteId) keys.add(taskKey(noteId, t.title));
  return keys;
}

export function buildReviewItems(actions: readonly Action[], noteId: string, existing: readonly Existing[]): ReviewItem[] {
  const keys = existingKeys(noteId, existing);
  return actions.map((a) => {
    const onBoard = keys.has(taskKey(noteId, a.title));
    return {
      key: `${a.start}:${normalizeTitle(a.title)}`,
      title: a.title,
      owner: a.owner,
      due: a.due,
      duePhrase: a.duePhrase,
      priority: a.priority,
      confidence: a.confidence,
      lowConfidence: a.confidence < LOW_CONFIDENCE,
      onBoard,
      include: !onBoard,
      start: a.start,
      end: a.end,
    };
  });
}

/** Items to add now. Re-checks against current tasks and de-dupes within the batch. */
export function selectedForAdd(items: readonly ReviewItem[], noteId: string, existing: readonly Existing[]): ReviewItem[] {
  const seen = existingKeys(noteId, existing);
  const out: ReviewItem[] = [];
  for (const item of items) {
    if (!item.include || item.onBoard || item.title.trim() === '') continue;
    const k = taskKey(noteId, item.title);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(item);
  }
  return out;
}

export function bodyHash(body: string): number {
  // Only what the engine reads: a transcript added later does not make the tasks out of date.
  return hash32(engineText(body));
}

export type ExtractionSummary = {
  bodyHash: number;
  at: string;
  ms: number;
  actionCount: number;
  decisions: { text: string; start: number; end: number; confidence: number }[];
};

export function toExtraction(result: Pick<MeetingResult, 'actions' | 'decisions' | 'stats'>, body: string, now: Date = new Date()): ExtractionSummary {
  return {
    bodyHash: bodyHash(body),
    at: now.toISOString(),
    ms: Math.round(result.stats.ms),
    actionCount: result.actions.length,
    decisions: result.decisions.map((d) => ({ text: d.text, start: d.start, end: d.end, confidence: d.confidence })),
  };
}
