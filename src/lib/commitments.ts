// Commitment memory (S-03): link tasks across meetings into commitment threads, computed
// purely from existing Task/Note data (no schema change). A thread is the same owner making a
// similar promise in different meetings; it reports repeated, slipped and done.
// Pure functions, no storage or network access (T-03-03).
import { hash32 } from '../engine/hash.ts';
import { fold } from '../engine/normalize.ts';
import type { Note, Task } from './persist.ts';
import { normalizeTitle } from './review.ts';

export type Mention = { taskId: string; noteId: string | null; date: string; due: string | null };
export type CommitmentThread = {
  id: string;
  owner: string;
  title: string;
  taskIds: string[];
  mentions: Mention[];
  repeated: boolean;
  slipCount: number;
  status: 'open' | 'done';
  firstDate: string;
  lastDue: string | null;
};
export type PriorMentions = { count: number; firstDate: string; slipCount: number };
export type PersonPromises = { person: string; open: number; slipped: number };

function tokens(title: string): Set<string> {
  return new Set(normalizeTitle(title).split(' ').filter(Boolean));
}

/** Jaccard >= 0.5, or (smaller set >= 2 tokens and >= 80% of it contained in the larger). */
export function similarTitles(a: string, b: string): boolean {
  const A = tokens(a);
  const B = tokens(b);
  if (A.size === 0 || B.size === 0) return false;
  let inter = 0;
  for (const t of A) if (B.has(t)) inter++;
  const union = A.size + B.size - inter;
  if (inter / union >= 0.5) return true;
  const min = Math.min(A.size, B.size);
  return min >= 2 && inter / min >= 0.8;
}

const day = (iso: string): string => iso.slice(0, 10);

type Dated = { task: Task; date: string; slot: string };

function dateTasks(tasks: readonly Task[], notes: readonly Note[]): Dated[] {
  const noteDate = new Map(notes.map((n) => [n.id, day(n.createdAt)]));
  return tasks
    .map((task) => {
      const date = (task.sourceNoteId && noteDate.get(task.sourceNoteId)) || day(task.createdAt);
      // "slot" = one meeting: the source note, or the creation day when there is no note.
      const slot = task.sourceNoteId ? 'n:' + task.sourceNoteId : 'd:' + day(task.createdAt);
      return { task, date, slot };
    })
    .sort((x, y) => x.date.localeCompare(y.date) || x.task.createdAt.localeCompare(y.task.createdAt) || x.task.id.localeCompare(y.task.id));
}

function countPushes(dues: readonly (string | null)[]): number {
  let n = 0;
  for (let i = 1; i < dues.length; i++) {
    const a = dues[i - 1];
    const b = dues[i];
    if (a && b && b > a) n++;
  }
  return n;
}

/**
 * Greedy grouping over date-sorted tasks: each owned task joins the first group with the same
 * folded owner whose latest title is similar and that has no mention from the same meeting.
 * O(n^2) worst case, fine for local workspaces (< 2,000 tasks; T-03-02 accepted).
 */
export function buildThreads(tasks: readonly Task[], notes: readonly Note[], today: string): CommitmentThread[] {
  const groups: { owner: string; items: Dated[]; slots: Set<string> }[] = [];
  for (const d of dateTasks(tasks, notes)) {
    const a = d.task.assignee?.trim();
    if (!a) continue;
    const owner = fold(a);
    const g = groups.find((x) => x.owner === owner && !x.slots.has(d.slot) && similarTitles(x.items[x.items.length - 1].task.title, d.task.title));
    if (g) {
      g.items.push(d);
      g.slots.add(d.slot);
    } else groups.push({ owner, items: [d], slots: new Set([d.slot]) });
  }
  const out: CommitmentThread[] = [];
  for (const g of groups) {
    if (g.items.length < 2) continue;
    const last = g.items[g.items.length - 1].task;
    const dues = g.items.map((d) => d.task.due);
    const lastDue = [...dues].reverse().find((x): x is string => !!x) ?? null;
    const status = last.status === 'done' ? 'done' : 'open';
    const slipCount = countPushes(dues) + (status === 'open' && lastDue !== null && lastDue < today ? 1 : 0);
    out.push({
      id: 'c' + hash32(g.owner + '|' + g.items[0].task.id).toString(36),
      owner: last.assignee!.trim(),
      title: last.title,
      taskIds: g.items.map((d) => d.task.id),
      mentions: g.items.map((d) => ({ taskId: d.task.id, noteId: d.task.sourceNoteId, date: d.date, due: d.task.due })),
      repeated: true,
      slipCount,
      status,
      firstDate: g.items[0].date,
      lastDue,
    });
  }
  return out;
}

export function threadForTask(threads: readonly CommitmentThread[], taskId: string): CommitmentThread | null {
  return threads.find((t) => t.taskIds.includes(taskId)) ?? null;
}

/**
 * For review: earlier similar tasks by the same owner from other notes, dated on or before the
 * reviewed note. slipCount = due pushes among them + 1 if the latest is open and its due passed
 * before this meeting. Null when this is the first mention.
 */
export function priorMentions(
  tasks: readonly Task[],
  notes: readonly Note[],
  q: { owner: string | null; title: string; noteId: string },
  today: string = new Date().toISOString().slice(0, 10),
): PriorMentions | null {
  const owner = q.owner?.trim() ? fold(q.owner.trim()) : null;
  if (!owner) return null;
  const n = notes.find((x) => x.id === q.noteId);
  const ref = n ? day(n.createdAt) : today;
  const prior = dateTasks(tasks, notes).filter(
    (d) => d.task.sourceNoteId !== q.noteId && d.date <= ref && d.task.assignee && fold(d.task.assignee.trim()) === owner && similarTitles(d.task.title, q.title),
  );
  if (prior.length === 0) return null;
  const latest = prior[prior.length - 1].task;
  const slip = countPushes(prior.map((d) => d.task.due)) + (latest.status !== 'done' && latest.due && latest.due < ref ? 1 : 0);
  return { count: prior.length, firstDate: prior[0].date, slipCount: slip };
}

/** Open tasks per assignee and open slipped threads per owner; sorted slipped desc, open desc. */
export function openPromisesByPerson(threads: readonly CommitmentThread[], tasks: readonly Task[]): PersonPromises[] {
  const rows = new Map<string, PersonPromises>();
  const row = (name: string): PersonPromises => {
    const k = fold(name);
    let r = rows.get(k);
    if (!r) rows.set(k, (r = { person: name, open: 0, slipped: 0 }));
    return r;
  };
  // Name display: prefer the latest-created spelling.
  const sorted = [...tasks].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
  for (const t of sorted) {
    const a = t.assignee?.trim();
    if (a && t.status !== 'done') row(a).open++;
  }
  for (const th of threads) if (th.status === 'open' && th.slipCount > 0) row(th.owner).slipped++;
  return [...rows.values()].sort((x, y) => y.slipped - x.slipped || y.open - x.open || x.person.localeCompare(y.person));
}
