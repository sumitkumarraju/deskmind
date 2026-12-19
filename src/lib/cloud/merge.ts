// Pure sync logic (04-02, D-1, D-3). No SDK, React or browser globals: storage is injected (KV).
// The local store stays the source of truth; these functions decide what to push and how pulled
// teammate rows merge into it.
//
// D-1 whitelist: a task syncs only as { team_id, id, title, status, assignee, due, priority, position,
// blocked_by, source_note_title, deleted_at }; a decision only as { team_id, local_key, text,
// decided_on, note_title, deleted_at }. Note bodies, task free-text notes, extractions, transcripts and
// audio never appear in a payload.
import { sanitizeTask, type KV, type Note, type Task } from '../persist.ts';

export type TaskFields = Pick<Task, 'title' | 'status' | 'assignee' | 'due' | 'priority' | 'position' | 'blockedBy'>;
export const TASK_FIELDS: readonly (keyof TaskFields)[] = ['title', 'status', 'assignee', 'due', 'priority', 'position', 'blockedBy'];

export type RemoteTaskRow = {
  team_id: string;
  id: string;
  title: string;
  status: string;
  assignee: string | null;
  due: string | null;
  priority: string;
  position: number;
  blocked_by: string[];
  source_note_title: string | null;
  deleted_at: string | null;
  updated_at?: string;
};

export type DecisionRow = {
  team_id: string;
  local_key: string;
  text: string;
  decided_on: string | null;
  note_title: string | null;
  deleted_at: string | null;
};

export type RemoteDecision = {
  key: string;
  text: string;
  decidedOn: string | null;
  noteTitle: string | null;
  createdBy: string | null;
  updatedAt: string;
};

export type SyncState = {
  teamId: string | null;
  teamName: string | null;
  /** This browser's workspace has been claimed for the user and uploaded once (WS-11). */
  claimed: boolean;
  cursor: string | null;
  /** Last synced fields per task id (the merge base). */
  snapshot: Record<string, TaskFields>;
  /** Pushed decision keys -> a signature of what was pushed. */
  decisionsPushed: Record<string, string>;
  /** Teammates' decisions, by local_key. */
  remoteDecisions: Record<string, RemoteDecision>;
  /** Source note titles for tasks whose note lives in another browser. */
  titles: Record<string, string>;
  /** Team member display names by user id. */
  members: Record<string, string>;
};

export const OVERLAP_MS = 5000;
const MAX_TITLE = 200;
const MAX_DECISION = 2000;

// ---------- tasks ----------

export function fieldsOf(t: TaskFields): TaskFields {
  return {
    title: t.title,
    status: t.status,
    assignee: t.assignee,
    due: t.due,
    priority: t.priority,
    position: t.position,
    blockedBy: [...t.blockedBy],
  };
}

function sameValue(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => v === b[i]);
  return a === b;
}

export function sameFields(a: TaskFields, b: TaskFields): boolean {
  return TASK_FIELDS.every((k) => sameValue(a[k], b[k]));
}

/** The only shape a task is ever pushed in (D-1). */
export function toRemoteTask(task: Task, teamId: string, sourceNoteTitle: string | null): RemoteTaskRow {
  return {
    team_id: teamId,
    id: task.id,
    title: task.title.slice(0, MAX_TITLE),
    status: task.status,
    assignee: task.assignee,
    due: task.due,
    priority: task.priority,
    position: task.position,
    blocked_by: task.blockedBy.slice(0, 20),
    source_note_title: sourceNoteTitle ? sourceNoteTitle.slice(0, MAX_TITLE) : null,
    deleted_at: null,
  };
}

