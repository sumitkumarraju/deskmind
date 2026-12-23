import type { Priority } from '../engine/types.ts';
import { cleanTags } from './tags.ts';

// Pure persistence layer: schema v4, migrations, validation and quota-safe writes.
// Storage is always injected (KV), so nothing here touches browser globals at import time.
// v3 added Task.blockedBy (task ids); v4 adds Note.tags (folders). v2 and v3 stores load through the
// same reader with the missing fields defaulted ([]) and are rewritten as v4 in place.
//
// deskmind:v           -> "4"
// deskmind:meta        -> { teamName, members, notes: [{id,title,createdAt,updatedAt,tags}], tasks }
// deskmind:note:<id>   -> { id, body, extraction }

export const SCHEMA_VERSION = 4;
export const KEYS = {
  version: 'deskmind:v',
  meta: 'deskmind:meta',
  notePrefix: 'deskmind:note:',
  v1: 'deskmind:workspace:v1',
} as const;

export type Status = 'todo' | 'doing' | 'done';
export type DecisionRef = { text: string; start: number; end: number; confidence: number };
export type Extraction = { bodyHash: number; at: string; ms: number; actionCount: number; decisions: DecisionRef[] };
/** Where a meeting came from. Notes written by hand, and those saved before this was kept, have none. */
export type NoteSource = 'recording' | 'call' | 'extension' | 'import';
export type MeetingPlan = 'mic' | 'call';
export type Note = {
  id: string;
  title: string;
  body: string;
  createdAt: string;
  updatedAt: string;
  extraction: Extraction | null;
  /** Folder tags: normalized lowercase, deduped, at most 5 (see tags.ts). */
  tags: string[];
  source?: NoteSource;
  /** A meeting planned to start by itself: with the microphone, or as an online call. Gone once it has started. */
  plan?: MeetingPlan;
};
export type Task = {
  id: string;
  title: string;
  status: Status;
  assignee: string | null;
  due: string | null;
  priority: Priority;
  sourceNoteId: string | null;
  position: number;
  notes: string;
  createdAt: string;
  /** Ids of tasks this one waits on (blocker chains). Never contains itself; unknown ids are dropped on load. */
  blockedBy: string[];
};
export type State = { teamName: string; members: string[]; notes: Note[]; tasks: Task[] };
export type KV = {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
  key(i: number): string | null;
  readonly length: number;
};
export type WriteResult = 'ok' | 'quota' | 'blocked';

const MAX_ID = 100;
const MAX_TITLE = 200;
const MAX_TEAM = 200;
const MAX_MEMBERS = 50;
const MAX_MEMBER = 40;
/** Above the 2 MB import limit, and more than the browser can store: a saved note is never cut on reload. */
const MAX_BODY = 5_000_000;
const MAX_TASK_NOTES = 20_000;
const MAX_DECISIONS = 500;
const MAX_DECISION_TEXT = 2000;
const MAX_RECORDS = 10_000;
const MAX_BLOCKERS = 20;

const STATUSES: readonly Status[] = ['todo', 'doing', 'done'];
const SOURCES: readonly unknown[] = ['recording', 'call', 'extension', 'import'] satisfies NoteSource[];
const PRIORITIES: readonly Priority[] = ['low', 'medium', 'high'];
const FORBIDDEN = new Set(['__proto__', 'constructor', 'prototype']);
const DUE_RE = /^\d{4}-\d{2}-\d{2}$/;

type Rec = Record<string, unknown>;

