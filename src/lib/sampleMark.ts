// Remembers the sample workspace this browser was seeded with (04 review MD-05), so team sync does
// not upload untouched sample tasks and decisions from every new browser. A sample task or note the
// user changed counts as theirs and syncs. Own key; a store without it (older builds) marks nothing.
import type { Note, Task } from './persist.ts';

export const SAMPLE_KEY = 'deskmind:sample';
type Fields = Pick<Task, 'title' | 'status' | 'assignee' | 'due' | 'priority' | 'position' | 'blockedBy'>;
export type SampleRecord = { tasks: Record<string, Fields>; notes: Record<string, string> };

const fields = (t: Fields): Fields => ({ title: t.title, status: t.status, assignee: t.assignee, due: t.due, priority: t.priority, position: t.position, blockedBy: [...t.blockedBy] });

export function sampleRecord(state: { tasks: readonly Task[]; notes: readonly Note[] }): SampleRecord {
  return {
    tasks: Object.fromEntries(state.tasks.map((t) => [t.id, fields(t)])),
    notes: Object.fromEntries(state.notes.map((n) => [n.id, n.updatedAt])),
  };
}

const isRec = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export function parseSampleRecord(raw: string | null): SampleRecord {
  const out: SampleRecord = { tasks: {}, notes: {} };
  if (!raw) return out;
  try {
    const v: unknown = JSON.parse(raw);
    if (!isRec(v)) return out;
    if (isRec(v.tasks)) {
      for (const [id, f] of Object.entries(v.tasks)) {
        if (id === '__proto__' || !isRec(f) || typeof f.title !== 'string' || !Array.isArray(f.blockedBy)) continue;
        out.tasks[id] = f as unknown as Fields;
      }
    }
    if (isRec(v.notes)) for (const [id, at] of Object.entries(v.notes)) if (id !== '__proto__' && typeof at === 'string') out.notes[id] = at;
  } catch {
    // unreadable: nothing is treated as sample
  }
  return out;
}

function same(a: Fields, b: Fields): boolean {
  return (
    a.title === b.title &&
    a.status === b.status &&
    a.assignee === b.assignee &&
    a.due === b.due &&
    a.priority === b.priority &&
    a.position === b.position &&
    a.blockedBy.length === b.blockedBy.length &&
    a.blockedBy.every((x, i) => x === b.blockedBy[i])
  );
}

/** Ids of sample tasks still exactly as seeded. */
export function untouchedSampleTaskIds(tasks: readonly Task[], rec: SampleRecord): Set<string> {
  const out = new Set<string>();
  for (const t of tasks) {
    const seeded = rec.tasks[t.id];
    if (seeded && same(seeded, t)) out.add(t.id);
  }
  return out;
}

/** Ids of sample notes never edited (their decisions are the sample's, not the user's). */
export function untouchedSampleNoteIds(notes: readonly Pick<Note, 'id' | 'updatedAt'>[], rec: SampleRecord): Set<string> {
  return new Set(notes.filter((n) => rec.notes[n.id] !== undefined && rec.notes[n.id] === n.updatedAt).map((n) => n.id));
}
