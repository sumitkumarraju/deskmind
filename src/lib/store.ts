import { useSyncExternalStore } from 'react';
import type { Priority } from '../engine/types.ts';
import { todayIso } from '../engine/dates.ts';
import { createDebouncer } from './autosave.ts';
import { wouldCycle } from './dependencies.ts';
import { cleanTags } from './tags.ts';
import {
  KEYS,
  loadState,
  removeNoteKey,
  writeAll,
  writeMeta,
  writeNote,
  type KV,
  type Note,
  type NoteSource,
  type MeetingPlan,
  type State,
  type Status,
  type Task,
  type Extraction,
  type WriteResult,
} from './persist.ts';
import { emptyState } from './sample.ts';
import { DEMO_TITLE, demoState, isDisposable } from './demo.ts';
import { DELETED_KEY, MAX_DELETED, parseDeletedIds } from './deleted.ts';
import { accountKeys } from './accountData.ts';
import { SAMPLE_KEY, parseSampleRecord, sampleRecord, stripSample, untouchedSampleNoteIds, untouchedSampleTaskIds } from './sampleMark.ts';

// Browser-local workspace store; synced outcomes map to migrations/ (Amplify Gen 3 backend).
// Persistence lives in persist.ts (schema v3, per-note keys); this module is the React facade.

export type { Status, Note, Task, State, Extraction, DecisionRef } from './persist.ts';

export type NewTask = {
  title: string;
  assignee: string | null;
  due: string | null;
  priority: Priority;
  sourceNoteId: string | null;
  notes?: string;
  blockedBy?: string[];
};
export type SaveStatus = 'saving' | 'saved' | 'error';
export type StorageIssue = null | 'quota' | 'blocked' | 'migration-failed';

const UNDO_MS = 6000;
const isBrowser = typeof window !== 'undefined';

// ---------- storage access ----------

function getKV(): KV | null {
  if (!isBrowser) return null;
  try {
    return window.localStorage; // the getter itself throws when storage is blocked
  } catch {
    return null;
  }
}

const kv = getKV();
let issue: StorageIssue = null;
// False while a failed migration's v1 data must be left untouched; Reset re-enables it.
let persistEnabled = kv !== null;

function init(): State {
  if (!isBrowser) return emptyState();
  if (!kv) {
    issue = 'blocked';
    return emptyState();
  }
  try {
    const r = loadState(kv);
    if (r.issue === 'migration-failed') {
      issue = 'migration-failed';
      persistEnabled = false; // in memory only, so the old data is kept
      return emptyState();
    }
    if (r.state) return r.state;
    const fresh = emptyState();
    const w = writeAll(kv, fresh);
    if (w !== 'ok') issue = w;
    return fresh;
  } catch {
    issue = 'blocked';
    persistEnabled = false;
    return emptyState();
  }
}

// Remembers what the demo's sample looked like when loaded, so team sync skips it untouched (MD-05).
function markSample(store: KV, fresh: State) {
  try {
    store.setItem(SAMPLE_KEY, JSON.stringify(sampleRecord(fresh)));
  } catch {
    // Storage full: the sample then syncs like the user's own tasks (the pre-MD-05 behavior).
  }
}

let state: State = init();

// ---------- save status store ----------

let save: { status: SaveStatus; issue: StorageIssue } = { status: issue ? 'error' : 'saved', issue };
const saveListeners = new Set<() => void>();

function setSave(status: SaveStatus, nextIssue: StorageIssue) {
  issue = nextIssue;
  if (save.status === status && save.issue === nextIssue) return;
  save = { status, issue: nextIssue };
  saveListeners.forEach((l) => l());
}

const NOTE_KEY = 'note:';

function report(r: WriteResult) {
  if (r === 'ok') setSave(saver.pending() ? 'saving' : 'saved', issue === 'migration-failed' ? issue : null);
  else setSave('error', r);
}

function persist(fn: (store: KV) => WriteResult) {
  if (!kv || !persistEnabled) {
    // Nothing can be written: keep working in memory and keep the indicator red.
    setSave('error', issue);
    return;
  }
  report(fn(kv));
}