/** A pulled row as a local Task (clamped like persist.ts); keeps the local notes and source note. */
export function fromRemoteTask(row: unknown, existing?: Task | null, now = new Date().toISOString()): Task | null {
  if (!row || typeof row !== 'object') return null;
  const r = row as Record<string, unknown>;
  const t = sanitizeTask(
    {
      id: r.id,
      title: r.title,
      status: r.status,
      assignee: r.assignee,
      due: r.due,
      priority: r.priority,
      position: r.position,
      blockedBy: r.blocked_by,
      sourceNoteId: existing?.sourceNoteId ?? null,
      notes: existing?.notes ?? '',
      createdAt: existing?.createdAt ?? now,
    },
    0,
    now,
  );
  return t;
}

/**
 * Field-level three-way merge: a field the local side changed since the base keeps the local value,
 * otherwise the remote value wins. With no base (new on at least one side) the local value wins for
 * a task that exists locally, else the remote task is taken as is.
 */
export function mergeTask(base: TaskFields | null, local: TaskFields | null, remote: TaskFields): TaskFields {
  if (!local) return fieldsOf(remote);
  if (!base) return fieldsOf(local);
  const out = fieldsOf(remote);
  for (const k of TASK_FIELDS) {
    if (!sameValue(local[k], base[k])) (out as Record<string, unknown>)[k] = Array.isArray(local[k]) ? [...(local[k] as string[])] : local[k];
  }
  return out;
}

/** Changed columns of a task the team already has (MD-01); `row` is the full row if it turns out missing. */
export type TaskPatch = { id: string; patch: Partial<Omit<RemoteTaskRow, 'team_id' | 'id'>>; row: RemoteTaskRow };

const COLUMN: Record<keyof TaskFields, keyof RemoteTaskRow> = {
  title: 'title',
  status: 'status',
  assignee: 'assignee',
  due: 'due',
  priority: 'priority',
  position: 'position',
  blockedBy: 'blocked_by',
};

/** Only the fields that differ from the base, as columns (clamped like toRemoteTask). */
export function patchFor(base: TaskFields, row: RemoteTaskRow, local: TaskFields): TaskPatch['patch'] {
  const patch: Record<string, unknown> = {};
  for (const k of TASK_FIELDS) if (!sameValue(base[k], local[k])) patch[COLUMN[k]] = row[COLUMN[k]];
  return patch as TaskPatch['patch'];
}

export type PushPlan = {
  /** Tasks the team has never had from here: inserted whole. */
  upserts: RemoteTaskRow[];
  /** Tasks the team has: only the changed columns are written, so teammates' other edits stay. */
  patches: TaskPatch[];
  tombstones: RemoteTaskRow[];
  /** Snapshot ids missing locally that the user did not delete here: pull them again, never tombstone. */
  lost: string[];
};

export type PushOptions = {
  /** Task ids the user deleted on this device (store.deletedTaskIds). Only these become tombstones. */
  deleted?: ReadonlySet<string>;
  now?: string;
};

/**
 * Tasks new or changed since the snapshot, plus tombstones for snapshot ids the user deleted here.
 * A snapshot id that is missing locally for any other reason (a store that failed to load, a team
 * switch mid-cycle, another tab's stale write, another account's workspace) is reported as `lost`
 * and never deletes anything on the team (04 review CR-01, HI-01, HI-03, MD-07).
 */
export function diffForPush(
  localTasks: readonly Task[],
  snapshot: Record<string, TaskFields>,
  teamId: string,
  sourceTitle: (t: Task) => string | null,
  opts: PushOptions = {},
): PushPlan {
  const now = opts.now ?? new Date().toISOString();
  const deleted = opts.deleted ?? new Set<string>();
  const upserts: RemoteTaskRow[] = [];
  const patches: TaskPatch[] = [];
  const ids = new Set<string>();
  for (const t of localTasks) {
    ids.add(t.id);
    const base = snapshot[t.id];
    if (!base) upserts.push(toRemoteTask(t, teamId, sourceTitle(t)));
    else if (!sameFields(base, t)) {
      const row = toRemoteTask(t, teamId, sourceTitle(t));
      patches.push({ id: t.id, patch: patchFor(base, row, t), row });
    }
  }
  const tombstones: RemoteTaskRow[] = [];
  const lost: string[] = [];
  for (const [id, f] of Object.entries(snapshot)) {
    if (ids.has(id)) continue;
    if (!deleted.has(id)) {
      lost.push(id);
      continue;
    }
    tombstones.push({ ...toRemoteTask({ id, ...f, sourceNoteId: null, notes: '', createdAt: now }, teamId, null), deleted_at: now });
  }
  return { upserts, patches, tombstones, lost };
}

