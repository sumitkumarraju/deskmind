// Sentence and clause segmentation with exact spans. Sentences are found by a left-to-right character
// scan (no whole-document regex, T-01-02); clauses split multi-action sentences into disjoint spans (D-26).

import { ABBREVIATIONS, ACTION_VERBS } from './lexicon.ts';

/** `end` is exclusive; offsets are relative to the string passed in. */
export type Span = { text: string; start: number; end: number };

const TERMINALS = '.!?…';
const CLOSERS = `"'”’)]»`;
const OPENERS = `"'“‘([-•*@`;
/** A list marker, with the empty box of an open Markdown task ("- [ ] call the bank"). */
const BULLET_RE = /^[ \t]*(?:[-*•‣–]|\d{1,3}[.)])[ \t]+(?:\[ ?\][ \t]+)?/;

function isSpace(c: string | undefined): boolean {
  return c === ' ' || c === '\t' || c === '\r' || c === '\u00A0' || c === '\f' || c === '\v';
}

function isUpper(c: string): boolean {
  return c !== c.toLowerCase() && c === c.toUpperCase();
}

function isDigit(c: string | undefined): boolean {
  return c !== undefined && c >= '0' && c <= '9';
}

function pushTrimmed(out: Span[], text: string, s: number, e: number): void {
  while (s < e && isSpace(text[s])) s++;
  while (e > s && isSpace(text[e - 1])) e--;
  if (e > s) out.push({ text: text.slice(s, e), start: s, end: e });
}

/** True when the single dot at `i` ends an abbreviation, initial or dotted acronym (Dr. / J. / U.S. / No. 5). */
function isProtectedDot(text: string, i: number, lineStart: number, nextChar: string): boolean {
  let s = i;
  const lim = Math.max(lineStart, i - 40);
  while (s > lim && !isSpace(text[s - 1])) s--;
  let token = text.slice(s, i).toLowerCase();
  while (token.length > 0 && `"'“‘([`.includes(token[0])) token = token.slice(1);
  if (token.length === 0) return false;
  if (token === 'no') return isDigit(nextChar);
  if (ABBREVIATIONS.has(token)) return true;
  if (/^\p{L}$/u.test(token)) return true;
  if (/^(?:\p{L}\.){1,4}\p{L}$/u.test(token)) return true; // u.s, e.g, a.m.
  return false;
}

export function splitSentences(text: string): Span[] {
  const out: Span[] = [];
  let lineStart = 0;
  while (lineStart <= text.length) {
    let lineEnd = text.indexOf('\n', lineStart);
    if (lineEnd === -1) lineEnd = text.length;
    splitLine(text, lineStart, lineEnd, out);
    lineStart = lineEnd + 1;
  }
  return out;
}

function splitLine(text: string, lineStart: number, lineEnd: number, out: Span[]): void {
  const bullet = BULLET_RE.exec(text.slice(lineStart, Math.min(lineEnd, lineStart + 16)));
  let sentStart = lineStart + (bullet ? bullet[0].length : 0);
  let i = sentStart;
  while (i < lineEnd) {
    const c = text[i];
    if (!TERMINALS.includes(c)) {
      i++;
      continue;
    }
    let j = i;
    while (j < lineEnd && TERMINALS.includes(text[j])) j++;
    let k = j;
    while (k < lineEnd && CLOSERS.includes(text[k])) k++;
    let boundary = false;
    let next = '';
    if (k >= lineEnd) boundary = true;
    else if (isSpace(text[k])) {
      let m = k;
      while (m < lineEnd && isSpace(text[m])) m++;
      if (m >= lineEnd) boundary = true;
      else {
        next = text[m];
        boundary = isUpper(next) || isDigit(next) || OPENERS.includes(next);
      }
    }
    if (boundary && j - i === 1 && c === '.' && isProtectedDot(text, i, lineStart, next)) boundary = false;
    if (boundary) {
      pushTrimmed(out, text, sentStart, k);
      sentStart = k;
      i = k;
    } else {
      i = j;
    }
  }
  pushTrimmed(out, text, sentStart, lineEnd);
}

// ---------- clauses ----------

// Longest first so ", and then " wins over " and then " / " and ".
const CONJUNCTIONS = [', and then ', ', and also ', ' and then ', ' and also ', ', and ', ', then ', ' and ', '; ', ' then ', ' plus '];
const SKIP_WORDS = ['also', 'then'];
const SKIP_SUBJECTS = ["i'll", 'i will', "she'll", "he'll", "we'll", "they'll", "you'll"];
const SUBJECT_PRONOUNS = new Set(['i', 'you', 'he', 'she', 'we', 'they']);
const CLAUSE_MODALS = ['will', 'can', 'should', 'must', 'could', 'would', 'shall', 'may', 'might', 'needs to', 'need to', 'has to', 'have to', 'is going to', 'are going to', 'am going to'];

