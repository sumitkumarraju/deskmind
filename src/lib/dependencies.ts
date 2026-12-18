// Blocker chains (F-2): read "once X is done", "blocked by X", "before we can X" style language,
// link it to the task whose normalized title best matches X, keep the graph acyclic and find the
// longest open chain. Pure: no storage, no network. Graph walks use visited / in-progress guards
// so corrupt cyclic data from storage cannot loop forever (T-03.1-02).
import { fold } from '../engine/normalize.ts';
import { normalizeTitle } from './review.ts';

export type DepItem = { key: string; title: string; text: string };
export type DepTarget = { id: string; title: string };
export type DepLink = { blocked: string; blocker: string; cue: string };
export type DepTask = { id: string; status: 'todo' | 'doing' | 'done'; blockedBy: readonly string[] };

// Leftmost cue wins. "before we can" flips the direction: the item blocks X.
const CUE_RE = /\b(as soon as|once|after|blocked by|depends on|depending on|waiting on|waiting for|before we can)\s+/i;
const BOUND_RE = /[,.;:!?]|\s(?:then|we|i)\b/i;
const NAME_BOUND_RE = /\s[A-Z][a-z]+(?:\s+(?:will|can|should|is going to|is gonna)\b|'ll\b)/;
const TAIL_RE = /\s+(?:is|are|gets|get)?\s*(?:done|shipped|ships|fixed|lands|landed|ready|finished|merged|complete|completed|signed off|approved)$/i;

export function blockerPhrase(text: string): { cue: string; phrase: string; reverse: boolean } | null {
  const m = CUE_RE.exec(text);
  if (!m) return null;
  const cue = fold(m[1]).replace(/\s+/g, ' ');
  let rest = text.slice(m.index + m[0].length);
  let cut = rest.length;
  const b = BOUND_RE.exec(rest);
  if (b) cut = Math.min(cut, b.index);
  const n = NAME_BOUND_RE.exec(rest);
  if (n) cut = Math.min(cut, n.index);
  rest = rest.slice(0, cut).trim();
  // Strip a trailing completion verb once ("the crash is fixed" -> "the crash").
  const tail = TAIL_RE.exec(rest);
  if (tail && tail.index > 0) rest = rest.slice(0, tail.index).trim();
  if (!rest) return null;
  return { cue, phrase: rest, reverse: cue === 'before we can' };
}

function tokens(s: string): Set<string> {
  return new Set(normalizeTitle(s).split(' ').filter(Boolean));
}

/** Best target by overlap / smaller set; needs >= 2 shared tokens (or 1 long one for a 1-token phrase), score >= 0.6 and a strict winner. */
export function matchTarget(phrase: string, targets: readonly DepTarget[], selfKey: string): string | null {
  const P = tokens(phrase);
  if (P.size === 0) return null;
  const single = P.size === 1 ? [...P][0] : null;
  let best: { id: string; score: number } | null = null;
  let runnerUp = -1;
  for (const t of targets) {
    if (t.id === selfKey) continue;
    const T = tokens(t.title);
    if (T.size === 0) continue;
    let inter = 0;
    for (const w of P) if (T.has(w)) inter++;
    const enough = inter >= 2 || (inter === 1 && single !== null && single.length >= 5);
    if (!enough) continue;
    const score = inter / Math.min(P.size, T.size);
    if (score < 0.6) continue;
    if (!best || score > best.score) {
      if (best) runnerUp = Math.max(runnerUp, best.score);
      best = { id: t.id, score };
    } else {
      runnerUp = Math.max(runnerUp, score);
    }
  }
  if (!best || best.score <= runnerUp) return null;
  return best.id;
}

/** Links from cue language in each item; targets are the given tasks plus the other items (keys share the id namespace). */
export function detectDependencies(items: readonly DepItem[], targets: readonly DepTarget[]): DepLink[] {
  const all: DepTarget[] = [...targets];
  const seenTarget = new Set(targets.map((t) => t.id));
  for (const it of items) {
    if (seenTarget.has(it.key)) continue;
    seenTarget.add(it.key);
    all.push({ id: it.key, title: it.title });
  }
  const links: DepLink[] = [];
  const seen = new Set<string>();
  for (const it of items) {
    const bp = blockerPhrase(it.text);
    if (!bp) continue;
    const match = matchTarget(bp.phrase, all, it.key);
    if (!match) continue;
    const blocked = bp.reverse ? match : it.key;
    const blocker = bp.reverse ? it.key : match;
    if (blocked === blocker) continue;
    const k = blocked + '\u0000' + blocker;
    if (seen.has(k)) continue;
    seen.add(k);
    links.push({ blocked, blocker, cue: bp.cue });
  }
  return links;
}

// Forward cues only: "before we can X" names what the task unblocks, which is worth keeping.
const LEAD_CLAUSE_RE = /^\s*(?:as soon as|once|after|blocked by|depends on|depending on|waiting on|waiting for)\s+[^,]*,\s*/i;
const TRAIL_CLAUSE_RE = /,?\s+(?:as soon as|once|after|blocked by|depends on|depending on|waiting on|waiting for)\s+[^,]*$/i;

/**
 * Drop the blocker clause from a task title once the link carries it as a chip:
 * "Record the product demo once the CSV import crash is fixed" -> "Record the product demo".
 * Returns the title unchanged when no clause is found or stripping would leave nothing.
 */
export function stripBlockerClause(title: string): string {
  const t = title.trim();
  const lead = t.replace(LEAD_CLAUSE_RE, '');
  if (lead !== t && lead.trim()) return lead.charAt(0).toUpperCase() + lead.slice(1);
  const trail = t.replace(TRAIL_CLAUSE_RE, '').replace(/[,;:\s]+$/, '');
  return trail.trim() ? trail : t;
}

/** True when making taskId wait on blockerId would close a loop (blockerId already waits on taskId). */
export function wouldCycle(tasks: readonly DepTask[], taskId: string, blockerId: string): boolean {
  if (taskId === blockerId) return true;
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const visited = new Set<string>();
  const stack = [blockerId];
  while (stack.length > 0) {
    const cur = stack.pop() as string;
    if (cur === taskId) return true;
    if (visited.has(cur)) continue;
    visited.add(cur);
    const t = byId.get(cur);
    if (t) for (const b of t.blockedBy) if (!visited.has(b)) stack.push(b);
  }
  return false;
}

/** Longest chain of open tasks along blockedBy, root blocker first; [] when no open edge exists. */
export function criticalPath(tasks: readonly DepTask[]): string[] {
  const open = new Map<string, DepTask>();
  for (const t of tasks) if (t.status !== 'done' && !open.has(t.id)) open.set(t.id, t);
  const memo = new Map<string, { len: number; next: string | null }>();
  const inProgress = new Set<string>();

  const longest = (id: string): number => {
    const hit = memo.get(id);
    if (hit) return hit.len;
    inProgress.add(id);
    let len = 1;
    let next: string | null = null;
    const t = open.get(id);
    if (t) {
      for (const b of t.blockedBy) {
        if (!open.has(b) || inProgress.has(b) || b === id) continue;
        const l = 1 + longest(b);
        if (l > len) {
          len = l;
          next = b;
        }
      }
    }
    inProgress.delete(id);
    memo.set(id, { len, next });
    return len;
  };

  let bestId: string | null = null;
  let bestLen = 1;
  for (const id of open.keys()) {
    const l = longest(id);
    if (l > bestLen) {
      bestLen = l;
      bestId = id;
    }
  }
  if (!bestId) return [];
  const path: string[] = [];
  const seen = new Set<string>();
  let cur: string | null = bestId;
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    path.push(cur);
    cur = memo.get(cur)?.next ?? null;
  }
  return path.reverse();
}
