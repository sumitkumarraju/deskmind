// Engine orchestration (D-08, D-09, D-10, D-26): ingest -> sentences -> classifier -> clauses ->
// owner / due / title / priority -> dedupe -> span hygiene. Pure and synchronous; the Web Worker
// (worker.ts) and the Node tests call it directly.

import type { Action, Decision, ExtractOptions, MeetingResult, Priority, Question, Sentence, SentenceKind, Turn } from './types.ts';
import { MAX_INPUT_CHARS } from './types.ts';
import { ingest, toRaw } from './ingest.ts';
import { splitClauses, splitSentences } from './segment.ts';
import { findDue, formatIso, parseIsoDate, todayIso } from './dates.ts';
import { findNames, matchSpeaker, resolveOwner, type OwnerResult } from './people.ts';
import { prepareInput } from './features.ts';
import { getClassifier } from './classifier.ts';
import type { Classifier } from './model.ts';
import { ACTION_VERBS, COMMIT_CUES, DECISION_CUES, FILLERS, REQUEST_CUES, URGENCY_CUES } from './lexicon.ts';
import { engineText, stem, TITLE_STOP } from './normalize.ts';

export type ExtractDeps = { classifier?: Classifier };

type Cut = { start: number; end: number };

// ---------------------------------------------------------------------------
// Phrase helpers

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function phraseRe(list: readonly string[]): RegExp {
  const alts = [...list].sort((a, b) => b.length - a.length).map((p) => escapeRe(p).replace(/'/g, "['’]"));
  return new RegExp(`(?<![\\p{L}\\p{N}'’])(?:${alts.join('|')})(?![\\p{L}\\p{N}'’])`, 'iu');
}

const URGENCY_RE = phraseRe(URGENCY_CUES);
const DECISION_RE = phraseRe(DECISION_CUES);
const COMMIT_REQUEST_RE = phraseRe([...COMMIT_CUES, ...REQUEST_CUES]);
const NAME_MODAL_RE = /(?:^|[\s,])\p{Lu}[\p{L}'’-]*(?:['’]ll|\s+(?:will|can|should|must|needs? to|has to|is going to|is gonna|to)\s)/u;
const ACTION_VERB_SET = new Set(ACTION_VERBS.map((v) => v.split(' ')[0]));
const UNKNOWN_SPEAKER_RE = /^(?:speaker\b|unknown\b|\d+$)/i;

function firstWord(s: string): string {
  const m = /^[\s"'“‘(\-*•]*([\p{L}'’]+)/u.exec(s);
  return m ? m[1].toLowerCase().replace(/’/g, "'") : '';
}

function startsWithActionVerb(s: string): boolean {
  return ACTION_VERB_SET.has(firstWord(stripFillers(s)));
}

const FILLER_RE = new RegExp(
  `^(?:${[...FILLERS, 'i mean', 'then', 'and', 'also', 'but', 'oh', 'hmm', 'yes', 'yep', 'sure', 'great', 'cool', 'perfect', 'thanks']
    .sort((a, b) => b.length - a.length)
    .map(escapeRe)
    .join('|')})(?![\\p{L}\\p{N}'’])[\\s,.;:!-]*`,
  'iu',
);

function stripFillers(s: string): string {
  let t = s.replace(/^[\s,;:.!-]+/, '');
  for (let guard = 0; guard < 8; guard++) {
    const m = FILLER_RE.exec(t);
    if (!m || m[0].length === 0) break;
    t = t.slice(m[0].length);
  }
  return t;
}

/** A clause with its own subject (pronoun, team word or name + modal) does not inherit an owner. */
const OWN_AGENT_RE = /^(?:i|i'll|i’ll|ill|i'm|i’m|you|you'll|we|we'll|we’ll|we're|let's|let’s|lets|they|he|she|someone|somebody|everyone)(?![\p{L}])/iu;

function hasOwnAgent(clause: string): boolean {
  const t = stripFillers(clause);
  if (OWN_AGENT_RE.test(t)) return true;
  return /^@?\p{Lu}[\p{L}'’-]*(?:['’]ll|\s+(?:will|can|should|must|needs? to|has to|is going to|is gonna|to)\s)/u.test(t);
}

// ---------------------------------------------------------------------------
// Titles (D-08)