export type PullResult = {
  upserts: Task[];
  removeIds: string[];
  snapshot: Record<string, TaskFields>;
  titles: Record<string, string>;
};

/** Merges pulled rows into local tasks against the snapshot (pure; does not touch the store). */
export function applyPull(localTasks: readonly Task[], prev: Pick<SyncState, 'snapshot' | 'titles'>, rows: readonly unknown[]): PullResult {
  const byId = new Map(localTasks.map((t) => [t.id, t]));
  const snapshot = { ...prev.snapshot };
  const titles = { ...prev.titles };
  const upserts = new Map<string, Task>();
  const removeIds: string[] = [];
  for (const raw of rows) {
    if (!raw || typeof raw !== 'object') continue;
    const r = raw as Record<string, unknown>;
    if (typeof r.id !== 'string') continue;
    const id = r.id;
    const local = upserts.get(id) ?? byId.get(id) ?? null;
    const base = snapshot[id] ?? null;
    if (r.deleted_at) {
      // A teammate deleted it. Keep a local edit made since the base: dropping the base re-pushes it.
      if (local && base && !sameFields(base, local)) {
        delete snapshot[id];
        continue;
      }
      if (local && !base) {
        delete snapshot[id]; // never synced from here: local copy wins and is pushed
        continue;
      }
      delete snapshot[id];
      delete titles[id];
      upserts.delete(id);
      if (byId.has(id)) removeIds.push(id);
      continue;
    }
    const remoteTask = fromRemoteTask(r, local);
    if (!remoteTask) continue;
    const remoteFields = fieldsOf(remoteTask);
    // Synced before, gone locally, unchanged on the team (the cursor overlap re-reads it): leave it
    // out. diffForPush then tombstones it if the user deleted it here, or re-pulls it if not.
    if (!local && base && sameFields(base, remoteFields)) continue;
    const merged = mergeTask(base, local ? fieldsOf(local) : null, remoteFields);
    const next: Task = { ...(local ?? remoteTask), ...merged, id };
    if (!local || !sameFields(local, next)) upserts.set(id, next);
    snapshot[id] = remoteFields;
    if (typeof r.source_note_title === 'string' && r.source_note_title) titles[id] = r.source_note_title.slice(0, MAX_TITLE);
  }
  return { upserts: [...upserts.values()], removeIds, snapshot, titles };
}

// ---------- decisions ----------

export type LocalDecision = { local_key: string; text: string; decided_on: string; note_title: string };

/** One row per extracted decision, keyed by note id and span start; never the body (D-1). */
export function decisionsFromNotes(notes: readonly Pick<Note, 'id' | 'title' | 'createdAt' | 'extraction'>[]): LocalDecision[] {
  const out: LocalDecision[] = [];
  for (const n of notes) {
    for (const d of n.extraction?.decisions ?? []) {
      const text = d.text.trim().slice(0, MAX_DECISION);
      if (!text) continue;
      out.push({ local_key: `${n.id}:${d.start}`, text, decided_on: n.createdAt.slice(0, 10), note_title: n.title.slice(0, MAX_TITLE) });
    }
  }
  return out;
}

const signature = (d: LocalDecision) => `${d.text}\u0000${d.decided_on}\u0000${d.note_title}`;

export type DecisionPushPlan = { rows: DecisionRow[]; pushed: Record<string, string> };