function isRec(v: unknown): v is Rec {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

// Read an own property only; never follow __proto__/constructor/prototype from untrusted JSON.
function get(o: Rec, key: string): unknown {
  if (FORBIDDEN.has(key) || !Object.hasOwn(o, key)) return undefined;
  return o[key];
}

function str(v: unknown, max: number): string | null {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t.length > 0 && t.length <= max ? t : null;
}

function id(v: unknown): string | null {
  return typeof v === 'string' && v.length > 0 && v.length <= MAX_ID && v.trim() === v ? v : null;
}

function title(v: unknown, fallback: string): string {
  if (typeof v !== 'string') return fallback;
  const t = v.trim();
  if (!t) return fallback;
  return t.length > MAX_TITLE ? t.slice(0, MAX_TITLE) : t;
}

function iso(v: unknown, fallback: string): string {
  return typeof v === 'string' && v.length <= 40 && !Number.isNaN(Date.parse(v)) ? v : fallback;
}

function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function sanitizeExtraction(raw: unknown): Extraction | null {
  if (!isRec(raw)) return null;
  const bodyHash = num(get(raw, 'bodyHash'));
  const ms = num(get(raw, 'ms'));
  const actionCount = num(get(raw, 'actionCount'));
  const at = get(raw, 'at');
  const list = get(raw, 'decisions');
  if (bodyHash === null || ms === null || actionCount === null || ms < 0 || actionCount < 0) return null;
  if (typeof at !== 'string' || Number.isNaN(Date.parse(at))) return null;
  if (!Array.isArray(list) || list.length > MAX_DECISIONS) return null;
  const decisions: DecisionRef[] = [];
  for (const d of list) {
    if (!isRec(d)) return null;
    const text = get(d, 'text');
    const start = num(get(d, 'start'));
    const end = num(get(d, 'end'));
    const confidence = num(get(d, 'confidence'));
    if (typeof text !== 'string' || text.length > MAX_DECISION_TEXT || start === null || end === null || confidence === null) return null;
    decisions.push({ text, start, end, confidence: Math.min(1, Math.max(0, confidence)) });
  }
  return { bodyHash, at, ms, actionCount: Math.floor(actionCount), decisions };
}

function sanitizeNote(raw: unknown, now: string): Note | null {
  if (!isRec(raw)) return null;
  const nid = id(get(raw, 'id'));
  if (!nid) return null;
  const rawBody = get(raw, 'body');
  const body = typeof rawBody === 'string' ? (rawBody.length > MAX_BODY ? rawBody.slice(0, MAX_BODY) : rawBody) : '';
  const createdAt = iso(get(raw, 'createdAt'), now);
  const updatedAt = iso(get(raw, 'updatedAt'), createdAt);
  const source = get(raw, 'source');
  const plan = get(raw, 'plan');
  return {
    id: nid,
    title: title(get(raw, 'title'), 'Untitled note'),
    body,
    createdAt,
    updatedAt,
    extraction: sanitizeExtraction(get(raw, 'extraction')),
    tags: cleanTags(get(raw, 'tags')),
    ...(SOURCES.includes(source) ? { source: source as NoteSource } : {}),
    ...(plan === 'mic' || plan === 'call' ? { plan } : {}),
  };
}

function blockers(raw: unknown, self: string): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const v of raw.slice(0, MAX_RECORDS)) {
    const bid = id(v);
    if (!bid || bid === self || FORBIDDEN.has(bid) || out.includes(bid)) continue;
    out.push(bid);
    if (out.length >= MAX_BLOCKERS) break;
  }
  return out;
}

/** Rebuilds one Task from untrusted input (also used for rows pulled from the team, T-04-08). */
export function sanitizeTask(raw: unknown, index: number, now: string): Task | null {
  if (!isRec(raw)) return null;
  const tid = id(get(raw, 'id'));
  const status = get(raw, 'status');
  const t = str(get(raw, 'title'), 10_000);
  if (!tid || !t || !STATUSES.includes(status as Status)) return null;
  const priority = get(raw, 'priority');
  const due = get(raw, 'due');
  const notes = get(raw, 'notes');
  return {
    id: tid,
    title: t.length > MAX_TITLE ? t.slice(0, MAX_TITLE) : t,
    status: status as Status,
    assignee: str(get(raw, 'assignee'), MAX_MEMBER),
    due: typeof due === 'string' && DUE_RE.test(due) ? due : null,
    priority: PRIORITIES.includes(priority as Priority) ? (priority as Priority) : 'medium',
    sourceNoteId: id(get(raw, 'sourceNoteId')),
    position: num(get(raw, 'position')) ?? index + 1,
    notes: typeof notes === 'string' ? notes.slice(0, MAX_TASK_NOTES) : '',
    createdAt: iso(get(raw, 'createdAt'), now),
    blockedBy: blockers(get(raw, 'blockedBy'), tid),
  };
}

