// Transcript ingester: detects the transcript shape and turns raw text into speaker turns.
// Every character of turn.text that was copied from the input carries a run back to its raw index,
// so later spans can be highlighted in the original text. All regexes run per line, are anchored,
// and avoid nested quantifiers (ReDoS guard, T-01-01).

import { SPEAKER_DENY } from './lexicon.ts';
import type { OffsetRun, TranscriptFormat, Turn } from './types.ts';

type Line = { text: string; start: number };
type Piece = { text: string; runs: OffsetRun[]; start: number };
type Entry = { speaker: string | null; startSec: number | null; piece: Piece };

const LABEL_MAX = 40;
const HEADER_LINE_MAX = 80;

// ---------- lines and pieces ----------

function splitLines(raw: string): Line[] {
  const lines: Line[] = [];
  let start = 0;
  for (let i = 0; i < raw.length; i++) {
    const c = raw.charCodeAt(i);
    if (c === 10 || c === 13) {
      lines.push({ text: raw.slice(start, i), start });
      if (c === 13 && raw.charCodeAt(i + 1) === 10) i++;
      start = i + 1;
    }
  }
  if (start < raw.length) lines.push({ text: raw.slice(start), start });
  return lines;
}

function linePiece(line: Line): Piece {
  return { text: line.text, runs: [{ textStart: 0, rawStart: line.start, length: line.text.length }], start: line.start };
}

function subPiece(p: Piece, s: number, e: number): Piece {
  const runs: OffsetRun[] = [];
  for (const r of p.runs) {
    const a = Math.max(s, r.textStart);
    const b = Math.min(e, r.textStart + r.length);
    if (b > a) runs.push({ textStart: a - s, rawStart: r.rawStart + (a - r.textStart), length: b - a });
  }
  const start = runs.length > 0 ? runs[0].rawStart : p.start;
  return { text: p.text.slice(s, e), runs, start };
}

function isWs(c: string): boolean {
  return c === ' ' || c === '\t' || c === '\u00A0' || c === '\f' || c === '\v' || c === '\uFEFF';
}

function trimPiece(p: Piece): Piece {
  let s = 0;
  let e = p.text.length;
  while (s < e && isWs(p.text[s])) s++;
  while (e > s && isWs(p.text[e - 1])) e--;
  return s === 0 && e === p.text.length ? p : subPiece(p, s, e);
}

function sliceFrom(p: Piece, s: number): Piece {
  return trimPiece(subPiece(p, s, p.text.length));
}

const ENTITIES: readonly (readonly [string, string])[] = [
  ['&amp;', '&'], ['&lt;', '<'], ['&gt;', '>'], ['&nbsp;', ' '], ['&lrm;', ''], ['&rlm;', ''],
  ['&quot;', '"'], ['&#39;', "'"], ['&apos;', "'"],
];

/** Strip inline tags and decode entities. Decoded characters get no run (they have no 1:1 raw origin). */
function cleanCueText(p: Piece): Piece {
  const src = p.text;
  const out: string[] = [];
  const runs: OffsetRun[] = [];
  let len = 0;
  const pushCopied = (i: number) => {
    const last = runs[runs.length - 1];
    const rawIdx = rawIndexOf(p, i);
    if (last && last.textStart + last.length === len && last.rawStart + last.length === rawIdx) last.length++;
    else runs.push({ textStart: len, rawStart: rawIdx, length: 1 });
    out.push(src[i]);
    len++;
  };
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === '<') {
      let j = i + 1;
      const lim = Math.min(src.length, i + 200);
      while (j < lim && src[j] !== '>' && src[j] !== '<') j++;
      if (j < src.length && src[j] === '>') {
        i = j;
        continue;
      }
    } else if (c === '&') {
      let matched = false;
      for (const [ent, dec] of ENTITIES) {
        if (src.startsWith(ent, i)) {
          out.push(dec);
          len += dec.length;
          i += ent.length - 1;
          matched = true;
          break;
        }
      }
      if (matched) continue;
    }
    pushCopied(i);
  }
  return { text: out.join(''), runs, start: p.start };
}