const saver = createDebouncer(400, (key) => {
  if (key === 'meta') {
    persist((s) => writeMeta(s, state));
    return;
  }
  const id = key.slice(NOTE_KEY.length);
  const note = state.notes.find((n) => n.id === id);
  if (note) persist((s) => writeNote(s, note));
});

function writeMetaNow() {
  saver.cancel('meta');
  persist((s) => writeMeta(s, state));
}

function writeNoteNow(note: Note) {
  saver.cancel(NOTE_KEY + note.id);
  persist((s) => writeNote(s, note));
}

// ---------- workspace store ----------

const listeners = new Set<() => void>();

function set(next: State) {
  state = next;
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

function subscribeSave(l: () => void) {
  saveListeners.add(l);
  return () => {
    saveListeners.delete(l);
  };
}

export function useWorkspace(): State {
  return useSyncExternalStore(subscribe, () => state, () => state);
}

export function useSaveStatus(): { status: SaveStatus; issue: StorageIssue } {
  return useSyncExternalStore(subscribeSave, () => save, () => save);
}

/** Plain subscription to workspace changes (used by the team sync runner). */
export function subscribeWorkspace(l: () => void): () => void {
  return subscribe(l);
}

export function getState(): State {
  return state;
}

export function flushSaves(): void {
  saver.flush();
}

export function dismissStorageIssue(): void {
  setSave(save.status, null);
}

/**
 * True when the workspace in memory is the one stored in this browser (CR-01). False while a failed
 * load is shown as an empty in-memory workspace, or storage is blocked: team sync must not push from it.
 */
export function workspaceTrusted(): boolean {
  return kv !== null && persistEnabled && issue !== 'migration-failed';
}

// ---------- deleted task ids (team sync tombstones) ----------

// Task ids the user deleted here and the team has not been told about yet. Team sync pushes a
// tombstone only for these; a task that is missing for any other reason is pulled again (CR-01).
// Its own key, so the v4 store format is unchanged and older builds ignore it.
let deletedMem: string[] = kv && persistEnabled ? parseDeletedIds(safeRead(DELETED_KEY)) : [];

function safeRead(key: string): string | null {
  try {
    return kv ? kv.getItem(key) : null;
  } catch {
    return null;
  }
}

function writeDeleted(next: string[]) {
  deletedMem = next;
  if (!kv || !persistEnabled) return;
  try {
    if (next.length) kv.setItem(DELETED_KEY, JSON.stringify(next));
    else kv.removeItem(DELETED_KEY);
  } catch {
    // Storage full or blocked: the in-memory list still drives this tab's next push.
  }
}

/** Ids deleted here and not yet pushed as tombstones (read fresh, so another tab's deletes count). */
export function deletedTaskIds(): Set<string> {
  if (kv && persistEnabled) deletedMem = parseDeletedIds(safeRead(DELETED_KEY));
  return new Set(deletedMem);
}

/** Sample tasks and notes still exactly as seeded here: team sync leaves them out (MD-05). */
export function untouchedSample(): { taskIds: Set<string>; noteIds: Set<string> } {
  const rec = parseSampleRecord(safeRead(SAMPLE_KEY));
  return { taskIds: untouchedSampleTaskIds(state.tasks, rec), noteIds: untouchedSampleNoteIds(state.notes, rec) };
}

/** Drops ids whose tombstone reached the team (or that never needed one). */
export function forgetDeletedTasks(ids: Iterable<string>): void {
  const drop = new Set(ids);
  if (drop.size === 0) return;
  const current = [...deletedTaskIds()];
  const next = current.filter((id) => !drop.has(id));
  if (next.length !== current.length) writeDeleted(next);
}

function rememberDeletedTask(id: string) {
  const current = [...deletedTaskIds()].filter((x) => x !== id);
  writeDeleted([...current, id].slice(-MAX_DELETED));
}

if (isBrowser) {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushSaves();
  });
  window.addEventListener('pagehide', () => flushSaves());
  // Another tab wrote: reload so the two tabs do not overwrite each other. Local pending edits win.
  window.addEventListener('storage', (e) => {
    if (!kv || !persistEnabled || saver.pending()) return;
    if (e.key?.startsWith('deskmind:')) {
      const r = loadState(kv);
      if (r.state) set(r.state);
    }
  });
}

