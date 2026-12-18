import { useSyncExternalStore } from 'react';
import type { Priority } from '../engine/types.ts';

// Browser-local store shaped like the Amplify schema (amplify/data/resource.ts).
// The Amplify-backed store will expose the same functions once the AWS backend is deployed.

export type Status = 'todo' | 'doing' | 'done';

export type Note = { id: string; title: string; body: string; createdAt: string };
export type Task = {
  id: string;
  title: string;
  status: Status;
  assignee: string | null;
  due: string | null;
  priority: Priority;
  sourceNoteId: string | null;
  position: number;
};

type State = { teamName: string; members: string[]; notes: Note[]; tasks: Task[] };

const KEY = 'deskmind:workspace:v1';

const SAMPLE_NOTE = `Weekly product sync, Thursday.

Good energy after the Acorn pilot call. We agreed to keep the free tier at three seats.
Priya will send the revised pricing deck to Acorn by Friday.
Tomas: fix the CSV import crash before the demo, it is blocking two customers.
Marco should book the venue for the January offsite by next week.
@Amara draft the onboarding email sequence.
We'll go with Postmark for transactional email.`;

function seed(): State {
  const noteId = crypto.randomUUID();
  return {
    teamName: 'Northwind Product',
    members: ['Priya', 'Tomas', 'Marco', 'Amara'],
    notes: [{ id: noteId, title: 'Weekly product sync', body: SAMPLE_NOTE, createdAt: new Date().toISOString() }],
    tasks: [
      { id: crypto.randomUUID(), title: 'Ship billing settings page', status: 'doing', assignee: 'Amara', due: null, priority: 'medium', sourceNoteId: null, position: 1 },
      { id: crypto.randomUUID(), title: 'Write Q1 hiring plan', status: 'todo', assignee: 'Marco', due: null, priority: 'low', sourceNoteId: null, position: 1 },
      { id: crypto.randomUUID(), title: 'Migrate status page to new domain', status: 'done', assignee: 'Tomas', due: null, priority: 'low', sourceNoteId: null, position: 1 },
    ],
  };
}

function load(): State {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw) as State;
  } catch {
    // Storage blocked or corrupt: fall back to a fresh sample workspace.
  }
  return seed();
}

let state = load();
const listeners = new Set<() => void>();

function set(next: State) {
  state = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // Private mode: keep working in memory.
  }
  listeners.forEach((l) => l());
}

export function useWorkspace(): State {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}

export const SAMPLE_MEETING = SAMPLE_NOTE;

export function createNote(title: string, body: string): Note {
  const note = { id: crypto.randomUUID(), title, body, createdAt: new Date().toISOString() };
  set({ ...state, notes: [note, ...state.notes] });
  return note;
}

export function updateNote(id: string, patch: Partial<Pick<Note, 'title' | 'body'>>) {
  set({ ...state, notes: state.notes.map((n) => (n.id === id ? { ...n, ...patch } : n)) });
}

export function deleteNote(id: string) {
  set({ ...state, notes: state.notes.filter((n) => n.id !== id) });
}

export function addTasks(items: Omit<Task, 'id' | 'position' | 'status'>[]) {
  const top = Math.min(0, ...state.tasks.filter((t) => t.status === 'todo').map((t) => t.position));
  const created = items.map((item, i) => ({ ...item, id: crypto.randomUUID(), status: 'todo' as const, position: top - items.length + i }));
  set({ ...state, tasks: [...created, ...state.tasks] });
}

export function moveTask(id: string, status: Status, position: number) {
  set({ ...state, tasks: state.tasks.map((t) => (t.id === id ? { ...t, status, position } : t)) });
}

export function updateTask(id: string, patch: Partial<Omit<Task, 'id'>>) {
  set({ ...state, tasks: state.tasks.map((t) => (t.id === id ? { ...t, ...patch } : t)) });
}

export function deleteTask(id: string) {
  set({ ...state, tasks: state.tasks.filter((t) => t.id !== id) });
}

export function resetWorkspace() {
  set(seed());
}
