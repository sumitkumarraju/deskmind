// Right-rail and sidebar insights (P-01, P-02). Pure and main-thread safe: imports only types and
// format helpers, never the classifier or a worker.
import type { MeetingResult, Turn } from '../engine/types.ts';
import type { Task } from './persist.ts';
import type { CommitmentThread } from './commitments.ts';
import { formatDuration, isOverdue } from './format.ts';

export type Moment = { kind: 'action' | 'decision'; label: string; at: string; start: number; end: number };

const LABEL_MAX = 80;

function cut(text: string, max: number): string {
  const t = text.trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}

function lineOf(body: string, start: number): number {
  let n = 1;
  const end = Math.min(Math.max(0, start), body.length);
  for (let i = 0; i < end; i++) if (body.charCodeAt(i) === 10) n++;
  return n;
}

/** Sentences that produced tasks or decisions, labelled with a transcript time or a line number. */
export function keyMoments(result: Pick<MeetingResult, 'turns' | 'actions' | 'decisions'>, body: string, max = 8): Moment[] {
  const at = (turnIndex: number, start: number): string => {
    const sec = result.turns[turnIndex]?.startSec;
    return sec != null ? formatDuration(sec) : `Line ${lineOf(body, start)}`;
  };
  const out: Moment[] = [];
  for (const a of result.actions) out.push({ kind: 'action', label: a.title, at: at(a.turnIndex, a.start), start: a.start, end: a.end });
  for (const d of result.decisions) {
    out.push({ kind: 'decision', label: cut(d.text, LABEL_MAX), at: at(d.turnIndex, d.start), start: d.start, end: d.end });
  }
  out.sort((x, y) => x.start - y.start || (x.kind === y.kind ? 0 : x.kind === 'decision' ? -1 : 1));
  return out.slice(0, Math.max(0, max));
}

export type TalkShare = { speaker: string; pct: number; share: number };

const MAX_TURN_SEC = 600;
const WORDS_PER_SEC = 2.5;

function words(text: string): number {
  const t = text.trim();
  return t ? t.split(/\s+/).length : 0;
}

/** Share of talk per speaker. Timed turns use durations, untimed use word counts. [] without speakers. */
export function talkTime(turns: readonly Turn[]): TalkShare[] {
  if (!turns.some((t) => t.speaker)) return [];
  const timed = turns.every((t) => t.startSec != null);
  const weight = new Map<string, number>();
  if (timed) {
    // Turns that share one stamp (Google Meet stamps a block of lines once) split that block's
    // duration by word count, so the first speaker in a block does not get all of it.
    let i = 0;
    while (i < turns.length) {
      const start = turns[i].startSec as number;
      let j = i;
      while (j + 1 < turns.length && turns[j + 1].startSec === start) j++;
      const group = turns.slice(i, j + 1);
      const groupWords = group.reduce((a, t) => a + words(t.text), 0);
      const next = j + 1 < turns.length ? (turns[j + 1].startSec as number) : null;
      const span = next != null ? next - start : groupWords / WORDS_PER_SEC;
      const dur = Math.min(MAX_TURN_SEC * group.length, Math.max(0, span));
      for (const t of group) {
        if (!t.speaker) continue;
        const w = groupWords > 0 ? (dur * words(t.text)) / groupWords : dur / group.length;
        weight.set(t.speaker, (weight.get(t.speaker) ?? 0) + Math.min(MAX_TURN_SEC, w));
      }
      i = j + 1;
    }
  } else {
    for (const t of turns) if (t.speaker) weight.set(t.speaker, (weight.get(t.speaker) ?? 0) + words(t.text));
  }
  const total = [...weight.values()].reduce((a, b) => a + b, 0);
  const rows = [...weight.entries()].map(([speaker, w]) => ({ speaker, share: total > 0 ? w / total : 1 / weight.size }));
  // Largest remainder so integer percentages sum to exactly 100.
  const floors = rows.map((r) => ({ ...r, pct: Math.floor(r.share * 100), rem: r.share * 100 - Math.floor(r.share * 100) }));
  let left = 100 - floors.reduce((a, r) => a + r.pct, 0);
  const order = [...floors].sort((a, b) => b.rem - a.rem || a.speaker.localeCompare(b.speaker));
  for (const r of order) {
    if (left <= 0) break;
    r.pct++;
    left--;
  }
  return floors
    .map(({ speaker, pct, share }) => ({ speaker, pct, share }))
    .sort((a, b) => b.share - a.share || a.speaker.localeCompare(b.speaker));
}

export type UpNextItem = { id: string; title: string; assignee: string | null; due: string; overdue: boolean; blockers: string[] };

const PRIORITY_RANK: Record<Task['priority'], number> = { high: 0, medium: 1, low: 2 };

/**
 * Open dated tasks, soonest due first, with overdue flags and open blocker titles. A commitment
 * that slipped across meetings is several tasks in one thread (see commitments.ts); only its
 * latest mention is listed, so the same promise shows once, with its latest due date.
 */
export function upNext(tasks: readonly Task[], today: string, limit = 3, threads: readonly CommitmentThread[] = []): UpNextItem[] {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const superseded = new Set<string>();
  for (const th of threads) for (const id of th.taskIds.slice(0, -1)) superseded.add(id);
  return tasks
    .filter((t): t is Task & { due: string } => t.status !== 'done' && !!t.due && !superseded.has(t.id))
    .sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : 0) || PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || a.position - b.position)
    .slice(0, Math.max(0, limit))
    .map((t) => ({
      id: t.id,
      title: t.title,
      assignee: t.assignee,
      due: t.due,
      overdue: isOverdue(t.due, today, false),
      blockers: t.blockedBy
        .map((id) => byId.get(id))
        .filter((b): b is Task => !!b && b.status !== 'done')
        .map((b) => b.title),
    }));
}
