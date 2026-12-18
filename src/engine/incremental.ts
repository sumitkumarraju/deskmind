// Live capture engine (S-01, S-02): incremental extraction over a growing transcript.
//
// Flow while recording: each new on-device Whisper slice goes through appendSlice(), which
// returns the uncommitted tail of the transcript (the "window"). The UI calls
// client.extract(window) in the worker and feeds the result to mergeLive(state, result, windowStart).
// Only the tail after the last complete sentence is re-extracted, so a sentence split across
// two slices is always segmented whole, and the cost per slice stays bounded.
// On stop, finalizeLive() reconciles against one full extraction of the whole text.
//
// Pure functions only (never mutate input). Imports only normalize/hash/types, so the main
// thread can use this module without pulling the classifier chunk.
import { hash32 } from './hash.ts';
import { fold, stem, TITLE_STOP, words } from './normalize.ts';
import type { Action, Decision, MeetingResult, Priority } from './types.ts';

export type LiveItem = {
  id: string;
  key: string;
  kind: 'action' | 'decision';
  title: string;
  owner: string | null;
  due: string | null;
  duePhrase: string | null;
  priority: Priority;
  confidence: number;
  start: number;
  end: number;
  seq: number;
};
export type LiveState = { text: string; committed: number; items: LiveItem[]; seq: number };
export type LiveWindow = { state: LiveState; window: string; windowStart: number };
type Result = Pick<MeetingResult, 'actions' | 'decisions'>;

/** Max uncommitted chars re-extracted per slice (T-03-01: bounds work on long recordings). */
const MAX_TAIL = 1500;

function norm(s: string): string {
  return words(s).filter((w) => !TITLE_STOP.has(w)).map(stem).join(' ');
}

export function createLive(): LiveState {
  return { text: '', committed: 0, items: [], seq: 0 };
}

export function liveKey(owner: string | null, title: string): string {
  return fold(owner ?? '') + '|' + norm(title);
}

function decisionKey(text: string): string {
  return 'd|' + norm(text);
}

function idFor(key: string): string {
  return 'l' + hash32(key).toString(36);
}

export function appendSlice(s: LiveState, slice: string): LiveWindow {
  if (!slice || !slice.trim()) return { state: s, window: s.text.slice(s.committed), windowStart: s.committed };
  const needsSpace = s.text.length > 0 && !/\s$/.test(s.text) && !/^\s/.test(slice);
  const text = s.text + (needsSpace ? ' ' : '') + slice;
  const state: LiveState = { ...s, text };
  return { state, window: text.slice(s.committed), windowStart: s.committed };
}

/** End index (after trailing whitespace) of the last sentence boundary before the final sentence. */
function nextCommitted(text: string, from: number): number {
  const re = /[.!?]+(?:\s+)/g;
  re.lastIndex = from;
  let best = from;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const end = m.index + m[0].length;
    if (end < text.length && /\S/.test(text.slice(end))) best = end;
  }
  if (text.length - best > MAX_TAIL) {
    // Cap: commit through a final terminator, else hard-cut at whitespace so the window stays bounded.
    const tail = text.slice(best);
    const fin = /[.!?]+\s*$/.exec(tail);
    if (fin) best = text.length;
    else {
      const cut = text.length - MAX_TAIL;
      const ws = text.indexOf(' ', cut);
      best = ws === -1 ? cut : ws + 1;
    }
  }
  return best;
}

function fromAction(a: Action, shift: number): Omit<LiveItem, 'id' | 'seq'> {
  return {
    key: liveKey(a.owner, a.title),
    kind: 'action',
    title: a.title,
    owner: a.owner,
    due: a.due,
    duePhrase: a.duePhrase,
    priority: a.priority,
    confidence: a.confidence,
    start: a.start + shift,
    end: a.end + shift,
  };
}

function fromDecision(d: Decision, shift: number): Omit<LiveItem, 'id' | 'seq'> {
  return {
    key: decisionKey(d.text),
    kind: 'decision',
    title: d.text,
    owner: null,
    due: null,
    duePhrase: null,
    priority: 'medium',
    confidence: d.confidence,
    start: d.start + shift,
    end: d.end + shift,
  };
}

function candidates(result: Result, shift: number): Omit<LiveItem, 'id' | 'seq'>[] {
  return [...result.actions.map((a) => fromAction(a, shift)), ...result.decisions.map((d) => fromDecision(d, shift))];
}

export function mergeLive(s: LiveState, result: Result, windowStart: number): LiveState {
  const items = s.items.slice();
  const index = new Map(items.map((it, i) => [it.key, i]));
  let seq = s.seq;
  for (const c of candidates(result, windowStart)) {
    const at = index.get(c.key);
    if (at === undefined) {
      seq += 1;
      index.set(c.key, items.length);
      items.push({ ...c, id: idFor(c.key), seq });
    } else if (c.confidence > items[at].confidence) {
      items[at] = { ...c, id: items[at].id, seq: items[at].seq };
    }
  }
  return { text: s.text, committed: nextCommitted(s.text, s.committed), items, seq };
}

/**
 * Reconcile with a full extraction of the whole text. Output follows full-pass order
 * (actions, then decisions); matched items keep their live id and seq, live-only items are
 * dropped, full-pass items never seen live get new ids and seq.
 */
export function finalizeLive(s: LiveState, full: Result): LiveState {
  const byKey = new Map(s.items.map((it) => [it.key, it]));
  const seen = new Set<string>();
  const items: LiveItem[] = [];
  let seq = s.seq;
  for (const c of candidates(full, 0)) {
    if (seen.has(c.key)) continue;
    seen.add(c.key);
    const prev = byKey.get(c.key);
    if (prev) items.push({ ...c, id: prev.id, seq: prev.seq });
    else {
      seq += 1;
      items.push({ ...c, id: idFor(c.key), seq });
    }
  }
  return { text: s.text, committed: s.text.length, items, seq };
}
