import { useSyncExternalStore } from 'react';
import type { Priority } from '../engine/types.ts';
import { createDebouncer } from './autosave.ts';
import {
  loadState,
  removeNoteKey,
  writeAll,
  writeMeta,
  writeNote,
  type KV,
  type Note,
  type State,
  type Status,
  type Task,
  type Extraction,
  type WriteResult,
} from './persist.ts';

// Browser-local workspace store shaped like the Amplify schema (amplify/data/resource.ts).
// Persistence lives in persist.ts (schema v2, per-note keys); this module is the React facade.

export type { Status, Note, Task, State, Extraction, DecisionRef } from './persist.ts';

export type NewTask = {
  title: string;
  assignee: string | null;
  due: string | null;
  priority: Priority;
  sourceNoteId: string | null;
  notes?: string;
};
export type SaveStatus = 'saving' | 'saved' | 'error';
export type StorageIssue = null | 'quota' | 'blocked' | 'migration-failed';

const SAMPLE_NOTE = `Weekly product sync, Thursday.

Good energy after the Acorn pilot call. We agreed to keep the free tier at three seats.
Priya will send the revised pricing deck to Acorn by Friday.
Tomas: fix the CSV import crash before the demo, it is blocking two customers.
Marco should book the venue for the January offsite by next week.
@Amara draft the onboarding email sequence.
We'll go with Postmark for transactional email.`;

export const SAMPLE_MEETING = SAMPLE_NOTE;

const UNDO_MS = 6000;
const isBrowser = typeof window !== 'undefined';

function seed(): State {
  const now = new Date().toISOString();
  const task = (title: string, status: Status, assignee: string, priority: Priority): Task => ({
    id: crypto.randomUUID(),
    title,
    status,
    assignee,
    due: null,
    priority,
    sourceNoteId: null,
    position: 1,
    notes: '',
    createdAt: now,
  });
  return {
    teamName: 'Northwind Product',
    members: ['Priya', 'Tomas', 'Marco', 'Amara'],
    notes: [{ id: crypto.randomUUID(), title: 'Weekly product sync', body: SAMPLE_NOTE, createdAt: now, updatedAt: now, extraction: null }],
    tasks: [
      task('Ship billing settings page', 'doing', 'Amara', 'medium'),
      task('Write Q1 hiring plan', 'todo', 'Marco', 'low'),
      task('Migrate status page to new domain', 'done', 'Tomas', 'low'),
    ],
  };
}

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
  if (!isBrowser) return seed();
  if (!kv) {
    issue = 'blocked';
    return seed();
  }
  try {
    const r = loadState(kv);
    if (r.issue === 'migration-failed') {
      issue = 'migration-failed';
      persistEnabled = false; // in memory only, so the old data is kept
      return seed();
    }
    if (r.state) return r.state;
    const fresh = seed();
    const w = writeAll(kv, fresh);
    if (w !== 'ok') issue = w;
    return fresh;
  } catch {
    issue = 'blocked';
    persistEnabled = false;
    return seed();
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

export function getState(): State {
  return state;
}

export function flushSaves(): void {
  saver.flush();
}

export function dismissStorageIssue(): void {
  setSave(save.status, null);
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
  }
  writeMetaNow();
  return true;
}

// ---------- notes ----------

export function createNote(title: string, body: string): Note {
  const now = new Date().toISOString();
  const note: Note = { id: crypto.randomUUID(), title, body, createdAt: now, updatedAt: now, extraction: null };
  set({ ...state, notes: [note, ...state.notes] });
  writeNoteNow(note);
  writeMetaNow();
  return note;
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

export function deleteTask(id: string): Task | null {
  const index = state.tasks.findIndex((t) => t.id === id);
  if (index < 0) return null;
  const task = state.tasks[index];
  set({ ...state, tasks: state.tasks.filter((t) => t.id !== id) });
  writeMetaNow();
  rememberDeleted({ kind: 'task', task, index });
  return task;
}

// ---------- reset ----------

/** Clears every deskmind: key (including a v1 blob that failed to migrate) and writes the sample workspace. */
export function resetWorkspace(): void {
  for (const n of state.notes) saver.cancel(NOTE_KEY + n.id);
  saver.cancel('meta');
  if (undoTimer !== null) clearTimeout(undoTimer);
  undoTimer = null;
  lastDeleted = null;
  const fresh = seed();
  if (kv) {
    try {
      const keys: string[] = [];
      for (let i = 0; i < kv.length; i++) {
        const k = kv.key(i);
        if (k?.startsWith('deskmind:')) keys.push(k);
      }
      for (const k of keys) kv.removeItem(k);
      persistEnabled = true;
      if (issue === 'migration-failed') issue = null;
    } catch {
      // Storage blocked: the write below reports it.
    }
  }
  set(fresh);
  persist((s) => writeAll(s, fresh));
}