// ---------- undo ----------

type Deleted = { kind: 'note'; note: Note; index: number } | { kind: 'task'; task: Task; index: number };
let lastDeleted: Deleted | null = null;
let undoTimer: ReturnType<typeof setTimeout> | null = null;

function finalizeDeleted() {
  if (undoTimer !== null) clearTimeout(undoTimer);
  undoTimer = null;
  const d = lastDeleted;
  lastDeleted = null;
  if (d?.kind === 'note' && kv && persistEnabled && !state.notes.some((n) => n.id === d.note.id)) removeNoteKey(kv, d.note.id);
}

function rememberDeleted(d: Deleted) {
  finalizeDeleted(); // a newer delete replaces the undo slot; the older note key goes now
  lastDeleted = d;
  undoTimer = setTimeout(finalizeDeleted, UNDO_MS);
}

/** Undo the last delete within 6000 ms. Returns false when there is nothing to undo. */
export function restoreDeleted(): boolean {
  const d = lastDeleted;
  if (!d) return false;
  if (undoTimer !== null) clearTimeout(undoTimer);
  undoTimer = null;
  lastDeleted = null;
  if (d.kind === 'note') {
    if (state.notes.some((n) => n.id === d.note.id)) return false;
    const notes = [...state.notes];
    notes.splice(Math.min(d.index, notes.length), 0, d.note);
    set({ ...state, notes });
    writeNoteNow(d.note);
  } else {
    if (state.tasks.some((t) => t.id === d.task.id)) return false;
    const tasks = [...state.tasks];
    tasks.splice(Math.min(d.index, tasks.length), 0, d.task);
    set({ ...state, tasks });
    forgetDeletedTasks([d.task.id]);
  }
  writeMetaNow();
  return true;
}

// ---------- notes ----------

export function createNote(title: string, body: string, source?: NoteSource): Note {
  const now = new Date().toISOString();
  const note: Note = { id: crypto.randomUUID(), title, body, createdAt: now, updatedAt: now, extraction: null, tags: [], ...(source ? { source } : {}) };
  set({ ...state, notes: [note, ...state.notes] });
  writeNoteNow(note);
  writeMetaNow();
  return note;
}

/** Adds several notes in one write (calendar import). createdAt carries the meeting date. */
export function createNotes(items: readonly { title: string; body: string; createdAt: string; tags: string[]; plan?: MeetingPlan }[]): Note[] {
  if (items.length === 0) return [];
  const now = new Date().toISOString();
  const created: Note[] = items.map((i) => ({
    id: crypto.randomUUID(),
    title: i.title,
    body: i.body,
    createdAt: i.createdAt,
    updatedAt: now,
    extraction: null,
    tags: cleanTags(i.tags),
    ...(i.plan ? { plan: i.plan } : {}),
  }));
  set({ ...state, notes: [...created, ...state.notes] });
  for (const n of created) writeNoteNow(n);
  writeMetaNow();
  return created;
}

export function updateNote(id: string, patch: Partial<Pick<Note, 'title' | 'body'>>): void {
  const current = state.notes.find((n) => n.id === id);
  if (!current) return;
  const title = patch.title ?? current.title;
  const body = patch.body ?? current.body;
  if (title === current.title && body === current.body) return;
  const next: Note = { ...current, title, body, updatedAt: new Date().toISOString() };
  set({ ...state, notes: state.notes.map((n) => (n.id === id ? next : n)) });
  if (body !== current.body) saver.schedule(NOTE_KEY + id);
  saver.schedule('meta'); // title and updatedAt live in meta
  setSave('saving', issue);
}

/** Sets or clears how a planned meeting starts by itself. */
export function setPlan(id: string, plan: MeetingPlan | null): void {
  set({ ...state, notes: state.notes.map((n) => (n.id === id ? { ...n, plan: plan ?? undefined } : n)) });
  writeMetaNow();
}

