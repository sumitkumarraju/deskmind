// One featurizer shared by training (scripts/train.ts) and inference (model.ts).
// Any change to the emitted strings must bump FEATURE_VERSION and the snapshot test.
import type { Locale } from './types.ts';
import { findNames } from './people.ts';
import { findAllDues } from './dates.ts';
import { hash32 } from './hash.ts';
import {
  ACTION_VERBS,
  COMMIT_CUES,
  DECISION_CUES,
  FILLERS,
  IRREGULAR_PAST,
  MODALS,
  PAST_MARKERS,
  REQUEST_CUES,
  URGENCY_CUES,
  WH_WORDS,
} from './lexicon.ts';

export const FEATURE_VERSION = 1;

export type FeatureContext = {
  speaker: string | null;
  prev: string | null;
  roster: readonly string[];
  meetingDate: string;
  locale?: Locale;
};

export type Span = { start: number; end: number };

export type FeatureInput = {
  text: string;
  speaker: string | null;
  prev: string | null;
  nameSpans: Span[];
  dateSpans: Span[];
};

export function prepareInput(text: string, ctx: FeatureContext): FeatureInput {
  const t = String(text ?? '');
  const nameSpans = findNames(t, ctx.roster).map((m) => ({ start: m.start, end: m.end }));
  const dateSpans = findAllDues(t, ctx.meetingDate, ctx.locale ?? 'en-US').map((d) => ({ start: d.phraseStart, end: d.phraseEnd }));
  return { text: t, speaker: ctx.speaker ?? null, prev: ctx.prev ?? null, nameSpans, dateSpans };
}

// ---------------------------------------------------------------------------
// Tokenizing

const ASR_FORMS: ReadonlyMap<string, string> = new Map([
  ['ill', "i'll"],
  ['youll', "you'll"],
  ['lets', "let's"],
  ['dont', "don't"],
  ['cant', "can't"],
  ['wont', "won't"],
  ['im', "i'm"],
  ['ive', "i've"],
  ['didnt', "didn't"],
  ['whats', "what's"],
]);