function rawIndexOf(p: Piece, i: number): number {
  for (const r of p.runs) if (i >= r.textStart && i < r.textStart + r.length) return r.rawStart + (i - r.textStart);
  return p.start;
}

// ---------- timestamps and labels ----------

const TS_RE = /^(\d{1,3}):(\d{1,2})(?::(\d{1,2}))?(?:[.,](\d{1,3}))?$/;

export function parseTimestamp(s: string): number | null {
  const m = TS_RE.exec(s.trim());
  if (!m) return null;
  const frac = m[4] ? Number('0.' + m[4]) : 0;
  let h = 0;
  let min: number;
  let sec: number;
  if (m[3] !== undefined) {
    h = Number(m[1]);
    min = Number(m[2]);
    sec = Number(m[3]);
  } else {
    min = Number(m[1]);
    sec = Number(m[2]);
  }
  if (sec >= 60 || (m[3] !== undefined && min >= 60)) return null;
  return Math.round((h * 3600 + min * 60 + sec + frac) * 1000) / 1000;
}

const LABEL_CHARS = /^[\p{L}\p{N} .'’@(),&_-]+$/u;
const LABEL_STOP = new Set([
  'is', 'are', 'was', 'were', 'will', 'the', 'to', 'we', 'i', 'our', 'my', 'this', 'that', 'be', 'have', 'has',
  'do', 'does', 'did', 'here', 'so', 'should', 'can', 'must', 'need', 'needs', 'please', "let's", 'it',
]);

export function isSpeakerLabel(label: string): boolean {
  if (label.length > LABEL_MAX) return false;
  const l = label.trim();
  if (l.length === 0) return false;
  if (!LABEL_CHARS.test(l)) return false;
  if (!/^[\p{L}@]/u.test(l)) return false;
  const lower = l.toLowerCase();
  if (lower.startsWith('http')) return false;
  if (SPEAKER_DENY.has(lower)) return false;
  const tokens = l.split(/\s+/);
  if (tokens.length < 1 || tokens.length > 4) return false;
  for (const t of tokens) if (LABEL_STOP.has(t.toLowerCase())) return false;
  return true;
}

/** `Name: text` at line start with a capitalised (or @) label that passes the guard. Returns label and text index. */
function nameColon(text: string): { label: string; rest: number } | null {
  const head = text.slice(0, LABEL_MAX + 2);
  const m = /^(\s*)([\p{Lu}@][^:]{0,40}):(?:\s|$)/u.exec(head);
  if (!m) return null;
  const label = m[2].trim();
  if (!isSpeakerLabel(label)) return null;
  return { label, rest: m[0].length };
}

// ---------- line-shape matchers (header lines are length-capped before regex) ----------

type LineMatch =
  | { kind: 'ts-name'; ts: string; label: string; rest: number; bracket: boolean }
  | { kind: 'name-ts'; ts: string; label: string }
  | { kind: 'live-header'; ts: string; label: string }
  | { kind: 'bare-ts'; ts: string };

const TS_NAME_RE = /^\s*(\[?)(\d{1,2}:\d{2}(?::\d{2})?)\]?\s+(\S[^:]{0,39}):(?:\s|$)/;
const CHAT_RE = /^\s*(\d{1,2}:\d{2}:\d{2})\s+From\s+(\S[^:]{0,39}):(?:\s|$)/;
const NAME_TS_RE = /\s(\d{1,2}:\d{2}(?::\d{2})?)$/;
const LIVE_HEADER_RE = /^\s*\[([^\]]{1,40})\]\s+(\d{1,2}:\d{2}(?::\d{2})?)\s*$/;
const BARE_TS_RE = /^\s*\[?(\d{1,2}:\d{2}(?::\d{2})?)\]?\s*$/;