/** Rebuilds a State from untrusted input: fresh plain objects, malformed records dropped. */
export function sanitizeState(raw: unknown): State | null {
  if (!isRec(raw)) return null;
  const now = new Date().toISOString();
  const rawMembers = get(raw, 'members');
  const rawNotes = get(raw, 'notes');
  const rawTasks = get(raw, 'tasks');

  const members: string[] = [];
  if (Array.isArray(rawMembers)) {
    for (const m of rawMembers) {
      const name = str(m, MAX_MEMBER);
      if (name && !members.includes(name)) members.push(name);
      if (members.length >= MAX_MEMBERS) break;
    }
  }

  const notes: Note[] = [];
  const noteIds = new Set<string>();
  if (Array.isArray(rawNotes)) {
    for (const n of rawNotes.slice(0, MAX_RECORDS)) {
      const note = sanitizeNote(n, now);
      if (note && !noteIds.has(note.id)) {
        noteIds.add(note.id);
        notes.push(note);
      }
    }
  }

  const tasks: Task[] = [];
  const taskIds = new Set<string>();
  if (Array.isArray(rawTasks)) {
    rawTasks.slice(0, MAX_RECORDS).forEach((t, i) => {
      const task = sanitizeTask(t, i, now);
      if (task && !taskIds.has(task.id)) {
        taskIds.add(task.id);
        tasks.push(task);
      }
    });
  }

  // Blockers may only point at tasks that survived sanitizing.
  for (const t of tasks) if (t.blockedBy.some((b) => !taskIds.has(b))) t.blockedBy = t.blockedBy.filter((b) => taskIds.has(b));

  return { teamName: str(get(raw, 'teamName'), MAX_TEAM) ?? 'My team', members, notes, tasks };
}

/** v1 (`deskmind:workspace:v1`) → current State (blockedBy [], tags []). updatedAt = createdAt, extraction null, task notes '' and createdAt now. */
export function migrateV1(raw: unknown): State | null {
  if (!isRec(raw)) return null;
  const notes = get(raw, 'notes');
  const tasks = get(raw, 'tasks');
  if (!Array.isArray(notes) || !Array.isArray(tasks)) return null;
  return sanitizeState({
    teamName: get(raw, 'teamName'),
    members: get(raw, 'members'),
    notes: notes.map((n) => (isRec(n) ? { id: get(n, 'id'), title: get(n, 'title'), body: get(n, 'body'), createdAt: get(n, 'createdAt') } : null)),
    tasks: tasks.map((t) => (isRec(t) ? pick(t, ['id', 'title', 'status', 'assignee', 'due', 'priority', 'sourceNoteId', 'position']) : null)),
  });
}

function pick(o: Rec, keys: string[]): Rec {
  const out: Rec = {};
  for (const k of keys) out[k] = get(o, k);
  return out;
}

// v1 blob steps, in order. v2/v3 -> v4 need no transform of their own: the key layout is unchanged,
// sanitizeTask fills blockedBy: [] and sanitizeNote fills tags: [], so loadState reads them with
// loadStore and rewrites them as v4.
const MIGRATIONS: ((raw: unknown) => State | null)[] = [migrateV1];

