// Live search index bound to the workspace store (D-08, WS-08). Built lazily on first use
// (palette open or sidebar search), then kept current with incremental upsert/remove on
// every store change. Never rebuilt from scratch. Lives in memory in this tab only.
import { useSyncExternalStore } from 'react';
import { getState, useWorkspace, type State } from '../store.ts';
import { createIndex, type Hit, type SearchIndex } from './index.ts';

export type { Hit } from './index.ts';
export type LiveResults = { note: Hit[]; task: Hit[]; decision: Hit[]; matchTerms: Set<string> };

type Status = { ready: boolean; building: boolean; buildMs: number };

let status: Status = { ready: false, building: false, buildMs: 0 };
const listeners = new Set<() => void>();
let index: SearchIndex | null = null;
let synced: State | null = null;
// docId (or 'ex:<noteId>' for a note's extraction) -> the source object it was indexed from
const seen = new Map<string, object>();
// noteId -> decision doc ids indexed for that note's extraction
const decisionIds = new Map<string, string[]>();

const EMPTY: LiveResults = { note: [], task: [], decision: [], matchTerms: new Set() };

function setStatus(next: Status) {
  status = next;
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function decisionDocId(noteId: string, start: number): string {
  return `decision:${noteId}:${start}`;
}

/** Splits `decision:<noteId>:<start>` (note ids may contain ':'). */
export function parseDecisionDocId(id: string): { noteId: string; start: number } | null {
  if (!id.startsWith('decision:')) return null;
  const rest = id.slice('decision:'.length);
  const i = rest.lastIndexOf(':');
  if (i <= 0) return null;
  const start = Number(rest.slice(i + 1));
  return Number.isInteger(start) ? { noteId: rest.slice(0, i), start } : null;
}

/** Brings the index up to date with `state`, touching only records whose object identity changed. */
function sync(idx: SearchIndex, state: State): void {
  if (synced === state) return;
  const present = new Set<string>();

  for (const note of state.notes) {
    const id = `note:${note.id}`;
    present.add(id);
    if (seen.get(id) !== note) {
      idx.upsert({ id, type: 'note', title: note.title, body: note.body });
      seen.set(id, note);
    }
    const exKey = `ex:${note.id}`;
    present.add(exKey);
    const ex = note.extraction;
    if (seen.get(exKey) !== (ex ?? EMPTY)) {
      for (const old of decisionIds.get(note.id) ?? []) idx.remove(old);
      const ids: string[] = [];
      for (const d of ex?.decisions ?? []) {
        const did = decisionDocId(note.id, d.start);
        idx.upsert({ id: did, type: 'decision', title: '', body: d.text });
        ids.push(did);
      }
      decisionIds.set(note.id, ids);
      seen.set(exKey, ex ?? EMPTY);
    }
  }

  for (const task of state.tasks) {
    const id = `task:${task.id}`;
    present.add(id);
    if (seen.get(id) !== task) {
      idx.upsert({ id, type: 'task', title: task.title, body: '' });
      seen.set(id, task);
    }
  }

  for (const key of [...seen.keys()]) {
    if (present.has(key)) continue;
    seen.delete(key);
    if (key.startsWith('ex:')) {
      const noteId = key.slice(3);
      for (const old of decisionIds.get(noteId) ?? []) idx.remove(old);
      decisionIds.delete(noteId);
    } else {
      idx.remove(key);
    }
  }
  synced = state;
}

/** Starts the first build (once). Runs in setTimeout(0) so a skeleton can paint if it is slow. */
export function ensureIndex(): void {
  if (index || status.building) return;
  setStatus({ ...status, building: true });
  setTimeout(() => {
    const t0 = performance.now();
    const idx = createIndex();
    sync(idx, getState());
    index = idx;
    setStatus({ ready: true, building: false, buildMs: performance.now() - t0 });
  }, 0);
}

export function searchIndex(q: string): LiveResults {
  if (!index || !q.trim()) return EMPTY;
  sync(index, getState()); // incremental: a no-op unless the store changed since the last sync
  return index.search(q, 5);
}

export function useSearch(): {
  ready: boolean;
  building: boolean;
  ensure(): void;
  query(q: string): LiveResults;
} {
  // Re-render on store changes so callers re-query against the updated index.
  useWorkspace();
  const s = useSyncExternalStore(subscribe, () => status, () => status);
  return { ready: s.ready, building: s.building, ensure: ensureIndex, query: searchIndex };
}