function matchLine(text: string): LineMatch | null {
  const head = text.slice(0, 64);
  const chat = CHAT_RE.exec(head);
  if (chat && isSpeakerLabel(chat[2].trim())) {
    return { kind: 'ts-name', ts: chat[1], label: chat[2].trim(), rest: chat[0].length, bracket: false };
  }
  const tn = TS_NAME_RE.exec(head);
  if (tn && isSpeakerLabel(tn[3].trim())) {
    return { kind: 'ts-name', ts: tn[2], label: tn[3].trim(), rest: tn[0].length, bracket: tn[1] === '[' };
  }
  if (text.length > HEADER_LINE_MAX) return null;
  const bare = BARE_TS_RE.exec(text);
  if (bare) return { kind: 'bare-ts', ts: bare[1] };
  const live = LIVE_HEADER_RE.exec(text);
  if (live && isSpeakerLabel(live[1].trim())) return { kind: 'live-header', ts: live[2], label: live[1].trim() };
  const nt = NAME_TS_RE.exec(text);
  if (nt) {
    const label = text.slice(0, nt.index).trim();
    if (label.length > 0 && !label.includes(':') && !/^[\d[]/.test(label) && isSpeakerLabel(label)) {
      return { kind: 'name-ts', ts: nt[1], label };
    }
  }
  return null;
}

// ---------- detection ----------

const TIMING_RE = /^\s*(\S{1,20})\s+-->\s+(\S{1,20})/;
const OTTER_FOOTER_RE = /^\s*Transcribed by https?:\/\/otter\.ai/i;
const ATTENDEES_RE = /^\s*Attendees\b/i;

function timingStart(text: string): number | null {
  const m = TIMING_RE.exec(text.slice(0, 120));
  if (!m) return null;
  return parseTimestamp(m[1]);
}

export function detectFormat(input: string): TranscriptFormat {
  if (/^\uFEFF?WEBVTT/.test(input)) return 'vtt';
  const lines = splitLines(input.slice(0, 200_000));
  const nonEmpty = lines.filter((l) => l.text.trim().length > 0);
  for (const l of nonEmpty.slice(0, 10)) {
    if (!l.text.includes('-->')) continue;
    const m = TIMING_RE.exec(l.text.slice(0, 120));
    if (!m || parseTimestamp(m[1]) === null) continue;
    return m[1].includes(',') ? 'srt' : 'vtt-like';
  }
  const sample = nonEmpty.slice(0, 40);
  if (sample.length === 0) return 'plain';
  let tsName = 0;
  let nameTs = 0;
  let live = 0;
  let colon = 0;
  let bareTs = 0;
  let attendees = false;
  let firstTsName: string | null = null;
  for (const l of sample) {
    if (ATTENDEES_RE.test(l.text)) attendees = true;
    const m = matchLine(l.text);
    if (m) {
      if (m.kind === 'ts-name') {
        tsName++;
        if (firstTsName === null) firstTsName = m.ts;
      } else if (m.kind === 'name-ts') nameTs++;
      else if (m.kind === 'live-header') live++;
      else bareTs++;
      continue;
    }
    if (nameColon(l.text)) colon++;
  }
  const n = sample.length;
  const meet = (bareTs > 0 && colon > 0) || (attendees && colon > 0) ? colon + bareTs + (attendees ? 1 : 0) : 0;
  // `[hh:mm:ss] Name:` with a wall-clock first stamp (an hour or later) is a Zoom live-caption save.
  const tsSec = firstTsName ? parseTimestamp(firstTsName) : null;
  const tsIsLive = firstTsName !== null && firstTsName.split(':').length === 3 && tsSec !== null && tsSec >= 3600;
  const scores: [TranscriptFormat, number][] = [
    ['meet', meet],
    [tsIsLive ? 'zoom-live' : 'timestamp-name', tsName],
    ['zoom-live', live],
    ['name-timestamp', nameTs],
    ['name-colon', colon],
  ];
  let best: TranscriptFormat = 'plain';
  let bestScore = 0;
  for (const [f, s] of scores) {
    if (s > bestScore) {
      best = f;
      bestScore = s;
    }
  }
  return bestScore / n >= 0.3 ? best : 'plain';
}

// ---------- turn assembly ----------

function endsSentence(text: string): boolean {
  let i = text.length - 1;
  while (i >= 0 && (text[i] === '"' || text[i] === "'" || text[i] === ')' || text[i] === ']' || text[i] === '’' || text[i] === '”')) i--;
  return i >= 0 && (text[i] === '.' || text[i] === '!' || text[i] === '?' || text[i] === '…');
}

function pickJoiner(entries: Entry[]): string {
  if (entries.length === 0) return ' ';
  let punct = 0;
  for (const e of entries) if (endsSentence(e.piece.text)) punct++;
  return punct / entries.length < 0.2 ? '\n' : ' ';
}

function buildTurns(entries: Entry[]): Turn[] {
  const joiner = pickJoiner(entries);
  const turns: Turn[] = [];
  let cur: { speaker: string | null; startSec: number | null; parts: string[]; runs: OffsetRun[]; len: number; offset: number } | null = null;
  const flush = () => {
    if (cur && cur.len > 0 && cur.runs.length > 0) {
      turns.push({ speaker: cur.speaker, text: cur.parts.join(''), startSec: cur.startSec, offset: cur.runs[0].rawStart, runs: cur.runs });
    }
    cur = null;
  };
  for (const e of entries) {
    if (e.piece.text.length === 0) continue;
    if (!cur || cur.speaker !== e.speaker) {
      flush();
      cur = { speaker: e.speaker, startSec: e.startSec, parts: [], runs: [], len: 0, offset: e.piece.start };
    }
    const c: { parts: string[]; runs: OffsetRun[]; len: number; startSec: number | null } = cur;
    if (c.len > 0) {
      c.parts.push(joiner);
      c.len += joiner.length;
    }
    if (c.startSec === null) c.startSec = e.startSec;
    for (const r of e.piece.runs) c.runs.push({ textStart: r.textStart + c.len, rawStart: r.rawStart, length: r.length });
    c.parts.push(e.piece.text);
    c.len += e.piece.text.length;
  }
  flush();
  return turns;
}

// ---------- cue formats (vtt, srt, vtt-like) ----------

const CUE_ID_RE = /^\s*(?:\d+|[0-9a-f]{8}-[0-9a-f-]{4,60}(?:\/[\d-]{1,20})?|[\w-]{1,60}\/\d{1,10}-\d{1,10})\s*$/i;
const VOICE_RE = /^\s*<v[^\s>]{0,60}\s([^>]{1,80})>/;
const BLOCK_SKIP_RE = /^\s*(?:NOTE|STYLE|REGION)(?:\s|$)/;

function cueSpeaker(p: Piece, format: TranscriptFormat): { speaker: string | null; piece: Piece; labelled: boolean } {
  const voice = VOICE_RE.exec(p.text.slice(0, 160));
  if (voice) {
    const name = voice[1].trim();
    return { speaker: name.length > 0 ? name : null, piece: trimPiece(cleanCueText(sliceFrom(p, voice[0].length))), labelled: true };
  }
  const cleaned = trimPiece(cleanCueText(p));
  const numeric = /^(\d{1,3}):\s/.exec(cleaned.text.slice(0, 8));
  if (numeric) return { speaker: null, piece: sliceFrom(cleaned, numeric[0].length), labelled: true };
  const bracket = /^\[([^\]]{1,40})\]\s+/.exec(cleaned.text.slice(0, 48));
  if (bracket && isSpeakerLabel(bracket[1].trim())) {
    return { speaker: bracket[1].trim(), piece: sliceFrom(cleaned, bracket[0].length), labelled: true };
  }
  const nc = nameColon(cleaned.text);
  if (nc) return { speaker: nc.label, piece: sliceFrom(cleaned, nc.rest), labelled: true };
  if (format === 'srt' && /^-\s/.test(cleaned.text)) return { speaker: null, piece: sliceFrom(cleaned, 2), labelled: true };
  return { speaker: null, piece: cleaned, labelled: false };
}

