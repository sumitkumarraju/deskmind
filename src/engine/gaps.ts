// Live gap coach (F-1): find what a captured item is missing (owner, due date, concrete wording,
// confidence, a clear choice) and let later speech fill earlier gaps via back-references
// ("Marco will do that by Friday"). Pure and classifier-free so the main thread can import it.
// All regexes are linear (no nested quantifiers) and run on single sentences or titles (T-03.1-03).
import { findAllDues } from './dates.ts';
import { fold, words } from './normalize.ts';

export type GapKind = 'owner' | 'due' | 'vague' | 'confidence' | 'choice';
export type GapInput = {
  id: string;
  kind: 'action' | 'decision';
  title: string;
  text?: string;
  owner: string | null;
  due: string | null;
  confidence: number;
};
export type Gap = { id: string; itemId: string; kind: GapKind; prompt: string };
export type ResolveOptions = { roster?: readonly string[]; meetingDate: string };

const LOW_CONFIDENCE = 0.6;
const MAX_QUOTE = 48;

const VAGUE_RE = /\b(?:someone|somebody|at some point|look into|maybe|sometime|figure out)\b/;
const CHOICE_RE = /\b(?:go with|going with|chose|choose|picked|decided|agreed|keep|use|switch to|drop)\b/;
const HEDGE_RE = /\b(?:maybe|probably|not sure|tbd|revisit)\b/;
const BACKREF_RE = /\b(?:that|it|this)\b/;
const NAME_RE = /\b([A-Z][a-z]+)\s+(?:will|'ll|can|is going to|is gonna)\b/;

function quote(title: string): string {
  const t = title.trim();
  return t.length > MAX_QUOTE ? t.slice(0, MAX_QUOTE - 1).trimEnd() + '\u2026' : t;
}

function prompt(kind: GapKind, title: string): string {
  const t = quote(title);
  switch (kind) {
    case 'owner':
      return `Who owns '${t}'?`;
    case 'due':
      return `When is '${t}' due?`;
    case 'vague':
      return `'${t}' is vague. What is the concrete next step?`;
    case 'confidence':
      return `Is '${t}' a real task?`;
    case 'choice':
      return `What did you decide about '${t}'?`;
  }
}

function itemGaps(item: GapInput): GapKind[] {
  const out: GapKind[] = [];
  const text = fold(item.text ? `${item.title} ${item.text}` : item.title);
  if (item.kind === 'action') {
    if (!item.owner) out.push('owner');
    if (!item.due) out.push('due');
  }
  if (VAGUE_RE.test(text)) out.push('vague');
  if (item.confidence < LOW_CONFIDENCE) out.push('confidence');
  if (item.kind === 'decision' && (!CHOICE_RE.test(text) || HEDGE_RE.test(text))) out.push('choice');
  return out;
}

/** One gap per missing piece, in item order, each item ordered owner, due, vague, confidence, choice. */
export function findGaps(items: readonly GapInput[]): Gap[] {
  const gaps: Gap[] = [];
  for (const item of items) {
    for (const kind of itemGaps(item)) gaps.push({ id: `${item.id}:${kind}`, itemId: item.id, kind, prompt: prompt(kind, item.title) });
  }
  return gaps;
}

function ownerIn(sentence: string, roster: readonly string[] | undefined): string | null {
  if (roster && roster.length > 0) {
    const ws = new Set(words(sentence));
    for (const name of roster) {
      const parts = words(name);
      if (parts.length > 0 && parts.every((p) => ws.has(p))) return name;
    }
  }
  const m = NAME_RE.exec(sentence);
  return m ? m[1] : null;
}

/**
 * When a sentence refers back ("that", "it", "this"), fill the owner and/or due of the most
 * recent action that is missing them. Returns a new array, or the input when nothing changes.
 */
export function resolveBackReferences<T extends GapInput>(items: readonly T[], sentence: string, opts: ResolveOptions): readonly T[] {
  if (!BACKREF_RE.test(fold(sentence))) return items;
  const owner = ownerIn(sentence, opts.roster);
  const due = findAllDues(sentence, opts.meetingDate)[0]?.iso ?? null;
  if (!owner && !due) return items;
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    if (it.kind !== 'action') continue;
    const fillOwner = owner !== null && it.owner === null;
    const fillDue = due !== null && it.due === null;
    if (!fillOwner && !fillDue) continue;
    const next = items.slice();
    next[i] = { ...it, owner: fillOwner ? owner : it.owner, due: fillDue ? due : it.due };
    return next;
  }
  return items;
}

/** "- prompt" lines for the copy button. */
export function gapsAsText(gaps: readonly Gap[]): string {
  return gaps.map((g) => `- ${g.prompt}`).join('\n');
}