/** New or changed decisions, plus tombstones for pushed keys that are gone; `pushed` is the state after success. */
export function diffDecisions(local: readonly LocalDecision[], pushed: Record<string, string>, teamId: string, now = new Date().toISOString()): DecisionPushPlan {
  const rows: DecisionRow[] = [];
  const next: Record<string, string> = {};
  for (const d of local) {
    const sig = signature(d);
    next[d.local_key] = sig;
    if (pushed[d.local_key] !== sig) rows.push({ team_id: teamId, local_key: d.local_key, text: d.text, decided_on: d.decided_on, note_title: d.note_title, deleted_at: null });
  }
  for (const key of Object.keys(pushed)) {
    if (key in next) continue;
    const [text, decided, title] = pushed[key].split('\u0000');
    rows.push({ team_id: teamId, local_key: key, text: text || 'removed', decided_on: decided || null, note_title: title || null, deleted_at: now });
  }
  return { rows, pushed: next };
}

/** Folds pulled decision rows into the remote set (tombstones remove). */
export function applyDecisionRows(prev: Record<string, RemoteDecision>, rows: readonly unknown[]): Record<string, RemoteDecision> {
  const out = { ...prev };
  for (const raw of rows) {
    if (!raw || typeof raw !== 'object') continue;
    const r = raw as Record<string, unknown>;
    if (typeof r.local_key !== 'string' || !r.local_key || r.local_key.length > 200) continue;
    if (r.deleted_at || typeof r.text !== 'string' || !r.text.trim()) {
      delete out[r.local_key];
      continue;
    }
    out[r.local_key] = {
      key: r.local_key,
      text: r.text.slice(0, MAX_DECISION),
      decidedOn: typeof r.decided_on === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.decided_on) ? r.decided_on : null,
      noteTitle: typeof r.note_title === 'string' ? r.note_title.slice(0, MAX_TITLE) : null,
      createdBy: typeof r.created_by === 'string' ? r.created_by.slice(0, 100) : null,
      updatedAt: typeof r.updated_at === 'string' ? r.updated_at : '',
    };
  }
  return out;
}

/** Teammates' decisions that do not come from a note in this browser, newest first. */
export function teamDecisions(remote: Record<string, RemoteDecision>, localNoteIds: ReadonlySet<string>): RemoteDecision[] {
  return Object.values(remote)
    .filter((d) => !localNoteIds.has(d.key.slice(0, d.key.lastIndexOf(':'))))
    .sort((a, b) => ((a.decidedOn ?? '') < (b.decidedOn ?? '') ? 1 : (a.decidedOn ?? '') > (b.decidedOn ?? '') ? -1 : a.updatedAt < b.updatedAt ? 1 : -1));
}

// ---------- cursor ----------

/** Max updated_at seen (by time), else prev. */
export function nextCursor(rows: readonly { updated_at?: unknown }[], prev: string | null): string | null {
  let best = prev;
  let bestMs = prev ? Date.parse(prev) : -Infinity;
  for (const r of rows) {
    if (typeof r.updated_at !== 'string') continue;
    const ms = Date.parse(r.updated_at);
    if (Number.isNaN(ms)) continue;
    if (ms > bestMs || (ms === bestMs && best !== null && r.updated_at > best)) {
      best = r.updated_at;
      bestMs = ms;
    }
  }
  return best;
}

/** The `updated_at >` bound for a pull: cursor minus the overlap, or null for a full pull. */
export function pullSince(cursor: string | null): string | null {
  if (!cursor) return null;
  const ms = Date.parse(cursor);
  return Number.isNaN(ms) ? null : new Date(ms - OVERLAP_MS).toISOString();
}

// ---------- sync state ----------

export const syncKey = (userId: string) => `deskmind:sync:${userId}`;
export const OWNER_KEY = 'deskmind:owner';