function words(text: string): { w: string; end: number }[] {
  const out: { w: string; end: number }[] = [];
  const re = /\S+/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    out.push({ w: m[0].toLowerCase().replace(/[^\p{L}\p{N}']/gu, ''), end: m.index + m[0].length });
  }
  return out;
}

/** Drop the prefix of `cur` that repeats the tail of `prev` (rolling captions). */
function dropOverlap(prev: string, cur: Piece): Piece {
  const pw = words(prev.slice(-400)).slice(-30);
  const cw = words(cur.text.slice(0, 400)).slice(0, 30);
  const max = Math.min(pw.length, cw.length);
  for (let n = max; n >= 2; n--) {
    let ok = true;
    for (let k = 0; k < n; k++) {
      if (pw[pw.length - n + k].w !== cw[k].w || cw[k].w === '') {
        ok = false;
        break;
      }
    }
    if (ok) return sliceFrom(cur, cw[n - 1].end);
  }
  return cur;
}

function parseCues(lines: Line[], format: TranscriptFormat): Entry[] {
  const entries: Entry[] = [];
  let i = 0;
  if (format === 'vtt') {
    // Header block: WEBVTT line plus any header metadata until the first blank line.
    while (i < lines.length && lines[i].text.trim() !== '') i++;
  }
  let blockStart = true;
  while (i < lines.length) {
    const t = lines[i].text;
    if (t.trim() === '') {
      blockStart = true;
      i++;
      continue;
    }
    if (blockStart && BLOCK_SKIP_RE.test(t) && !t.includes('-->')) {
      while (i < lines.length && lines[i].text.trim() !== '') i++;
      continue;
    }
    blockStart = false;
    const startSec = t.includes('-->') ? timingStart(t) : null;
    if (startSec === null) {
      i++; // cue id or stray text outside a cue
      continue;
    }
    i++;
    const payload: Line[] = [];
    while (i < lines.length && lines[i].text.trim() !== '') {
      const pt = lines[i].text;
      if (pt.includes('-->') && timingStart(pt) !== null) break;
      const next = lines[i + 1];
      if (next && next.text.includes('-->') && timingStart(next.text) !== null && CUE_ID_RE.test(pt)) {
        i++;
        continue;
      }
      payload.push(lines[i]);
      i++;
    }
    let lineSpeaker: string | null = null;
    let first = 0;
    if (format === 'vtt-like' && payload.length >= 2) {
      const cand = payload[0].text.trim();
      if (!cand.includes(':') && !endsSentence(cand) && !cand.endsWith(',') && isSpeakerLabel(cand)) {
        lineSpeaker = cand;
        first = 1;
      }
    }
    let current: Entry | null = null;
    for (let k = first; k < payload.length; k++) {
      const res = cueSpeaker(linePiece(payload[k]), format);
      if (res.piece.text.length === 0) continue;
      const speaker = lineSpeaker ?? res.speaker;
      if (current && !res.labelled) {
        current.piece = joinPieces(current.piece, res.piece, ' ');
        continue;
      }
      current = { speaker, startSec, piece: res.piece };
      entries.push(current);
    }
  }
  // Rolling captions: strip repeated tails between consecutive same-speaker cues.
  for (let k = 1; k < entries.length; k++) {
    const a = entries[k - 1];
    const b = entries[k];
    if (a.speaker === b.speaker) b.piece = dropOverlap(a.piece.text, b.piece);
  }
  return entries;
}

function joinPieces(a: Piece, b: Piece, joiner: string): Piece {
  const off = a.text.length + joiner.length;
  return {
    text: a.text + joiner + b.text,
    runs: [...a.runs, ...b.runs.map((r) => ({ textStart: r.textStart + off, rawStart: r.rawStart, length: r.length }))],
    start: a.start,
  };
}

// ---------- line formats ----------

function parseLineFormat(lines: Line[], format: TranscriptFormat): Entry[] {
  const entries: Entry[] = [];
  let speaker: string | null = null;
  let startSec: number | null = null;
  let pendingTs: number | null = null;
  let seenTurn = false;
  let firstWall: number | null = null;
  let lastWall: number | null = null;
  let dayShift = 0;
  const wall = (ts: string): number | null => {
    const s = parseTimestamp(ts);
    if (s === null) return null;
    if (lastWall !== null && s + dayShift < lastWall - 1) dayShift += 86400;
    const abs = s + dayShift;
    lastWall = abs;
    if (firstWall === null) firstWall = abs;
    return abs - firstWall;
  };
  const toSec = (ts: string) => (format === 'zoom-live' ? wall(ts) : parseTimestamp(ts));

  for (const line of lines) {
    const t = line.text;
    if (t.trim() === '') continue;
    if (OTTER_FOOTER_RE.test(t)) continue;
    const m = matchLine(t);
    if (format === 'meet') {
      if (ATTENDEES_RE.test(t)) continue;
      if (m && m.kind === 'bare-ts') {
        pendingTs = parseTimestamp(m.ts);
        seenTurn = true;
        continue;
      }
      const nc = nameColon(t);
      if (nc) {
        seenTurn = true;
        speaker = nc.label;
        startSec = pendingTs;
        entries.push({ speaker, startSec, piece: sliceFrom(linePiece(line), nc.rest) });
        continue;
      }
      if (!seenTurn) continue; // title lines before the first turn
    } else if (m && (format === 'timestamp-name' || format === 'zoom-live') && m.kind === 'ts-name') {
      speaker = m.label;
      startSec = toSec(m.ts);
      entries.push({ speaker, startSec, piece: sliceFrom(linePiece(line), m.rest) });
      continue;
    } else if (m && format === 'zoom-live' && m.kind === 'live-header') {
      speaker = m.label;
      startSec = toSec(m.ts);
      continue;
    } else if (m && format === 'name-timestamp' && m.kind === 'name-ts') {
      speaker = m.label;
      startSec = parseTimestamp(m.ts);
      continue;
    } else if (format === 'name-colon') {
      const nc = nameColon(t);
      if (nc) {
        speaker = nc.label;
        entries.push({ speaker, startSec: null, piece: sliceFrom(linePiece(line), nc.rest) });
        continue;
      }
    }
    // Continuation line: belongs to the current speaker (merged into the same turn later).
    entries.push({ speaker, startSec, piece: trimPiece(linePiece(line)) });
  }
  return entries;
}

// ---------- public API ----------

export function ingest(input: string): { format: TranscriptFormat; turns: Turn[] } {
  if (input.trim().length === 0) return { format: 'plain', turns: [] };
  const format = detectFormat(input);
  const lines = splitLines(input);
  if (format === 'plain') {
    const turns: Turn[] = [];
    for (const line of lines) {
      if (OTTER_FOOTER_RE.test(line.text)) continue;
      const p = trimPiece(linePiece(line));
      if (p.text.length === 0) continue;
      turns.push({ speaker: null, text: p.text, startSec: null, offset: p.runs[0].rawStart, runs: p.runs });
    }
    return { format, turns };
  }
  const entries = format === 'vtt' || format === 'srt' || format === 'vtt-like' ? parseCues(lines, format) : parseLineFormat(lines, format);
  return { format, turns: buildTurns(entries) };
}

/** Map an index in turn.text to a raw input index. Indices outside any run clamp to the nearest preceding run end. */
export function toRaw(turn: Turn, textIndex: number): number {
  const runs = turn.runs;
  if (runs.length === 0) return turn.offset;
  if (textIndex <= runs[0].textStart) return runs[0].rawStart;
  let lo = 0;
  let hi = runs.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (runs[mid].textStart <= textIndex) lo = mid;
    else hi = mid - 1;
  }
  const r = runs[lo];
  const d = textIndex - r.textStart;
  return d < r.length ? r.rawStart + d : r.rawStart + r.length;
}
