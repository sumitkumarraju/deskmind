// Decision drift (F-3): spot a newer decision that changes an older one on the same topic.
// Same topic = shared salient (stemmed, non-stop) words. Conflict = a different chosen option
// ("go with Postmark" vs "chose SendGrid"), a reversal cue in the newer text, or a negation flip.
// Pure: no storage, no network; regexes are linear and run on single decisions (T-03.1-03).
import { fold, stem, TITLE_STOP, words } from '../engine/normalize.ts';

export type DriftNote = { noteId: string; title: string; date: string; decisions: readonly { text: string; start: number; end: number }[] };
export type DriftSide = { noteId: string; title: string; date: string; text: string; start: number; end: number };
export type DriftPair = { id: string; then: DriftSide; now: DriftSide; reason: 'option' | 'reversal' | 'negation'; topic: string[] };

const OPTION_CUE_RE = /\b(?:go with|going with|chose|choose|picked|use|using|switch to|switching to|move to|moving to|stick with|sticking with)\s+(?:the\s+)?/gi;
const OPTION_RE = /^[A-Z][\p{L}\p{N}.-]*(?:\s+[A-Z][\p{L}\p{N}.-]*)*/u;
const REVERSAL_RE = /\b(?:instead|switch to|switching to|no longer|drop|dropping|revert|reverting|changed our mind|change our mind)\b/;
const NEGATION_RE = /\b(?:not|no|never|don't|dont|won't|wont|stop|cannot|can't)\b/;

// Cue, negation and generic decision words never count as topic.
const NOT_TOPIC = new Set(
  [
    'go', 'going', 'with', 'chose', 'choose', 'picked', 'pick', 'use', 'using', 'switch', 'switching', 'move', 'moving', 'stick',
    'sticking', 'instead', 'longer', 'drop', 'dropping', 'revert', 'reverting', 'changed', 'change', 'mind', 'not', 'never', 'dont',
    'wont', 'stop', 'cannot', 'decided', 'decide', 'decision', 'agreed', 'agree', 'keep', 'keeping', 'lets', 'well', 'were', 'team',
    'think', 'okay', 'sure', 'want', 'make', 'sound', 'sounds', 'good', 'great',
  ].map(stem),
);

type Info = { option: string | null; topic: Set<string>; reversal: boolean; negated: boolean };

function optionOf(text: string): string | null {
  OPTION_CUE_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = OPTION_CUE_RE.exec(text)) !== null) {
    const rest = text.slice(m.index + m[0].length);
    const o = OPTION_RE.exec(rest);
    if (o) return o[0].replace(/[.-]+$/, '');
  }
  return null;
}

function analyze(text: string): Info {
  const option = optionOf(text);
  const optionTokens = new Set(option ? words(option).map(stem) : []);
  const topic = new Set<string>();
  for (const w of words(text)) {
    if (w.length < 4 || TITLE_STOP.has(w)) continue;
    const s = stem(w);
    if (NOT_TOPIC.has(s) || NOT_TOPIC.has(w) || optionTokens.has(s)) continue;
    topic.add(s);
  }
  const f = fold(text).replace(/\u2019/g, "'");
  return { option: option ? fold(option) : null, topic, reversal: REVERSAL_RE.test(f), negated: NEGATION_RE.test(f) };
}

function conflict(older: Info, newer: Info): { reason: DriftPair['reason']; topic: string[] } | null {
  const shared = [...newer.topic].filter((t) => older.topic.has(t));
  const bothOptions = older.option !== null && newer.option !== null;
  if (!(shared.length >= 2 || (shared.length === 1 && bothOptions))) return null;
  if (bothOptions && older.option !== newer.option) return { reason: 'option', topic: shared };
  if (newer.reversal) return { reason: 'reversal', topic: shared };
  if (older.negated !== newer.negated) return { reason: 'negation', topic: shared };
  return null;
}

type Entry = { side: DriftSide; info: Info };

function entriesOf(notes: readonly DriftNote[]): Entry[][] {
  return notes
    .map((n, i) => ({ n, i }))
    .sort((a, b) => a.n.date.localeCompare(b.n.date) || a.i - b.i)
    .map(({ n }) =>
      n.decisions.map((d) => ({
        side: { noteId: n.noteId, title: n.title, date: n.date, text: d.text, start: d.start, end: d.end },
        info: analyze(d.text),
      })),
    );
}

function pairOf(then: Entry, now: Entry, c: { reason: DriftPair['reason']; topic: string[] }): DriftPair {
  return {
    id: `${then.side.noteId}:${then.side.start}>${now.side.noteId}:${now.side.start}`,
    then: then.side,
    now: now.side,
    reason: c.reason,
    topic: c.topic,
  };
}

/** For each newer decision, the most recent older decision (from another note) it conflicts with. */
function latestConflict(now: Entry, olderNotes: readonly Entry[][]): DriftPair | null {
  for (let i = olderNotes.length - 1; i >= 0; i--) {
    const group = olderNotes[i];
    for (let j = group.length - 1; j >= 0; j--) {
      const then = group[j];
      if (then.side.noteId === now.side.noteId) continue;
      const c = conflict(then.info, now.info);
      if (c) return pairOf(then, now, c);
    }
  }
  return null;
}

export function findDrift(notes: readonly DriftNote[]): DriftPair[] {
  const groups = entriesOf(notes);
  const pairs: DriftPair[] = [];
  for (let g = 1; g < groups.length; g++) {
    const older = groups.slice(0, g);
    for (const now of groups[g]) {
      const p = latestConflict(now, older);
      if (p) pairs.push(p);
    }
  }
  return pairs;
}

/** Check one fresh decision against past notes (same note and later notes ignored). */
export function driftAgainst(text: string, date: string, noteId: string, past: readonly DriftNote[]): DriftPair | null {
  const groups = entriesOf(past.filter((n) => n.noteId !== noteId && n.date <= date));
  const title = past.find((n) => n.noteId === noteId)?.title ?? '';
  const now: Entry = { side: { noteId, title, date, text, start: 0, end: text.length }, info: analyze(text) };
  return latestConflict(now, groups);
}