/** Puts a recording into the note of the meeting it was planned for. null when that note is gone. */
export function saveRecording(id: string, transcript: string, source: NoteSource): Note | null {
  const current = state.notes.find((n) => n.id === id);
  if (!current) return null;
  const body = current.body.trim() ? `${current.body.trimEnd()}\n\n${transcript}` : transcript;
  const next: Note = { ...current, body, source, plan: undefined, updatedAt: new Date().toISOString() };
  set({ ...state, notes: state.notes.map((n) => (n.id === id ? next : n)) });
  writeNoteNow(next);
  writeMetaNow();
  return next;
}

/** Replaces a note's folder tags (cleaned) without touching updatedAt; tags live in meta. */
export function setNoteTags(id: string, tags: string[]): void {
  const current = state.notes.find((n) => n.id === id);
  if (!current) return;
  const clean = cleanTags(tags);
  if (clean.length === current.tags.length && clean.every((t, i) => t === current.tags[i])) return;
  const next: Note = { ...current, tags: clean };
  set({ ...state, notes: state.notes.map((n) => (n.id === id ? next : n)) });
  writeMetaNow();
}

/** Stores the latest extraction on the note without touching updatedAt. */
export function saveExtraction(id: string, ex: Extraction): void {
  const current = state.notes.find((n) => n.id === id);
  if (!current) return;
  const next: Note = { ...current, extraction: ex };
  set({ ...state, notes: state.notes.map((n) => (n.id === id ? next : n)) });
  writeNoteNow(next);
}

export function deleteNote(id: string): Note | null {
  const index = state.notes.findIndex((n) => n.id === id);
  if (index < 0) return null;
  const note = state.notes[index];
  saver.cancel(NOTE_KEY + id);
  set({ ...state, notes: state.notes.filter((n) => n.id !== id) });
  writeMetaNow();
  rememberDeleted({ kind: 'note', note, index });
  return note;
}

// ---------- tasks ----------

export function addTasks(items: NewTask[]): Task[] {
  if (items.length === 0) return [];
  const now = new Date().toISOString();
  const top = Math.min(0, ...state.tasks.filter((t) => t.status === 'todo').map((t) => t.position));
  const created: Task[] = items.map((item, i) => ({
    id: crypto.randomUUID(),
    title: item.title,
    status: 'todo',
    assignee: item.assignee,
    due: item.due,
    priority: item.priority,
    sourceNoteId: item.sourceNoteId,
    position: top - items.length + i,
    notes: item.notes ?? '',
    createdAt: now,
    blockedBy: item.blockedBy ? [...item.blockedBy] : [],
  }));
  set({ ...state, tasks: [...created, ...state.tasks] });
  writeMetaNow();
  return created;
}

export function moveTask(id: string, status: Status, position: number): void {
  set({ ...state, tasks: state.tasks.map((t) => (t.id === id ? { ...t, status, position } : t)) });
  writeMetaNow();
}

/** Sets status and position = i + 1 for each id in order; unlisted tasks keep their values. */
export function reorderColumn(status: Status, orderedIds: string[]): void {
  const order = new Map(orderedIds.map((id, i) => [id, i + 1]));
  set({
    ...state,
    tasks: state.tasks.map((t) => {
      const p = order.get(t.id);
      return p === undefined ? t : { ...t, status, position: p };
    }),
  });
  writeMetaNow();
}

export function updateTask(id: string, patch: Partial<Omit<Task, 'id'>>): void {
  set({ ...state, tasks: state.tasks.map((t) => (t.id === id ? { ...t, ...patch, id: t.id } : t)) });
  writeMetaNow();
}

// ---------- blockers ----------

function canBlock(tasks: readonly Task[], taskId: string, blockerId: string): boolean {
  if (taskId === blockerId) return false;
  const task = tasks.find((t) => t.id === taskId);
  if (!task || !tasks.some((t) => t.id === blockerId)) return false;
  if (task.blockedBy.includes(blockerId)) return false;
  return !wouldCycle(tasks, taskId, blockerId);
}

function withBlocker(tasks: readonly Task[], taskId: string, blockerId: string): Task[] {
  return tasks.map((t) => (t.id === taskId ? { ...t, blockedBy: [...t.blockedBy, blockerId] } : t));
}