const VERBS_BY_FIRST: Map<string, string[]> = (() => {
  const map = new Map<string, string[]>();
  for (const v of ACTION_VERBS) {
    const first = v.split(' ')[0];
    const list = map.get(first) ?? [];
    list.push(v);
    map.set(first, list);
  }
  for (const list of map.values()) list.sort((a, b) => b.length - a.length);
  return map;
})();

function tokens(s: string): string[] {
  return s.toLowerCase().split(/\s+/).filter((t) => t.length > 0).map((t) => t.replace(/[^\p{L}\p{N}'’]/gu, '').replace(/’/g, "'"));
}

function startsWithPhrase(lower: string, phrase: string): boolean {
  if (!lower.startsWith(phrase)) return false;
  const after = lower[phrase.length];
  return after === undefined || !/[\p{L}\p{N}'’]/u.test(after);
}

function startsWithActionVerb(s: string): boolean {
  const lower = s.toLowerCase();
  const first = tokens(lower.slice(0, 40))[0];
  if (!first) return false;
  const list = VERBS_BY_FIRST.get(first);
  if (!list) return false;
  return list.some((v) => startsWithPhrase(lower, v));
}

function hasModal(s: string): boolean {
  const toks = tokens(s);
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t.endsWith("'ll")) return true;
    if (['will', 'can', 'should', 'must', 'could', 'would', 'shall', 'might', "won't", "can't"].includes(t)) return true;
    if ((t === 'needs' || t === 'need' || t === 'has' || t === 'have') && toks[i + 1] === 'to') return true;
    if (t === 'going' && toks[i + 1] === 'to') return true;
  }
  return false;
}


function skipWords(s: string, words: readonly string[]): string {
  let cur = s.trimStart();
  for (let guard = 0; guard < 3; guard++) {
    const lower = cur.toLowerCase();
    const w = words.find((x) => startsWithPhrase(lower, x));
    if (!w) break;
    cur = cur.slice(w.length).trimStart();
  }
  return cur;
}

/** Case (a): a name or subject pronoun followed within 2 tokens by a modal. */
function startsWithAgentModal(s: string): boolean {
  const raw = s.trimStart().split(/\s+/).slice(0, 5);
  if (raw.length < 2 && !(raw[0] ?? '').toLowerCase().endsWith("'ll")) return false;
  const first = raw[0].replace(/[^\p{L}'’]/gu, '');
  const firstLower = first.toLowerCase().replace(/’/g, "'");
  const isName = first.length > 0 && isUpper(first[0]) && first !== 'I';
  const subj = firstLower.split("'")[0];
  if (!isName && !SUBJECT_PRONOUNS.has(subj)) return false;
  if (firstLower.endsWith("'ll")) return true;
  const rest = raw.slice(1).join(' ').toLowerCase();
  for (let skip = 0; skip <= 1; skip++) {
    const tail = rest.split(' ').slice(skip).join(' ');
    if (CLAUSE_MODALS.some((m) => startsWithPhrase(tail, m))) return true;
    if (tail.split(' ')[0]?.endsWith("'ll")) return true;
  }
  return false;
}

function rightStartsClause(right: string): boolean {
  const a = skipWords(right, SKIP_WORDS);
  if (startsWithAgentModal(a)) return true;
  const b = skipWords(a, SKIP_SUBJECTS);
  return startsWithActionVerb(b);
}

export function splitClauses(sentence: string): Span[] {
  const lower = sentence.toLowerCase();
  type Cand = { at: number; len: number };
  const cands: Cand[] = [];
  for (const conj of CONJUNCTIONS) {
    let from = 0;
    for (;;) {
      const at = lower.indexOf(conj, from);
      if (at === -1) break;
      cands.push({ at, len: conj.length });
      from = at + 1;
    }
  }
  cands.sort((x, y) => x.at - y.at || y.len - x.len);
  const out: Span[] = [];
  let segStart = 0;
  let lastEnd = -1;
  for (const c of cands) {
    if (c.at < lastEnd || c.at < segStart) continue;
    // Bounded windows keep each candidate O(1) on very long sentences.
    const rightStart = c.at + c.len;
    const right = sentence.slice(rightStart, rightStart + 120);
    if (sentence.slice(segStart, c.at).trim().length === 0 || right.trim().length === 0) continue;
    const leftHead = sentence.slice(segStart, Math.min(c.at, segStart + 60));
    const leftTail = sentence.slice(Math.max(segStart, c.at - 300), c.at);
    if (!(hasModal(leftTail) || startsWithActionVerb(leftHead.trim())) || !rightStartsClause(right)) continue;
    pushTrimmed(out, sentence, segStart, c.at);
    // Skip a leading also/then on the right so the connective stays out of the clause text.
    const rest = skipWords(right, SKIP_WORDS);
    segStart = rightStart + (right.length - rest.length);
    lastEnd = rightStart;
  }
  pushTrimmed(out, sentence, segStart, sentence.length);
  return out;
}