const BULLET_RE = /^\s*(?:[-*•‣–]|\d{1,3}[.)])\s+(?:\[ ?\]\s+)?/;
const LABEL_PREFIX_RE = /^(?:action(?:\s+items?)?|todo|to\s?do|ai|next\s+steps?|follow[\s-]?ups?)\s*[:\-–]\s*/i;
const MENTION_RE = /^@[\p{L}\p{N}_.-]+[:,]?\s+/u;
const NAME_LABEL_RE = /^\p{Lu}[\p{L}'’.-]*(?:\s\p{Lu}[\p{L}'’.-]*){0,2}\s*:\s*/u;
const NAME_COMMA_RE = /^@?\p{Lu}[\p{L}'’-]*\s*,\s*/u;
const NAME_MODAL_PREFIX_RE =
  /^@?\p{Lu}[\p{L}'’-]*(?:\s\p{Lu}[\p{L}'’-]*)?(?:\s+(?:and|&)\s+\p{Lu}[\p{L}'’-]*)?(?:['’]s\s+going\s+to|['’]ll|\s+(?:will|can|could|should|must|needs?\s+to|has\s+to|have\s+to|is\s+going\s+to|is\s+gonna|is\s+to|to))\s+/u;
const PRONOUN_PREFIXES = [
  "i'll", 'ill', 'i will', 'i can', "i'm going to", 'i am going to', "i'm gonna", 'i need to', 'i have to', 'i should',
  'let me', 'we need to', 'we should', "we'll", 'we will', 'we have to', 'we must', "we're going to", "let's", 'lets',
  'can you', 'could you', 'would you', 'will you', 'you need to', 'you should', "you'll", 'please', 'can someone',
  'could someone', 'someone needs to', 'someone should', 'make sure to', 'make sure', 'remember to', 'need to',
];
const PRONOUN_PREFIX_RE = new RegExp(
  `^(?:${PRONOUN_PREFIXES.sort((a, b) => b.length - a.length).map((p) => escapeRe(p).replace(/'/g, "['’]")).join('|')})(?![\\p{L}\\p{N}'’])[\\s,]*`,
  'iu',
);
const TRAILING_TAG_RE = /[\s,]*(?:right|ok|okay|yeah|please|thanks|thank you|if you can|if possible)[\s?.!]*$/i;
/**
 * A trailing comma clause that only explains why ("..., it is blocking two customers", "..., because legal
 * asked", "..., so that support can reply") is context, not part of the task. Cut from the first such comma.
 */
const EXPLANATION_TAIL_RE = /,\s*(?:it\s+is|it['’]s|its|that['’]s|thats|that\s+is|which\s+is|which['’]s|because|since|so\s+that)(?![\p{L}\p{N}'’]).*$/iu;

function dropExplanationTail(t: string): string {
  const m = EXPLANATION_TAIL_RE.exec(t);
  if (!m) return t;
  const head = t.slice(0, m.index);
  return head.trim().split(/\s+/).length >= 2 ? head : t;
}

/** Lowercase-tolerant "name + modal" prefix for known names (ASR transcripts write "dana will review it"). */
function stripKnownNameModal(t: string, names: readonly string[]): string {
  const m = /^@?([\p{L}'’-]+)(?:\s+[\p{L}'’-]+)?(?=['’]ll\b|['’]s\s+going\s+to\b|\s+(?:will|can|could|should|must|needs?\s+to|has\s+to|have\s+to|is\s+going\s+to|is\s+gonna|is\s+to|to)\s)/u.exec(t);
  if (!m || !names.includes(m[1].toLowerCase())) return t;
  return t.slice(m[0].length).replace(/^(?:['’]ll|['’]s\s+going\s+to|\s+(?:will|can|could|should|must|needs?\s+to|has\s+to|have\s+to|is\s+going\s+to|is\s+gonna|is\s+to|to))\s+/u, '');
}

/** Notes-style third person ("Amara drafts the FAQ") -> "draft the FAQ". */
function deinflectNamedVerb(t: string, names: readonly string[]): string {
  const m = /^@?([\p{L}'’-]+)\s+([a-z]+?)(es|s)\s/u.exec(t);
  if (!m || !names.includes(m[1].toLowerCase())) return t;
  const stem = ACTION_VERB_SET.has(m[2]) ? m[2] : ACTION_VERB_SET.has(m[2] + 'e') && m[3] === 's' ? m[2] + 'e' : ACTION_VERB_SET.has(m[2] + m[3].slice(0, -1)) ? m[2] + m[3].slice(0, -1) : null;
  return stem ? `${stem} ${t.slice(m[0].length)}` : t;
}

/**
 * Chatter before a commitment ("yeah thats easy ill do it", "Will do, I'll find a slot") is not part of
 * the task. When a commitment/request cue appears within the first few words and the words before it
 * contain no action verb, the title starts at the cue.
 */
const FOCUS_CUE_RE = /(?:^|[\s,;:.!-])((?:i['’]ll|ill|i will|i can|i['’]m going to|let me|can you|could you|would you|will you|please|we need to|we should|let['’]?s)\s)/giu;

function focusOnCue(t: string): string {
  FOCUS_CUE_RE.lastIndex = 0;
  for (let m = FOCUS_CUE_RE.exec(t); m; m = FOCUS_CUE_RE.exec(t)) {
    const at = m.index + m[0].length - m[1].length;
    if (at === 0) return t;
    const before = t.slice(0, at).toLowerCase().split(/[^\p{L}'’]+/u).filter(Boolean);
    if (before.length > 6) return t;
    if (before.some((w) => ACTION_VERB_SET.has(w))) return t;
    return t.slice(at);
  }
  return t;
}

export function makeTitle(clause: string, cut: Cut[], names: readonly string[] = []): string {
  const src = String(clause ?? '');
  // Remove cut spans (due phrase, trailing vocative) right to left so earlier offsets stay valid.
  let t = src;
  const cuts = cut.filter((c) => c.start >= 0 && c.end > c.start && c.end <= src.length).sort((a, b) => b.start - a.start);
  for (const c of cuts) t = `${t.slice(0, c.start)} ${t.slice(c.end)}`;
  t = focusOnCue(t);

  for (let guard = 0; guard < 10; guard++) {
    const before = t;
    t = t.replace(/^[\s,;:.!?-]+/, '');
    t = t.replace(BULLET_RE, '');
    t = t.replace(LABEL_PREFIX_RE, '');
    t = t.replace(MENTION_RE, '');
    t = t.replace(NAME_MODAL_PREFIX_RE, '');
    t = stripKnownNameModal(t, names);
    t = deinflectNamedVerb(t, names);
    t = t.replace(NAME_LABEL_RE, '');
    t = t.replace(PRONOUN_PREFIX_RE, '');
    t = stripFillers(t);
    if (NAME_COMMA_RE.test(t) && !ACTION_VERB_SET.has(firstWord(t))) t = t.replace(NAME_COMMA_RE, '');
    if (t === before) break;
  }
  t = dropExplanationTail(t);
  for (let guard = 0; guard < 3; guard++) {
    const before = t;
    t = t.replace(/[\s,;:.!?…-]+$/, '').replace(TRAILING_TAG_RE, '');
    if (t === before) break;
  }
  t = t.replace(/\s+([,;:.!?])/g, '$1').replace(/,{2,}/g, ',').replace(/\s{2,}/g, ' ').trim();
  if (!t) return src.trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
}

// ---------------------------------------------------------------------------
// Dedupe (D-09)

function tokenSet(title: string): Set<string> {
  const out = new Set<string>();
  for (const raw of title.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').split(/[^\p{L}\p{N}]+/u)) {
    if (!raw || TITLE_STOP.has(raw)) continue;
    out.add(stem(raw));
  }
  return out;
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (!a.size && !b.size) return 1;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}

/** False when each title names a number the other does not have. */
function sameNumbers(a: Set<string>, b: Set<string>): boolean {
  const missing = (from: Set<string>, other: Set<string>) => [...from].some((t) => /\d/.test(t) && !other.has(t));
  return !(missing(a, b) && missing(b, a));
}

const PRIORITY_RANK: Record<Priority, number> = { low: 0, medium: 1, high: 2 };

export function dedupeActions(actions: Action[]): Action[] {
  const kept: { a: Action; toks: Set<string> }[] = [];
  for (const b of actions) {
    const tb = tokenSet(b.title);
    // Generic titles ("Review it") carry too little to prove a restatement, so they never merge.
    // Different numbers mean different things: "invoice 41" is not "invoice 42".
    const hit = tb.size < 2 ? undefined : kept.find(
      (k) => k.toks.size >= 2 && sameNumbers(k.toks, tb) && jaccard(k.toks, tb) >= 0.6 && (k.a.owner === b.owner || k.a.owner === null || b.owner === null),
    );
    if (!hit) {
      kept.push({ a: { ...b }, toks: tb });
      continue;
    }
    const a = hit.a;
    if (a.owner === null && b.owner !== null) {
      a.owner = b.owner;
      a.ownerSource = b.ownerSource;
    }
    if (!a.due && b.due) {
      a.due = b.due;
      a.duePhrase = b.duePhrase;
      a.dueConfidence = b.dueConfidence;
    }
    if (PRIORITY_RANK[b.priority] > PRIORITY_RANK[a.priority]) a.priority = b.priority;
    a.confidence = Math.max(a.confidence, b.confidence);
  }
  return kept.map((k) => k.a);
}

// ---------------------------------------------------------------------------
// Orchestration (D-08)

function daysBetween(fromIso: string, toIso: string): number {
  const a = parseIsoDate(fromIso);
  const b = parseIsoDate(toIso);
  if (!a || !b) return Infinity;
  return Math.round((Date.UTC(b.y, b.m - 1, b.d) - Date.UTC(a.y, a.m - 1, a.d)) / 86_400_000);
}

function priorityOf(clause: string, due: string | null, meetingDate: string): Priority {
  if (URGENCY_RE.test(clause)) return 'high';
  if (due && daysBetween(meetingDate, due) <= 1) return 'high';
  return due ? 'medium' : 'low';
}

function countWords(s: string): number {
  let n = 0;
  let inWord = false;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    const space = c === 32 || c === 10 || c === 13 || c === 9 || c === 12 || c === 11 || c === 160;
    if (space) inWord = false;
    else if (!inWord) {
      inWord = true;
      n++;
    }
  }
  return n;
}

function isDecisionClause(clause: string): boolean {
  return DECISION_RE.test(clause) && !COMMIT_REQUEST_RE.test(clause) && !NAME_MODAL_RE.test(clause) && !startsWithActionVerb(clause);
}

// High-precision imperative override: a bare imperative ("Book the venue", "Tomas: fix the crash",
// "@amara draft the email") is a request even when the classifier is unsure. The verb must be followed
// by an object/particle word, which keeps noun uses ("Review of the policy", "Call w/ Northwind") out.
const OBJECT_START = new Set([
  'the', 'a', 'an', 'my', 'our', 'your', 'his', 'her', 'their', 'this', 'that', 'these', 'those', 'it', 'them', 'him',
  'me', 'us', 'everyone', 'everybody', 'up', 'out', 'in', 'back', 'over', 'off', 'on', 'down', 'with', 'to', 'through',
  'all', 'some', 'any', 'each', 'both', 'whatever', 'what',
]);
const NOT_IMPERATIVE = new Set(['note', 'mind', 'mention', 'like', 'map', 'model', 'count', 'record', 'chart', 'graph', 'report', 'calendar', 'budget', 'forecast', 'order', 'source', 'label', 'tag', 'quote', 'file', 'log', 'land', 'block', 'start']);

export function isBareImperative(sentence: string): boolean {
  let t = sentence.trim();
  if (!t || t.endsWith('?')) return false;
  for (let guard = 0; guard < 6; guard++) {
    const before = t;
    t = t.replace(BULLET_RE, '').replace(LABEL_PREFIX_RE, '').replace(MENTION_RE, '').replace(NAME_LABEL_RE, '');
    if (NAME_COMMA_RE.test(t) && !ACTION_VERB_SET.has(firstWord(t))) t = t.replace(NAME_COMMA_RE, '');
    t = stripFillers(t).replace(/^please[\s,]+/i, '');
    if (t === before) break;
  }
  const words = t.toLowerCase().replace(/’/g, "'").split(/[^\p{L}']+/u).filter(Boolean);
  if (words.length < 3) return false;
  const v = words[0];
  if (!ACTION_VERB_SET.has(v) || NOT_IMPERATIVE.has(v)) return false;
  return OBJECT_START.has(words[1]) || OBJECT_START.has(words[2]) && ACTION_VERBS.includes(`${v} ${words[1]}`);
}

// Agent + modal + action verb ("Marco should book the venue", "I'll send it", "can you fix the crash",
// "Priya needs to email legal"). Hedged ("could maybe", "might"), generic ("you should always"),
// conditional ("if ...") and past ("was going to") forms are excluded.
const AGENT_WORDS = new Set(['i', 'we', 'you', 'someone', 'somebody', 'he', 'she', '<name>']);
const MODAL_SEQS: string[][] = [
  ['will'], ["'ll"], ['should'], ['must'], ['can'], ['needs', 'to'], ['need', 'to'], ['has', 'to'], ['have', 'to'],
  ['is', 'going', 'to'], ['are', 'going', 'to'], ['am', 'going', 'to'], ["'m", 'going', 'to'], ["'s", 'going', 'to'],
  ["'re", 'going', 'to'], ['is', 'gonna'], ["'m", 'gonna'], ['to'],
];
const SOFT_ADVERBS = new Set(['also', 'just', 'then', 'quickly', 'please', 'go', 'definitely', 'probably', 'first', 'still']);
const BLOCK_ADVERBS = new Set(['always', 'never', 'usually', 'maybe', 'not', 'ever', 'possibly', 'eventually', 'sometime']);
const REQUEST_HEADS = new Set(['can', 'could', 'would', 'will']);

const CAP_AGENT_RE = /(?<![\p{L}'’])\p{Lu}[\p{L}-]*(?=['’]ll\b|\s+(?:will|should|must|can|needs|has|is|to)\s)/gu;
const CAP_NOT_NAME = new Set([
  'i', 'it', 'that', 'this', 'there', 'what', 'who', 'which', 'he', 'she', 'they', 'we', 'you', 'someone', 'everyone',
  'nobody', 'nothing', 'everything', 'something', 'the', 'a', 'an', 'and', 'but', 'so', 'then', 'also', 'ok', 'okay',
  'yes', 'no', 'yeah', 'next', 'plan', 'goal', 'idea', 'team', 'action', 'todo', 'note', 'decision',
]);

function cueTokens(text: string, roster: readonly string[]): string[] {
  const names = findNames(text, roster);
  let masked = '';
  let pos = 0;
  for (const n of names) {
    if (n.start < pos) continue;
    masked += `${text.slice(pos, n.start)} <name> `;
    pos = n.end;
  }
  masked += text.slice(pos);
  // Unknown capitalised names directly before a modal ("Kim will send") count as agents too.
  masked = masked.replace(CAP_AGENT_RE, (m) => (CAP_NOT_NAME.has(m.toLowerCase()) ? m : ' <name> '));
  return masked
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/\b(i|you|we|they|he|she|it|that|there|who)'(ll|m|re|s|ve|d)\b/g, "$1 '$2")
    .replace(/\b(\p{L}+)'ll\b/gu, "$1 'll")
    .split(/[^\p{L}\p{N}'<>@]+/u)
    .filter(Boolean)
    .map((t) => (t === 'ill' ? "i 'll".split(' ') : [t]))
    .flat()
    .map((t) => (t.startsWith('@') ? '<name>' : t));
}

function verbAt(toks: string[], i: number): boolean {
  let j = i;
  while (j < toks.length && SOFT_ADVERBS.has(toks[j])) j++;
  if (j < toks.length && BLOCK_ADVERBS.has(toks[j])) return false;
  return j < toks.length && ACTION_VERB_SET.has(toks[j]);
}

export function hasAgentModalVerb(text: string, roster: readonly string[]): boolean {
  if (/\b(?:if|unless|whether|was|were|had|would have|should have|could have|used to)\b/i.test(text)) return false;
  const toks = cueTokens(text, roster);
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (AGENT_WORDS.has(t)) {
      for (const seq of MODAL_SEQS) {
        let ok = true;
        for (let k = 0; k < seq.length; k++) if (toks[i + 1 + k] !== seq[k]) ok = false;
        if (!ok) continue;
        if (seq[0] === 'to' && t !== '<name>') continue; // "Priya to send" only for names
        if (verbAt(toks, i + 1 + seq.length)) return true;
      }
    }
    // Request form: "can you / could someone ... <verb>"
    if (REQUEST_HEADS.has(t) && (toks[i + 1] === 'you' || toks[i + 1] === 'someone' || toks[i + 1] === 'somebody') && verbAt(toks, i + 2)) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Post-classifier refinement. The classifier labels sentences; these deterministic checks fix its
// known systematic errors (bare acknowledgements and interjections called action/decision, in-meeting
// questions called action, policy statements called action, clear requests it is unsure about).

const ACK_WORDS = new Set([
  'sure', 'yes', 'yep', 'yeah', 'yup', 'ok', 'okay', 'no', 'problem', 'worries', 'thanks', 'thank', 'great', 'perfect',
  'cool', 'nice', 'awesome', 'amazing', 'fine', 'good', 'agreed', 'right', 'totally', 'absolutely', 'definitely',
  'noted', 'got', 'it', 'makes', 'sense', 'sounds', 'happy', 'to', 'bye', 'hi', 'hello', 'hey', 'ha', 'hmm', 'um',
  'uh', 'oh', 'ouch', 'ugh', 'wow', 'classic', 'fair', 'true', 'exactly', 'me', 'too', 'same', 'all', 'everyone',
]);
const CLOSED_FIRST = new Set([
  'after', 'before', 'since', 'because', 'when', 'while', 'if', 'once', 'until', 'otherwise', 'meanwhile', 'overall',
  'plus', 'also', 'both', 'either', 'neither', 'not', 'only', 'even', 'still', 'maybe', 'perhaps', 'about', 'around',
  'for', 'from', 'into', 'of', 'on', 'in', 'at', 'with', 'without', 'during', 'per', 'via', 'as', 'than', 'so', 'but',
  'and', 'or', 'yet', 'unless', 'though', 'although', 'whether', 'all', 'every', 'each', 'no', 'yes', 'nope', 'yep',
  'yeah', 're', 'fyi', 'then', 'there', 'here', 'where', 'what', 'which', 'who', 'whose', 'how', 'why', 'is', 'are',
  'was', 'were', 'be', 'been', 'has', 'have', 'had', 'do', 'does', 'did', 'it', 'its', "it's", "that's", "there's",
  "here's", "what's", 'today', 'tonight', 'tomorrow', 'yesterday', 'now', 'later', 'soon', 'again', 'already',
  'almost', 'just', 'really', 'very', 'quite', 'probably', 'definitely', 'actually', 'basically', 'the', 'a', 'an',
  'this', 'that', 'these', 'those', 'my', 'our', 'your', 'their', 'his', 'her', 'we', 'you', 'they', 'i', 'he', 'she',
  'great', 'good', 'nice', 'thanks', 'okay', 'ok', 'sure', 'like', 'same', 'next', 'last', 'first', 'second', 'third',
  'final', 'one', 'two', 'three', 'everyone', 'everybody', 'someone', 'nobody', 'anyone', 'monday', 'tuesday',
  'wednesday', 'thursday', 'friday', 'saturday', 'sunday', 'action', 'decision', 'question', 'status', 'update',
  'agenda', 'note', 'notes', 'recap', 'summary', 'present', 'attendees', 'absent', 'welcome', 'happy', 'thank',
]);
const DETERMINERS = new Set(['the', 'a', 'an', 'our', 'my', 'your', 'their', 'this', 'that', 'these', 'those', 'all', 'some', 'any', 'both', 'each']);
const INFO_VERBS = new Set([
  'be', 'hear', 'see', 'believe', 'imagine', 'think', 'guess', 'tell', 'explain', 'remember', 'recall', 'say', 'need',
  'want', 'like', 'live', 'mean', 'repeat', 'speak', 'elaborate', 'describe', 'walk', 'go', 'scroll', 'zoom',
  'mute', 'unmute', 'stop', 'hold', 'wait', 'still', 'not',
]);
const REQUEST_SKIP = new Set(['all', 'also', 'please', 'just', 'maybe', 'quickly', 'guys', 'two', 'both', 'actually', 'possibly', 'then']);
const DECISION_SIGNAL_RE =
  /\b(?:let['’]?s|we['’]ll|we will|we['’]re|we are|we stay|stays?|stick(?:ing)? with|keep(?:ing)?|go(?:ing)? with|not|no|final|default|instead|only|from now on|going forward|for now|picked|chose|choose|approved?|decided|decision|agreed|settled|signed off|the plan is|wins?)\b/i;
const STRONG_DECISION_RE = phraseRe(DECISION_CUES.filter((c) => c !== 'agreed'));
const POLICY_RE =
  /\b(?:going forward|moving forward|from now on|from here on|by default)\b|\blet['’]?s (?:not|stop|keep|stick|stay|drop|freeze|pause)\b|\bwe(?:['’]re| are) (?:not doing|freezing|pausing|dropping|keeping|sticking|staying)\b/i;
const PAST_AUX_RE = /\b(?:was|were|did|had|didn['’]?t|wasn['’]?t)\b|\b(?:has|have)\s+(?:\w+\s+)?\w+ed\b/i;
const FUTURE_RE = /\b(?:will|['’]ll|ill|gonna|going to|let['’]?s|please|can you|could you|need to|needs to|should|tomorrow|next)\b/i;
const PAST_INTENT_RE = /\b(?:was|were)\s+(?:(?:never|not|just|always|already)\s+)?going to\b/i;
const HEDGE_RE = /\b(?:eventually|at some point|someday|some day|if (?:we|i) (?:have|get) (?:the )?time|when we get a chance|one day)\b/i;
const META_LINE_RE = /^\s*(?:present|attendees|absent|participants|agenda|date|time|location|apologies)\s*:/i;
const RECAP_RE = /\b(?:to recap|in summary|to summari[sz]e)\b|(?:^|[\s,])(?:quick )?(?:recap|summary)\s*(?:[:.]|$)/i;
const QUESTION_START = new Set([
  'who', 'what', 'when', 'where', 'why', 'how', 'which', 'whose', 'do', 'does', 'did', 'didnt', "didn't", 'is', 'isnt',
  "isn't", 'are', 'arent', "aren't", 'was', 'were', 'can', 'could', 'should', 'would', 'will', 'have', 'has', 'any',
  'anyone', 'anybody', 'shall', 'wasnt', "wasn't", 'dont', "don't", 'doesnt', "doesn't", 'cant', "can't", 'wont', "won't",
]);
const SUBJECT_AFTER_AUX = new Set(['we', 'you', 'i', 'they', 'it', 'he', 'she', 'that', 'this', 'there', 'anyone', 'someone', 'everyone']);

/** Short unpunctuated label lines ("Launch prep", "Q1 planning") are headings, not tasks. */
function isHeading(t: string): boolean {
  if (/[.!?…:]$/.test(t) || t.includes('@') || COMMIT_REQUEST_RE.test(t) || COMMIT_ASR_RE.test(t)) return false;
  return lowerWords(t).length <= 2;
}

function isPast(t: string): boolean {
  return PAST_INTENT_RE.test(t) || (PAST_AUX_RE.test(t) && !FUTURE_RE.test(t));
}

/** Questions need '?' or (unpunctuated ASR) a wh-word / auxiliary + subject opening. */
function questionShaped(t: string): boolean {
  if (t.endsWith('?')) return true;
  const w = lowerWords(stripFillers(t));
  if (!w.length || !QUESTION_START.has(w[0])) return false;
  if (['who', 'what', 'when', 'where', 'why', 'how', 'which', 'whose'].includes(w[0])) return !SUBJECT_AFTER_AUX.has(w[1] ?? '') || w[0] === 'who';
  return SUBJECT_AFTER_AUX.has(w[1] ?? '');
}

const VERB_PHRASES_BY_FIRST: Map<string, string[][]> = (() => {
  const m = new Map<string, string[][]>();
  for (const v of ACTION_VERBS) {
    const parts = v.split(' ');
    const list = m.get(parts[0]) ?? [];
    list.push(parts);
    m.set(parts[0], list);
  }
  return m;
})();

function verbAtWord(w: readonly string[], i: number): boolean {
  const cand = [w[i]];
  if (w[i].length > 4 && w[i].endsWith('es')) cand.push(w[i].slice(0, -2), w[i].slice(0, -1));
  else if (w[i].length > 3 && w[i].endsWith('s')) cand.push(w[i].slice(0, -1));
  if (w[i].length > 5 && w[i].endsWith('ing')) cand.push(w[i].slice(0, -3), w[i].slice(0, -3) + 'e');
  for (const c of cand) {
    for (const parts of VERB_PHRASES_BY_FIRST.get(c) ?? []) {
      if (parts.every((p, k) => k === 0 || w[i + k] === p)) return true;
    }
  }
  return false;
}

/** Lexical evidence of a task: an action verb (not past), a modal/commit/request cue, an @mention or an imperative shape. */
function hasActionSignal(t: string): boolean {
  if (t.includes('@') || COMMIT_REQUEST_RE.test(t) || COMMIT_ASR_RE.test(t)) return true;
  if (/\b(?:will|['’]ll|gonna|going to|needs? to|ha(?:s|ve) to|should|must|let['’]?s|lets|let me|todo|to do|action)\b/i.test(t)) return true;
  const w = lowerWords(t);
  if (looksImperative(lowerWords(stripFillers(t)))) return true;
  for (let i = 0; i < w.length; i++) if (verbAtWord(w, i)) return true;
  return false;
}

/** Notes-style "Amara drafts the FAQ": a known name, a third-person action verb, then an object. */
function namedPresentTask(t: string, names: readonly string[]): boolean {
  const w = lowerWords(stripFillers(t));
  if (w.length < 3 || !names.includes(w[0]) || !/s$/.test(w[1])) return false;
  return verbAtWord(w, 1) && (DETERMINERS.has(w[2]) || OBJECT_START.has(w[2]));
}
const COMMIT_ASR_RE = /(?:^|\s)(?:ill|im going to|on it)(?:\s|$)/i;

function lowerWords(text: string): string[] {
  return text.toLowerCase().replace(/[’‘]/g, "'").split(/[^\p{L}\p{N}'@]+/u).map((w) => w.replace(/^'+|'+$/g, '')).filter(Boolean);
}

function contentWords(text: string): string[] {
  return lowerWords(stripFillers(text)).filter((w) => !ACK_WORDS.has(w));
}

/** A word followed by a determiner that is not a closed-class word reads as an imperative ("Decommission the box"). */
function looksImperative(words: readonly string[]): boolean {
  if (words.length < 3) return false;
  const w = words[0];
  if (CLOSED_FIRST.has(w) || /(?:ing|ed|ly|'s)$/.test(w) || !/^[a-z][a-z-]*$/.test(w)) return false;
  return DETERMINERS.has(words[1]);
}

function hasActionVerb(words: readonly string[]): boolean {
  return words.some((_, i) => verbAtWord(words, i));
}

/** "can/could/would/will you|someone ... <task verb>" — excludes in-meeting asks like "can you hear me". */
export function isTaskRequest(text: string): boolean {
  const w = lowerWords(text);
  for (let i = 0; i + 2 < w.length + 1; i++) {
    if (!REQUEST_HEADS.has(w[i]) || !['you', 'someone', 'somebody', 'anyone', 'one'].includes(w[i + 1] ?? '')) continue;
    let j = i + 2;
    while (j < w.length && REQUEST_SKIP.has(w[j])) j++;
    const v = w[j];
    if (!v || INFO_VERBS.has(v) || /(?:ing|ed)$/.test(v) && !ACTION_VERB_SET.has(v)) return false;
    if (v === 'share' && w[j + 1] === 'your' && w[j + 2] === 'screen') return false;
    return true;
  }
  return false;
}

export function isAcknowledgement(text: string): boolean {
  if (COMMIT_REQUEST_RE.test(text) || COMMIT_ASR_RE.test(text) || text.includes('@')) return false;
  const words = contentWords(text);
  if (words.length > 4) return false;
  if (hasActionVerb(words) || looksImperative(words)) return false;
  return true;
}

export function isPolicyDecision(text: string): boolean {
  return POLICY_RE.test(text) && !COMMIT_REQUEST_RE.test(text) && !COMMIT_ASR_RE.test(text) && !NAME_MODAL_RE.test(text);
}

function letsTask(text: string): boolean {
  const w = lowerWords(stripFillers(text));
  const i = w.findIndex((x) => x === "let's" || x === 'lets');
  if (i < 0 || i > 2) return false;
  const v = w[i + 1] === 'just' || w[i + 1] === 'also' ? w[i + 2] : w[i + 1];
  return v !== undefined && (ACTION_VERB_SET.has(v) || v === 'get') && !NOT_IMPERATIVE.has(v);
}

/** "I will not send the report" promises nothing to do. "I won't forget to ..." does. */
const REFUSAL_RE = /^(?:[\p{L}'’]+:\s*)?[\p{L}'’]+\s+(?:(?:will|can)\s*not|won['’]?t|can['’]?t|(?:am|is|are)\s+not\s+going\s+to)\s+(?!forget\b)/iu;

/** Final sentence kind used for extraction (the Sentence record keeps the raw classifier output). */
export function refineKind(text: string, kind: SentenceKind, roster: readonly string[], names: readonly string[] = []): SentenceKind {
  const t = text.trim();
  if (META_LINE_RE.test(t)) return 'info';
  const isQ = t.endsWith('?');
  const hedged = HEDGE_RE.test(t);
  const strong =
    !isQ &&
    !hedged &&
    (isBareImperative(t) || hasAgentModalVerb(t, roster) || looksImperative(lowerWords(stripFillers(t))) || namedPresentTask(t, names));
  const policy = isPolicyDecision(t);
  if (policy && kind !== 'question') return 'decision';
  switch (kind) {
    case 'question':
      if (isTaskRequest(t)) return 'action';
      if (!questionShaped(t)) return strong ? 'action' : 'info';
      return 'question';
    case 'action':
      if (!isQ && REFUSAL_RE.test(t) && !/\b(?:but|so|instead)\b|[,;]/.test(t)) return 'info';
      if (isQ && !isTaskRequest(t) && !hasAgentModalVerb(t, roster)) return 'question';
      if (hedged || isAcknowledgement(t) || isPast(t) || !hasActionSignal(t) || isHeading(t)) return questionShaped(t) ? 'question' : 'info';
      return 'action';
    case 'decision':
      if (letsTask(t)) return 'action';
      if (strong && !DECISION_RE.test(t)) return 'action';
      if (contentWords(t).length <= 3 && !STRONG_DECISION_RE.test(t)) return 'info';
      if (!DECISION_SIGNAL_RE.test(t)) return 'info';
      return 'decision';
    default:
      if (isQ) return isTaskRequest(t) ? 'action' : kind;
      if (strong && !isAcknowledgement(t) && !isPast(t)) return 'action';
      if (!/[.!?…]$/.test(t) && questionShaped(t)) return 'question';
      return kind;
  }
}

function trailingVocative(clause: string, roster: readonly string[]): Cut | null {
  const m = /,\s*@?(\p{Lu}[\p{L}'’-]*)\s*[?.!]*\s*$/u.exec(clause);
  if (!m) return null;
  const start = m.index;
  const name = m[1];
  if (roster.length && !findNames(name, roster).length) return null;
  return { start, end: start + m[0].replace(/[?.!\s]+$/, '').length };
}

function personKey(label: string | null, roster: readonly string[]): string | null {
  if (!label) return null;
  const t = label.trim();
  if (!t || UNKNOWN_SPEAKER_RE.test(t)) return null;
  return matchSpeaker(t, roster) || null;
}

export function extractMeeting(input: string, opts: ExtractOptions = {}, deps: ExtractDeps = {}): MeetingResult {
  const t0 = performance.now();
  const meetingDate = typeof opts.meetingDate === 'string' && parseIsoDate(opts.meetingDate) ? formatIso(parseIsoDate(opts.meetingDate)!) : todayIso();
  const locale = opts.locale === 'en-GB' ? 'en-GB' : 'en-US';
  const roster = Array.isArray(opts.roster) ? opts.roster.filter((r): r is string => typeof r === 'string' && r.trim().length > 0) : [];
  let raw = typeof input === 'string' ? engineText(input) : '';
  const truncated = raw.length > MAX_INPUT_CHARS;
  if (truncated) raw = raw.slice(0, MAX_INPUT_CHARS);
  const classifier = deps.classifier ?? getClassifier();

  const { format, turns } = ingest(raw);

  // Speakers -> roster display names; effective roster = roster ∪ speaker labels (masking needs names).
  const speakers: (string | null)[] = turns.map((t) => personKey(t.speaker, roster));
  const effRoster = [...roster];
  const seen = new Set(roster);
  for (const s of speakers) {
    if (s && !seen.has(s)) {
      seen.add(s);
      effRoster.push(s);
    }
  }
  const distinct = [...new Set(speakers.filter((s): s is string => s !== null))];
  const speakerCount = distinct.length;
  const titleNames = [...new Set(effRoster.flatMap((n) => [n.toLowerCase(), n.split(/\s+/)[0].toLowerCase()]))];

  const sentences: Sentence[] = [];
  let actions: Action[] = [];
  let decisions: Decision[] = [];
  const questions: Question[] = [];
  let prevText: string | null = null;
  let recapTurn = -1;
  let prevDiffSpeaker: string | null = null;
  let prevDiffText: string | null = null;

  for (let ti = 0; ti < turns.length; ti++) {
    const turn: Turn = turns[ti];
    const speaker = speakers[ti];
    if (ti > 0 && speakers[ti - 1] !== speaker) {
      prevDiffSpeaker = speakers[ti - 1];
      prevDiffText = turns[ti - 1].text;
    }
    const previousSpeaker =
      speakerCount === 2 && speaker ? distinct.find((s) => s !== speaker) ?? null : prevDiffSpeaker;
    const ownerCtx = { speaker, previousSpeaker, previousTurnText: prevDiffText, speakerCount, roster: effRoster };

    for (const s of splitSentences(turn.text)) {
      const start = toRaw(turn, s.start);
      const end = toRaw(turn, s.end - 1) + 1;
      const p = classifier.predict(prepareInput(s.text, { speaker, prev: prevText, roster: effRoster, meetingDate, locale }));
      prevText = s.text;
      sentences.push({ text: s.text, kind: p.kind, confidence: p.confidence, probs: p.probs, turnIndex: ti, speaker, start, end });

      let kind = refineKind(s.text, p.kind, effRoster, titleNames);
      // A recap restates earlier actions; the rest of the turn after a recap cue adds no new tasks.
      if (RECAP_RE.test(s.text)) recapTurn = ti;
      if (recapTurn === ti && kind === 'action') kind = 'info';
      const conf = kind === p.kind ? p.confidence : p.probs[kind];
      if (kind === 'decision') {
        decisions.push({ text: s.text.replace(/[\s.!?…]+$/, ''), confidence: p.confidence, start, end, turnIndex: ti });
        continue;
      }
      if (kind === 'question') {
        questions.push({ text: s.text, confidence: p.confidence, start, end, turnIndex: ti, speaker });
        continue;
      }
      if (kind !== 'action') continue;

      let prevOwner: OwnerResult | null = null;
      const clauses = splitClauses(s.text);
      for (let ci = 0; ci < clauses.length; ci++) {
        const c = clauses[ci];
        const cStart = toRaw(turn, s.start + c.start);
        const cEnd = toRaw(turn, s.start + c.end - 1) + 1;
        if (clauses.length > 1 && isDecisionClause(c.text)) {
          decisions.push({ text: c.text.replace(/[\s.!?…,;]+$/, ''), confidence: p.confidence, start: cStart, end: cEnd, turnIndex: ti });
          continue;
        }
        let owner = resolveOwner(c.text, ownerCtx);
        if (!owner.owner) {
          const mention = /(?:^|\s)@([\p{L}][\p{L}\p{N}_-]*)/u.exec(c.text);
          if (mention) owner = { owner: mention[1].charAt(0).toUpperCase() + mention[1].slice(1), source: 'mention', confidence: 0.8 };
        }
        if (!owner.owner && ci > 0 && prevOwner?.owner && !hasOwnAgent(c.text)) owner = prevOwner;
        // Notes-style "Marco: book the venue" (one labelled speaker, bare imperative) assigns the label.
        if (!owner.owner && speaker && speakerCount === 1 && ci === 0 && startsWithActionVerb(c.text) && !/\byou\b/i.test(c.text)) {
          owner = { owner: speaker, source: 'explicit', confidence: 0.7 };
        }
        prevOwner = owner;
        const due = findDue(c.text, meetingDate, locale);
        const cuts: Cut[] = [];
        if (due) cuts.push({ start: due.phraseStart, end: due.phraseEnd });
        const voc = trailingVocative(c.text, effRoster);
        if (voc) cuts.push(voc);
        actions.push({
          title: makeTitle(c.text, cuts, titleNames),
          text: c.text,
          owner: owner.owner,
          ownerSource: owner.owner ? owner.source : null,
          due: due ? due.iso : null,
          duePhrase: due ? due.phrase : null,
          dueConfidence: due ? due.confidence : null,
          priority: priorityOf(c.text, due ? due.iso : null, meetingDate),
          confidence: conf,
          start: cStart,
          end: cEnd,
          turnIndex: ti,
        });
      }
    }
  }

  actions = dedupeActions(actions);

  // Span hygiene (D-26): sorted, pairwise disjoint highlight spans across actions and decisions.
  actions.sort((a, b) => a.start - b.start);
  decisions.sort((a, b) => a.start - b.start);
  const merged: ({ k: 'a'; v: Action } | { k: 'd'; v: Decision })[] = [
    ...actions.map((v) => ({ k: 'a' as const, v })),
    ...decisions.map((v) => ({ k: 'd' as const, v })),
  ].sort((x, y) => x.v.start - y.v.start || (x.k === 'a' ? -1 : 1));
  const keepA: Action[] = [];
  const keepD: Decision[] = [];
  let lastEnd = 0;
  for (const item of merged) {
    const v = item.v;
    v.start = Math.max(0, Math.min(v.start, raw.length));
    v.end = Math.max(0, Math.min(v.end, raw.length));
    if (v.start < lastEnd) {
      if (item.k === 'd') continue;
      v.start = lastEnd;
    }
    if (v.end <= v.start) continue;
    if (item.k === 'a') keepA.push(item.v);
    else keepD.push(item.v);
    lastEnd = v.end;
  }
  actions = keepA;
  decisions = keepD;

  return {
    format,
    turns,
    sentences,
    actions,
    decisions,
    questions,
    stats: { ms: performance.now() - t0, words: countWords(raw), chars: raw.length, truncated },
  };
}