/** Makes taskId wait on blockerId. False on self, duplicate, unknown id or a loop. */
export function addBlocker(taskId: string, blockerId: string): boolean {
  if (!canBlock(state.tasks, taskId, blockerId)) return false;
  set({ ...state, tasks: withBlocker(state.tasks, taskId, blockerId) });
  writeMetaNow();
  return true;
}

export function removeBlocker(taskId: string, blockerId: string): void {
  const task = state.tasks.find((t) => t.id === taskId);
  if (!task || !task.blockedBy.includes(blockerId)) return;
  set({ ...state, tasks: state.tasks.map((t) => (t.id === taskId ? { ...t, blockedBy: t.blockedBy.filter((b) => b !== blockerId) } : t)) });
  writeMetaNow();
}

/** Applies detected links with the same checks as addBlocker; one write. Returns how many were added. */
export function linkDependencies(links: readonly { blocked: string; blocker: string }[]): number {
  let tasks: Task[] = state.tasks;
  let added = 0;
  for (const l of links) {
    if (!canBlock(tasks, l.blocked, l.blocker)) continue;
    tasks = withBlocker(tasks, l.blocked, l.blocker);
    added++;
  }
  if (added === 0) return 0;
  set({ ...state, tasks });
  writeMetaNow();
  return added;
}

export function deleteTask(id: string): Task | null {
  const index = state.tasks.findIndex((t) => t.id === id);
  if (index < 0) return null;
  const task = state.tasks[index];
  set({ ...state, tasks: state.tasks.filter((t) => t.id !== id) });
  writeMetaNow();
  rememberDeletedTask(id);
  rememberDeleted({ kind: 'task', task, index });
  return task;
}

// ---------- people ----------

const MAX_ROSTER = 50;
const MAX_PERSON = 40;

/** Adds someone to the roster. False when the name is empty, already there, or the roster is full. */
export function addMember(raw: string): boolean {
  const name = raw.trim().replace(/\s+/g, ' ').slice(0, MAX_PERSON);
  if (!name || state.members.length >= MAX_ROSTER || state.members.some((m) => m.toLowerCase() === name.toLowerCase())) return false;
  set({ ...state, members: [...state.members, name] });
  writeMetaNow();
  return true;
}

/** Takes someone off the roster; tasks they own keep their name. */
export function removeMember(name: string): void {
  if (!state.members.includes(name)) return;
  set({ ...state, members: state.members.filter((m) => m !== name) });
  writeMetaNow();
}

// ---------- team sync ----------

/**
 * Applies rows pulled from the team (lib/cloud/syncRunner): replaces or inserts tasks by id, removes
 * removeIds and adds member names to the roster (cap 50, existing order kept). This is not a local
 * edit for sync purposes: the runner compares the store against its own snapshot, so no flag is
 * needed. Blockers that point at unknown tasks are dropped, as on load.
 */
export function applyRemote({ upserts, removeIds, members }: { upserts: Task[]; removeIds: string[]; members: string[] }): void {
  if (upserts.length === 0 && removeIds.length === 0 && members.every((m) => state.members.includes(m))) return;
  const drop = new Set(removeIds);
  const incoming = new Map(upserts.map((t) => [t.id, t]));
  let tasks = state.tasks.filter((t) => !drop.has(t.id)).map((t) => incoming.get(t.id) ?? t);
  const known = new Set(tasks.map((t) => t.id));
  const added = upserts.filter((t) => !known.has(t.id) && !drop.has(t.id));
  tasks = [...added, ...tasks];
  const ids = new Set(tasks.map((t) => t.id));
  tasks = tasks.map((t) => (t.blockedBy.every((b) => ids.has(b)) ? t : { ...t, blockedBy: t.blockedBy.filter((b) => ids.has(b)) }));
  const roster = [...state.members];
  for (const m of members) {
    const name = m.trim().slice(0, MAX_PERSON);
    if (name && !roster.includes(name) && roster.length < MAX_ROSTER) roster.push(name);
  }
  set({ ...state, tasks, members: roster });
  writeMetaNow();
}

// ---------- reset ----------