export function freshSyncState(): SyncState {
  return { teamId: null, teamName: null, claimed: false, cursor: null, snapshot: {}, decisionsPushed: {}, remoteDecisions: {}, titles: {}, members: {} };
}

const isRec = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function strRecord(v: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!isRec(v)) return out;
  for (const [k, s] of Object.entries(v)) if (typeof s === 'string' && k !== '__proto__') out[k] = s;
  return out;
}

export function loadSyncState(kv: Pick<KV, 'getItem'>, userId: string): SyncState {
  try {
    const raw = kv.getItem(syncKey(userId));
    if (!raw) return freshSyncState();
    const v: unknown = JSON.parse(raw);
    if (!isRec(v)) return freshSyncState();
    const fresh = freshSyncState();
    const snapshot: Record<string, TaskFields> = {};
    if (isRec(v.snapshot)) {
      for (const [id, f] of Object.entries(v.snapshot)) {
        const t = id === '__proto__' ? null : sanitizeTask({ id, ...(isRec(f) ? f : {}) }, 0, '');
        if (t) snapshot[id] = fieldsOf(t);
      }
    }
    const remoteDecisions = isRec(v.remoteDecisions) ? applyDecisionRows({}, Object.values(v.remoteDecisions).map((d) => (isRec(d) ? { local_key: d.key, text: d.text, decided_on: d.decidedOn, note_title: d.noteTitle, created_by: d.createdBy, updated_at: d.updatedAt } : null))) : {};
    return {
      ...fresh,
      teamId: typeof v.teamId === 'string' ? v.teamId : null,
      teamName: typeof v.teamName === 'string' ? v.teamName : null,
      claimed: v.claimed === true,
      cursor: typeof v.cursor === 'string' ? v.cursor : null,
      snapshot,
      decisionsPushed: strRecord(v.decisionsPushed),
      remoteDecisions,
      titles: strRecord(v.titles),
      members: strRecord(v.members),
    };
  } catch {
    return freshSyncState();
  }
}

export function saveSyncState(kv: Pick<KV, 'setItem'>, userId: string, s: SyncState): boolean {
  try {
    kv.setItem(syncKey(userId), JSON.stringify(s));
    return true;
  } catch {
    return false;
  }
}

/** Who owns this browser's local workspace: nobody yet, this user, or a different account. */
export function ownerOf(kv: Pick<KV, 'getItem'>, userId: string): 'unclaimed' | 'mine' | 'other' {
  try {
    const o = kv.getItem(OWNER_KEY);
    return !o ? 'unclaimed' : o === userId ? 'mine' : 'other';
  } catch {
    return 'unclaimed';
  }
}

/**
 * Claims this browser's workspace for userId (HI-03). Returns the task ids that came from the previous
 * owner's team (its snapshot): they must leave this browser, not upload to the new owner's team. The
 * previous owner's sync state is removed, and the claimer's own merge base is reset (its team is kept):
 * a snapshot from before someone else held the workspace says nothing about what was deleted since.
 */
export function claimWorkspace(kv: Pick<KV, 'getItem' | 'setItem' | 'removeItem'>, userId: string): { foreignTaskIds: string[] } | null {
  let prev: string | null;
  try {
    prev = kv.getItem(OWNER_KEY);
  } catch {
    return null;
  }
  const foreignTaskIds = prev && prev !== userId ? Object.keys(loadSyncState(kv, prev).snapshot) : [];
  if (prev === userId) return { foreignTaskIds };
  const mine = loadSyncState(kv, userId);
  const reset: SyncState = { ...freshSyncState(), teamId: mine.teamId, teamName: mine.teamName, members: mine.members };
  try {
    kv.setItem(OWNER_KEY, userId);
    if (prev) kv.removeItem(syncKey(prev));
  } catch {
    return null;
  }
  saveSyncState(kv, userId, reset);
  return { foreignTaskIds };
}