export function isQuotaError(e: unknown): boolean {
  return (
    e instanceof DOMException &&
    (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED' || e.code === 22 || e.code === 1014)
  );
}

function safeSet(kv: KV, key: string, value: string): WriteResult {
  try {
    kv.setItem(key, value);
    return 'ok';
  } catch (e) {
    return isQuotaError(e) ? 'quota' : 'blocked';
  }
}

function safeGet(kv: KV, key: string): string | null {
  try {
    return kv.getItem(key);
  } catch {
    return null;
  }
}

function parse(raw: string | null): { ok: true; value: unknown } | { ok: false } {
  if (raw === null) return { ok: true, value: null };
  try {
    return { ok: true, value: JSON.parse(raw) as unknown };
  } catch {
    return { ok: false };
  }
}

export function writeNote(kv: KV, note: Note): WriteResult {
  return safeSet(kv, KEYS.notePrefix + note.id, JSON.stringify({ id: note.id, body: note.body, extraction: note.extraction }));
}

export function writeMeta(kv: KV, state: State): WriteResult {
  const meta = {
    teamName: state.teamName,
    members: state.members,
    notes: state.notes.map((n) => ({ id: n.id, title: n.title, createdAt: n.createdAt, updatedAt: n.updatedAt, tags: n.tags, source: n.source, plan: n.plan })),
    tasks: state.tasks,
  };
  return safeSet(kv, KEYS.meta, JSON.stringify(meta));
}

/** Notes first, then meta, then the version marker, so a partial write never looks like a complete store. */
export function writeAll(kv: KV, state: State): WriteResult {
  for (const n of state.notes) {
    const r = writeNote(kv, n);
    if (r !== 'ok') return r;
  }
  const m = writeMeta(kv, state);
  if (m !== 'ok') return m;
  return safeSet(kv, KEYS.version, String(SCHEMA_VERSION));
}

export function removeNoteKey(kv: KV, noteId: string): void {
  try {
    kv.removeItem(KEYS.notePrefix + noteId);
  } catch {
    // Storage blocked: nothing to clean up.
  }
}

function loadStore(kv: KV): State | null {
  const meta = parse(safeGet(kv, KEYS.meta));
  if (!meta.ok || !isRec(meta.value)) return null;
  const metaNotes = get(meta.value, 'notes');
  const notes: Rec[] = [];
  if (Array.isArray(metaNotes)) {
    for (const m of metaNotes.slice(0, MAX_RECORDS)) {
      if (!isRec(m)) continue;
      const nid = id(get(m, 'id'));
      if (!nid) continue;
      const stored = parse(safeGet(kv, KEYS.notePrefix + nid));
      const rec = stored.ok && isRec(stored.value) && get(stored.value, 'id') === nid ? stored.value : null;
      notes.push({
        id: nid,
        title: get(m, 'title'),
        createdAt: get(m, 'createdAt'),
        updatedAt: get(m, 'updatedAt'),
        tags: get(m, 'tags'),
        source: get(m, 'source'),
        plan: get(m, 'plan'),
        body: rec ? get(rec, 'body') : '',
        extraction: rec ? get(rec, 'extraction') : null,
      });
    }
  }
  return sanitizeState({
    teamName: get(meta.value, 'teamName'),
    members: get(meta.value, 'members'),
    notes,
    tasks: get(meta.value, 'tasks'),
  });
}

export function loadState(kv: KV): { state: State | null; issue: 'migration-failed' | null } {
  const version = safeGet(kv, KEYS.version);
  if (version === String(SCHEMA_VERSION)) {
    const state = loadStore(kv);
    return state ? { state, issue: null } : { state: null, issue: 'migration-failed' };
  }
  if (version === '2' || version === '3') {
    // Same key layout; only blockedBy (v3) and note tags (v4) are new. Nothing is removed: writeAll overwrites meta and
    // note keys in place and bumps the version marker last, so a failed write leaves the old store readable.
    const state = loadStore(kv);
    if (!state) return { state: null, issue: 'migration-failed' };
    writeAll(kv, state);
    return { state, issue: null };
  }
  if (version !== null) return { state: null, issue: 'migration-failed' }; // unknown (newer) schema: never overwrite it

  const v1Raw = safeGet(kv, KEYS.v1);
  if (v1Raw === null) return { state: null, issue: null };
  const parsed = parse(v1Raw);
  if (!parsed.ok) return { state: null, issue: 'migration-failed' };
  let state: State | null = null;
  let input: unknown = parsed.value;
  for (const step of MIGRATIONS) {
    state = step(input);
    if (!state) return { state: null, issue: 'migration-failed' };
    input = state;
  }
  if (!state) return { state: null, issue: 'migration-failed' };
  if (writeAll(kv, state) === 'ok') {
    try {
      kv.removeItem(KEYS.v1);
    } catch {
      // Keep v1; the next load sees v2 first anyway.
    }
  }
  return { state, issue: null };
}