const TOKEN_RE = /[a-z0-9<>']+/g;

function tokenize(s: string): string[] {
  const out: string[] = [];
  const lower = s.toLowerCase().replace(/[’‘`]/g, "'");
  for (const m of lower.matchAll(TOKEN_RE)) {
    let t = m[0].replace(/^'+|'+$/g, '');
    if (!t) continue;
    if (t.length > 40) t = t.slice(0, 40);
    out.push(ASR_FORMS.get(t) ?? t);
  }
  return out;
}

function mask(text: string, nameSpans: Span[], dateSpans: Span[]): string {
  const spans = [
    ...nameSpans.map((s) => ({ ...s, tag: ' <name> ' })),
    ...dateSpans.map((s) => ({ ...s, tag: ' <date> ' })),
  ].sort((a, b) => a.start - b.start || b.end - a.end);
  let out = '';
  let pos = 0;
  for (const s of spans) {
    if (s.start < pos || s.end <= s.start || s.end > text.length) continue;
    out += text.slice(pos, s.start) + s.tag;
    pos = s.end;
  }
  return out + text.slice(pos);
}

function splitPhrases(list: readonly string[]): string[][] {
  return list.map((p) => tokenize(p)).filter((p) => p.length > 0);
}

const FILLER_PHRASES = splitPhrases(FILLERS).sort((a, b) => b.length - a.length);
const VERB_PHRASES = splitPhrases(ACTION_VERBS).sort((a, b) => b.length - a.length);
const COMMIT = splitPhrases(COMMIT_CUES);
const REQUEST = splitPhrases(REQUEST_CUES);
const DECIDE = splitPhrases(DECISION_CUES);
const URGENT = splitPhrases(URGENCY_CUES);
const MODAL_SET = new Set(MODALS);
const PAST_SET = new Set([...PAST_MARKERS, ...IRREGULAR_PAST]);
const VERB_SET = new Set(ACTION_VERBS);
const WH_SET = new Set([...WH_WORDS, "what's", "who's", "how's", "where's", "when's", "why's"]);
const I_SET = new Set(['i', "i'll", "i'm", 'me', 'my', "i've", "i'd", 'mine', 'myself']);
const WE_SET = new Set(['we', "we'll", "we're", "we've", "we'd", 'us', 'our', 'ours']);
const YOU_SET = new Set(['you', "you'll", "you're", 'your', "you've", "you'd", 'yours']);
const AGENTS = new Set([...I_SET, ...WE_SET, ...YOU_SET, 'he', 'she', 'they', 'it', '<name>', 'someone', 'everyone']);

function phraseAt(toks: string[], i: number, p: string[]): boolean {
  if (i + p.length > toks.length) return false;
  for (let k = 0; k < p.length; k++) if (toks[i + k] !== p[k]) return false;
  return true;
}

function hasAny(toks: string[], phrases: string[][]): boolean {
  for (let i = 0; i < toks.length; i++) for (const p of phrases) if (phraseAt(toks, i, p)) return true;
  return false;
}

function skipFillers(toks: string[], from = 0): number {
  let i = from;
  let moved = true;
  while (moved && i < toks.length) {
    moved = false;
    for (const p of FILLER_PHRASES) {
      if (phraseAt(toks, i, p)) {
        i += p.length;
        moved = true;
        break;
      }
    }
  }
  return i;
}

function startsWithVerb(toks: string[], i: number): boolean {
  for (const p of VERB_PHRASES) if (phraseAt(toks, i, p)) return true;
  return false;
}

function lenBucket(n: number): string {
  if (n <= 3) return '1-3';
  if (n <= 6) return '4-6';
  if (n <= 10) return '7-10';
  if (n <= 15) return '11-15';
  if (n <= 25) return '16-25';
  return '26+';
}

function isPast(toks: string[]): boolean {
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (PAST_SET.has(t)) return true;
    if (i > 0 && t.length > 3 && t.endsWith('ed') && !VERB_SET.has(t) && AGENTS.has(toks[i - 1])) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Feature strings

export function featureStrings(inp: FeatureInput): string[] {
  const text = String(inp.text ?? '');
  const toks = tokenize(mask(text, inp.nameSpans ?? [], inp.dateSpans ?? []));
  const raw = tokenize(text);
  const out: string[] = ['bias'];

  for (const t of toks) out.push('u:' + t);
  const seq = ['<s>', ...toks, '</s>'];
  for (let i = 0; i + 1 < seq.length; i++) out.push('b:' + seq[i] + '_' + seq[i + 1]);

  const fi = skipFillers(toks);
  const first = toks[fi] ?? '</s>';
  out.push('f:first=' + first);

  // Imperative: first non-filler token is an action verb (a leading vocative name or "please" is skipped).
  let vi = fi;
  if (toks[vi] === '<name>') vi = skipFillers(toks, vi + 1);
  if (toks[vi] === 'please') vi++;

  const trimmed = text.trim();
  const last = trimmed.slice(-1);

  if (toks.some((t) => MODAL_SET.has(t) || t.endsWith("'ll"))) out.push('c:modal');
  if (hasAny(toks, COMMIT)) out.push('c:commit');
  if (hasAny(toks, REQUEST)) out.push('c:request');
  if (toks.some((t) => I_SET.has(t)) || hasAny(toks, [['let', 'me']])) out.push('c:i');
  if (toks.some((t) => WE_SET.has(t))) out.push('c:we');
  if (toks.includes("let's")) out.push('c:lets');
  if (toks.some((t) => YOU_SET.has(t))) out.push('c:you');
  if (startsWithVerb(toks, vi)) out.push('c:imper');
  if (last === '?') out.push('c:qmark');
  if (WH_SET.has(first)) out.push('c:wh');
  if (hasAny(toks, DECIDE)) out.push('c:decide');
  if (hasAny(raw, URGENT)) out.push('c:urgent');
  if (isPast(raw)) out.push('c:past');
  if ((inp.nameSpans ?? []).length > 0) out.push('c:roster');
  if ((inp.dateSpans ?? []).length > 0) out.push('c:date');
  if (inp.speaker) out.push('c:spk');
  if (!/[.?!]$/.test(trimmed)) out.push('c:noterm');
  out.push('len:' + lenBucket(toks.length));

  if (inp.prev) {
    const prev = String(inp.prev);
    const pt = tokenize(prev);
    if (prev.trim().endsWith('?')) out.push('p:qmark');
    if (hasAny(pt, REQUEST)) out.push('p:request');
    const pf = pt[skipFillers(pt)] ?? '</s>';
    if (WH_SET.has(pf)) out.push('p:wh');
    out.push('p:first=' + pf);
  }

  return [...new Set(out)];
}

export function featurize(inp: FeatureInput, dim: number, hashSeed: number): { idx: Uint32Array; val: Float32Array } {
  const strs = featureStrings(inp);
  const acc = new Map<number, number>();
  const bucketMask = dim - 1;
  for (const s of strs) {
    const h = hash32(s, hashSeed);
    const b = h & bucketMask;
    acc.set(b, (acc.get(b) ?? 0) + (h >>> 31 ? -1 : 1));
  }
  const keys = [...acc.keys()].filter((k) => acc.get(k) !== 0).sort((a, b) => a - b);
  const scale = 1 / Math.sqrt(Math.max(1, strs.length));
  const idx = new Uint32Array(keys.length);
  const val = new Float32Array(keys.length);
  for (let i = 0; i < keys.length; i++) {
    idx[i] = keys[i] >>> 0;
    val[i] = (acc.get(keys[i]) as number) * scale;
  }
  return { idx, val };
}