/** Empties the workspace (including a v1 blob that failed to migrate). The sign-in and preferences stay. */
export function resetWorkspace(): void {
  const drop = new Set(kv ? accountKeys(kv) : []);
  resetTo((k) => drop.has(k));
}

/**
 * Removes the sample team from this browser and keeps everything of the user's own. Runs when an
 * account signs in, so a demo tried before never becomes part of it, and once per start for
 * workspaces that older builds filled with the sample.
 */
export function dropSample(): void {
  if (!workspaceTrusted()) return;
  const out = stripSample(state, parseSampleRecord(safeRead(SAMPLE_KEY)));
  if (!out) return;
  // A sample task that was changed may have reached the team: remove it there too.
  const untouched = untouchedSample().taskIds;
  const gone = out.taskIds.filter((id) => !untouched.has(id));
  if (gone.length) writeDeleted([...new Set([...deletedTaskIds(), ...gone])].slice(-MAX_DELETED));
  for (const id of out.noteIds) saver.cancel(NOTE_KEY + id);
  set(out.state);
  writeMetaNow();
  if (save.status === 'error') return; // not written: the mark stays, so the next start tries again
  for (const id of out.noteIds) if (kv) removeNoteKey(kv, id);
  try {
    kv?.removeItem(SAMPLE_KEY);
  } catch {
    // blocked storage
  }
}

/**
 * Sign-out "Remove from this device" (HI-02): notes, tasks, the team sync state and the owner mark
 * leave this browser and an empty workspace is written. The sign-in record and device preferences
 * (accountData.ts KEEP) stay; the caller clears the session.
 */
export function clearAccountData(): void {
  const drop = new Set(kv ? accountKeys(kv) : []);
  if (!workspaceTrusted()) {
    // A store this build could not read (newer schema) stays for the build that can; team data goes.
    const isStore = (k: string) => k === KEYS.version || k === KEYS.meta || k === KEYS.v1 || k.startsWith(KEYS.notePrefix);
    try {
      for (const k of drop) if (!isStore(k)) kv?.removeItem(k);
    } catch {
      // blocked storage
    }
    deletedMem = [];
    set(emptyState());
    return;
  }
  resetTo((k) => drop.has(k));
}

/** True when replacing the workspace loses nothing of the user's: empty, or the untouched sample. */
export function workspaceIsDisposable(): boolean {
  return isDisposable(state, untouchedSample());
}

/**
 * One-click demo: replaces the workspace (notes, tasks, team sync state; never the sign-in) with
 * the sample team and a bilingual Hindi + English meeting. Returns the meeting's note id.
 * Callers ask first unless workspaceIsDisposable().
 */
export function loadDemoWorkspace(): string {
  let noteId = '';
  const build = () => {
    const d = demoState(todayIso(), () => crypto.randomUUID(), new Date().toISOString());
    noteId = d.noteId;
    return d.state;
  };
  const drop = new Set(kv ? accountKeys(kv) : []);
  resetTo((k) => drop.has(k), build);
  return noteId;
}

function resetTo(remove: (key: string) => boolean, build: () => State = emptyState): void {
  for (const n of state.notes) saver.cancel(NOTE_KEY + n.id);
  saver.cancel('meta');
  if (undoTimer !== null) clearTimeout(undoTimer);
  undoTimer = null;
  lastDeleted = null;
  const fresh = build();
  if (kv) {
    try {
      const keys: string[] = [];
      for (let i = 0; i < kv.length; i++) {
        const k = kv.key(i);
        if (k && remove(k)) keys.push(k);
      }
      for (const k of keys) kv.removeItem(k);
      persistEnabled = true;
      if (issue === 'migration-failed') issue = null;
    } catch {
      // Storage blocked: the write below reports it.
    }
  }
  deletedMem = [];
  set(fresh);
  persist((s) => {
    const w = writeAll(s, fresh);
    if (w === 'ok' && fresh.tasks.length) markSample(s, fresh); // only the demo brings its own tasks
    return w;
  });
}

// Older builds filled every new workspace with the sample. A demo opened on purpose stays.
if (isBrowser && !state.notes.some((n) => n.title === DEMO_TITLE)) dropSample();
