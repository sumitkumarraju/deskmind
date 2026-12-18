// Roster matching and owner resolution (D-06). Self-contained: no imports from other engine files.
// Ambiguous matches return null rather than guessing (T-01-07). Fuzzy matching only runs on names
// of 4+ characters and the edit distance exits early on large length differences (T-01-06).

export type NameMention = { name: string; raw: string; start: number; end: number; mention: boolean };
export type OwnerSourceKind = 'explicit' | 'pronoun' | 'mention' | null;
export type OwnerContext = {
  speaker: string | null;
  previousSpeaker: string | null;
  previousTurnText: string | null;
  speakerCount: number;
  roster: readonly string[];
};
export type OwnerResult = { owner: string | null; source: OwnerSourceKind; confidence: number };

const NO_OWNER: OwnerResult = { owner: null, source: null, confidence: 0 };

// ---------------------------------------------------------------------------
// Normalization and similarity

const isLetter = (ch: string): boolean => /\p{L}/u.test(ch);

function trimNonLetters(s: string): string {
  let a = 0;
  let b = s.length;
  while (a < b && !isLetter(s[a])) a++;
  while (b > a && !isLetter(s[b - 1])) b--;
  return s.slice(a, b);
}

export function normalizeName(s: string): string {
  let t = s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().trim();
  t = t.replace(/^@+/, '');
  t = t.replace(/['’]s$/, '').replace(/s['’]$/, 's');
  t = trimNonLetters(t);
  return t.replace(/\s+/g, ' ');
}

export function jaroWinkler(a: string, b: string): number {
  if (a === b) return 1;
  const la = a.length;
  const lb = b.length;
  if (!la || !lb) return 0;
  const win = Math.max(0, (Math.max(la, lb) >> 1) - 1);
  const ma = new Uint8Array(la);
  const mb = new Uint8Array(lb);
  let m = 0;
  for (let i = 0; i < la; i++) {
    const hi = Math.min(lb, i + win + 1);
    for (let j = Math.max(0, i - win); j < hi; j++) {
      if (!mb[j] && a[i] === b[j]) {
        ma[i] = mb[j] = 1;
        m++;
        break;
      }
    }
  }
  if (!m) return 0;
  let t = 0;
  let k = 0;
  for (let i = 0; i < la; i++) {
    if (!ma[i]) continue;
    while (!mb[k]) k++;
    if (a[i] !== b[k]) t++;
    k++;
  }
  const jaro = (m / la + m / lb + (m - t / 2) / m) / 3;
  let p = 0;
  while (p < 4 && p < la && p < lb && a[p] === b[p]) p++;
  return jaro + p * 0.1 * (1 - jaro);
}

/** Optimal string alignment distance. Returns the length difference when it exceeds 2 (early exit). */
export function damerauLevenshtein(a: string, b: string): number {
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > 2) return Math.abs(la - lb);
  if (!la) return lb;
  if (!lb) return la;
  let prev2 = new Array<number>(lb + 1).fill(0);
  let prev = Array.from({ length: lb + 1 }, (_, j) => j);
  let cur = new Array<number>(lb + 1).fill(0);
  for (let i = 1; i <= la; i++) {
    cur[0] = i;
    for (let j = 1; j <= lb; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
      cur[j] = v;
    }
    [prev2, prev, cur] = [prev, cur, prev2];
  }
  return prev[lb];
}

// ---------------------------------------------------------------------------
// Roster preparation

type Entry = { display: string; full: string; first: string; last: string | null };

const NICK_GROUPS: readonly (readonly string[])[] = [
  ['alex', 'alexander', 'alexandra'],
  ['bob', 'bobby', 'rob', 'robbie', 'robert'],
  ['liz', 'beth', 'elizabeth'],
  ['kate', 'katie', 'katherine', 'kathryn'],
  ['mike', 'michael'],
  ['tom', 'tommy', 'thomas', 'tomas'],
  ['jim', 'jimmy', 'james'],
  ['dan', 'danny', 'daniel'],
  ['sam', 'sammy', 'samuel', 'samantha'],
  ['chris', 'christopher', 'christina'],
  ['nick', 'nicholas'],
  ['matt', 'matthew'],
  ['ben', 'benjamin'],
  ['jen', 'jenny', 'jennifer'],
  ['dave', 'david'],
  ['joe', 'joey', 'joseph', 'jose'],
  ['will', 'bill', 'billy', 'william'],
  ['andy', 'andrew'],
  ['tony', 'anthony'],
  ['steve', 'steven', 'stephen'],
  ['pat', 'patrick', 'patricia'],
  ['abby', 'abigail'],
  ['meg', 'megan', 'margaret'],
  ['nate', 'nathan'],
];
const NICKS = new Map<string, Set<string>>();
for (const g of NICK_GROUPS) {
  for (const n of g) {
    const set = NICKS.get(n) ?? new Set<string>();
    for (const x of g) if (x !== n) set.add(x);
    NICKS.set(n, set);
  }
}

const rosterCache = new Map<string, Entry[]>();

function prepare(roster: readonly string[]): Entry[] {
  const key = roster.join('\u0001');
  const hit = rosterCache.get(key);
  if (hit) return hit;
  const entries: Entry[] = [];
  for (const display of roster) {
    if (typeof display !== 'string') continue;
    const full = normalizeName(display);
    if (!full) continue;
    const parts = full.split(' ');
    entries.push({ display, full, first: parts[0], last: parts.length > 1 ? parts[parts.length - 1] : null });
  }
  if (rosterCache.size >= 16) rosterCache.delete(rosterCache.keys().next().value as string);
  rosterCache.set(key, entries);
  return entries;
}

/** undefined = no candidate at this stage; null = ambiguous (stop); string = unique match. */
function unique(entries: Entry[], pred: (e: Entry) => boolean): string | null | undefined {
  let found: string | undefined;
  for (const e of entries) {
    if (!pred(e)) continue;
    if (found !== undefined && found !== e.display) return null;
    found = e.display;
  }
  return found;
}

function matchNormalized(q: string, entries: Entry[], allowFuzzy: boolean): string | null {
  if (!q || !entries.length) return null;
  const stages: ((e: Entry) => boolean)[] = [(e) => e.full === q];
  const single = !q.includes(' ');
  if (single) {
    stages.push((e) => e.first === q, (e) => e.last === q);
    const nick = NICKS.get(q);
    if (nick && allowFuzzy) stages.push((e) => nick.has(e.first));
  }
  for (const s of stages) {
    const r = unique(entries, s);
    if (r !== undefined) return r;
  }
  if (!allowFuzzy || q.length <= 3) return null;

  let best: string | null = null;
  let bestScore = 0;
  let tie = false;
  for (const e of entries) {
    const target = single ? e.first : e.full;
    if (target.length <= 3) continue;
    const jw = jaroWinkler(q, target);
    const dlOk = single && q.length <= 6 && target.length >= 4 && target.length <= 6 && damerauLevenshtein(q, target) <= 1;
    const pass = single ? jw >= 0.9 || dlOk : jw >= 0.92;
    if (!pass) continue;
    if (best !== null && best !== e.display && Math.abs(jw - bestScore) < 0.005) tie = true;
    if (jw > bestScore + 0.005 || best === null) {
      best = e.display;
      bestScore = jw;
      tie = false;
    }
  }
  return tie ? null : best;
}

export function matchRoster(name: string, roster: readonly string[]): string | null {
  if (typeof name !== 'string' || !roster?.length) return null;
  return matchNormalized(normalizeName(name.slice(0, 200)), prepare(roster), true);
}

const EMAIL_RE = /^[^@\s]+@[^@\s]+$/;

export function matchSpeaker(label: string, roster: readonly string[]): string {
  const raw = String(label ?? '').slice(0, 200).trim().replace(/\s+/g, ' ');
  if (!raw || /^(unknown speaker|speaker)\b/i.test(raw)) return raw;
  let s = raw.replace(/\([^)]*\)/g, ' ').replace(/\[[^\]]*\]/g, ' ');
  if (EMAIL_RE.test(s.trim())) s = s.trim().split('@')[0].replace(/[._\-+]+/g, ' ');
  s = s.replace(/\b(guest|external)\b/gi, ' ').replace(/\s+/g, ' ').trim();
  if (!s) return raw;
  return matchRoster(s, roster) ?? s;
}

// ---------------------------------------------------------------------------
// Name finding

const STOP = new Set([
  'i', 'we', 'you', 'they', 'he', 'she', 'it', 'me', 'us', 'them', 'my', 'our', 'your', 'their', 'his', 'her', 'its',
  'the', 'a', 'an', 'this', 'that', 'these', 'those', 'can', 'could', 'would', 'should', 'shall', 'must', 'might',
  'please', 'let', 'lets', 'and', 'but', 'so', 'or', 'ok', 'okay', 'yes', 'no', 'also', 'then', 'who', 'what', 'when',
  'where', 'why', 'how', 'which', 'hi', 'hey', 'hello', 'thanks', 'thank', 'team', 'everyone', 'everybody', 'someone',
  'somebody', 'anyone', 'anybody', 'nobody', 'all', 'everything', 'something', 'anything', 'nothing', 'action', 'item',
  'todo', 'note', 'notes', 'decision', 'agreed', 'update', 'fyi', 'summary', 'agenda', 'status', 'next', 'last',
  'question', 'answer', 'context', 'background', 'blocker', 'risk', 'issue', 're', 'if', 'do', 'did', 'does', 'is', 'are',
  'was', 'were', 'great', 'sure', 'right', 'well', 'just', 'maybe', 'there', 'here', 'now', 'today', 'tomorrow',
  'tonight', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday', 'january', 'february',
  'march', 'july', 'september', 'october', 'november', 'december', 'mr', 'ms', 'mrs', 'dr', 'still', 'after', 'before',
  'once', 'one', 'not', 'yeah', 'yep', 'nope', 'cool', 'good', 'nice', 'sorry', 'actually', 'basically', 'first',
  'finally', 'otherwise', 'meanwhile', 'however', 'though', 'although', 'because', 'since', 'until', 'while',
]);

// Roster names that are also English words: count only when capitalised and used like a name.
const ENGLISH_NAMES = new Set([
  'will', 'may', 'june', 'april', 'august', 'mark', 'bill', 'grace', 'hope', 'sue', 'pat', 'rob', 'jack', 'art',
  'joy', 'faith', 'rose', 'dawn', 'summer', 'chase', 'drew', 'frank', 'gene', 'guy', 'ray', 'page', 'lane', 'case',
]);

const MODALS = new Set(['will', 'can', 'could', 'should', 'would', 'must', 'shall', 'might', 'may', 'needs', 'need', 'has', 'have', 'is', 'to']);

const BASE_VERBS = new Set([
  'send', 'fix', 'do', 'be', 'have', 'make', 'take', 'get', 'go', 'see', 'check', 'review', 'book', 'update', 'write',
  'draft', 'share', 'ship', 'schedule', 'call', 'email', 'ping', 'ask', 'tell', 'look', 'find', 'help', 'run', 'test',
  'try', 'set', 'put', 'give', 'follow', 'prepare', 'finish', 'start', 'create', 'add', 'remove', 'plan', 'handle',
  'own', 'lead', 'meet', 'talk', 'reach', 'sync', 'confirm', 'approve', 'merge', 'deploy', 'build', 'design', 'read',
  'sign', 'file', 'pay', 'order', 'buy', 'move', 'change', 'clean', 'close', 'open', 'reply', 'respond', 'join',
  'attend', 'host', 'present', 'record', 'track', 'push', 'pull', 'post', 'upload', 'investigate', 'figure', 'sort',
  'organize', 'coordinate', 'contact', 'invite', 'cancel', 'keep', 'let', 'say', 'know', 'think', 'come', 'bring',
  'show', 'work', 'use', 'mark', 'note', 'drop', 'grab', 'loop', 'circle', 'block', 'unblock', 'escalate', 'ensure',
]);
const VERB_OR_PREP_BEFORE = new Set([
  ...BASE_VERBS, 'with', 'to', 'for', 'from', 'by', 'and', 'or', 'ask', 'asked', 'tell', 'told', 'thanks', 'cc', 'ping',
  'pinged', 'about', 'of', 'at', 'via', 'than', 'like', 'will', 'can', 'should', 'would', 'could', 'must',
]);
const BLOCKS_NAME_AFTER = new Set(['you', 'we', 'i', 'they', 'he', 'she', 'it', 'there', 'this', 'that', 'the', 'a', 'an', 'as', 'up', 'down', 'out', 'off']);

type WTok = { raw: string; start: number; end: number };
const WORD_RE = /@?[\p{L}][\p{L}\p{M}'’\-]*/gu;

function words(text: string): WTok[] {
  const out: WTok[] = [];
  WORD_RE.lastIndex = 0;
  for (let m = WORD_RE.exec(text); m; m = WORD_RE.exec(text)) out.push({ raw: m[0], start: m.index, end: m.index + m[0].length });
  return out;
}

/** "Tomas'll" -> ["Tomas", true]; "Priya's" stays (normalizeName strips the possessive). */
function stripClitic(w: string): [string, boolean] {
  const m = /^(.*?)['’]ll$/u.exec(w);
  return m ? [m[1], true] : [w, false];
}

const isCap = (w: string): boolean => /^\p{Lu}/u.test(w);
const lower = (w: string): string => w.toLowerCase().replace(/’/g, "'");

function englishNameOk(text: string, toks: WTok[], i: number, clitic: boolean): boolean {
  const next = toks[i + 1];
  const gapAfter = next ? text.slice(toks[i].end, next.start) : '';
  if (clitic) return true;
  if (next && /^[ \t]+$/.test(gapAfter) && MODALS.has(lower(next.raw)) && !BASE_VERBS.has(lower(next.raw))) return true;
  const prev = toks[i - 1];
  if (prev && !/[.!?;\n]/.test(text.slice(prev.end, toks[i].start)) && VERB_OR_PREP_BEFORE.has(lower(prev.raw))) return true;
  if (!next || /[,:]/.test(gapAfter)) return true;
  const nw = lower(next.raw);
  return !(BASE_VERBS.has(nw) || BLOCKS_NAME_AFTER.has(nw));
}

type Found = NameMention & { tok: number; clitic: boolean };

function findNamesInternal(text: string, roster: readonly string[]): { toks: WTok[]; found: Found[] } {
  const toks = words(text);
  const found: Found[] = [];
  if (!roster?.length) return { toks, found };
  const entries = prepare(roster);
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    const mention = t.raw.startsWith('@');
    const [base, clitic] = stripClitic(mention ? t.raw.slice(1) : t.raw);
    const q = normalizeName(base);
    if (!q) continue;
    if (mention) {
      const m = matchNormalized(q, entries, true);
      if (m) found.push({ name: m, raw: t.raw, start: t.start, end: t.end, mention: true, tok: i, clitic });
      continue;
    }
    if (STOP.has(q)) continue;
    const cap = isCap(base);
    // full name across two tokens ("Marco Rossi")
    const nx = toks[i + 1];
    if (cap && nx && !clitic && text.slice(t.end, nx.start) === ' ' && isCap(nx.raw) && !nx.raw.startsWith('@')) {
      const [nb, nclitic] = stripClitic(nx.raw);
      const two = normalizeName(`${base} ${nb}`);
      const full = unique(entries, (e) => e.full === two);
      if (full) {
        found.push({ name: full, raw: text.slice(t.start, nx.end), start: t.start, end: nx.end, mention: false, tok: i + 1, clitic: nclitic });
        i++;
        continue;
      }
    }
    if (ENGLISH_NAMES.has(q) && (!cap || !englishNameOk(text, toks, i, clitic))) continue;
    const m = matchNormalized(q, entries, cap);
    if (m) found.push({ name: m, raw: t.raw, start: t.start, end: t.end, mention: false, tok: i, clitic });
  }
  return { toks, found };
}

export function findNames(text: string, roster: readonly string[]): NameMention[] {
  return findNamesInternal(String(text ?? ''), roster).found.map(({ name, raw, start, end, mention }) => ({ name, raw, start, end, mention }));
}

// ---------------------------------------------------------------------------
// Owner resolution

const MODAL_AFTER = /^(?:[ \t]+(?:will|can|could|should|must|shall|needs? to|has to|have to|is going to|is gonna|is to|to)\b|['’]s[ \t]+(?:going to|gonna)\b|[ \t]+(?:going to|gonna)\b)/i;
const VOCATIVE_AFTER = /^[ \t]*,|^[ \t]+(?:can|could|would|will)[ \t]+you\b/i;
const LIST_MARKER = /^[\s\-*•\d.)]*$/;
const REQUEST_YOU = /\b(?:can you|could you|would you|will you|you'll|you will|you should|you need to|you have to|please)\b/;
const GENERIC_YOU = /\b(?:you never|you know|if you|you can see|you always|when you|you'd think|you see)\b/;
const HEDGE = /\bi (?:think|guess|feel|believe|mean|suppose|reckon)\b/g;
// ASR transcripts drop apostrophes: "ill send it", "im going to" count as first person when a word follows.
const FIRST_PERSON = /(?<![\p{L}.'])i(?:'(?:ll|m|d|ve))?(?![\p{L}.'])|(?<![\p{L}'])(?:ill|im|ive)(?= [\p{L}])|\b(?:let me|my action|my task|my todo|on me|with me|to me)\b/u;
const TEAM = /\b(?:we|we'll|we're|we've|let's|lets|us|our|ours)\b/;
const LABEL_RE = /^\p{Lu}[\p{L}'’.\-]*(?: \p{Lu}[\p{L}'’.\-]*){0,2}$/u;

function resolvePerson(label: string | null, roster: readonly string[]): string | null {
  if (!label || !label.trim()) return null;
  return roster.length ? matchSpeaker(label, roster) : label.trim();
}

function capitalizedOwnerToken(raw: string): string | null {
  const [base] = stripClitic(raw);
  const clean = base.replace(/['’]s$/, '');
  if (!isCap(clean) || clean.startsWith('@')) return null;
  const q = normalizeName(clean);
  if (!q || STOP.has(q)) return null;
  return clean;
}

export function resolveOwner(clause: string, ctx: OwnerContext): OwnerResult {
  const text = String(clause ?? '');
  const roster = ctx.roster ?? [];
  const speaker = resolvePerson(ctx.speaker, roster);
  const prevSpeaker = resolvePerson(ctx.previousSpeaker, roster);
  const { toks, found } = findNamesInternal(text, roster);

  // 1. Label-style prefix: "Tomas: fix the crash"
  const colon = text.indexOf(':');
  if (colon > 0 && colon <= 40) {
    const label = text.slice(0, colon).trim().replace(/^[\-*•\d.)\s]+/, '');
    if (LABEL_RE.test(label) && !STOP.has(normalizeName(label.split(' ')[0]))) {
      const m = matchRoster(label, roster);
      return { owner: m ?? label, source: 'explicit', confidence: 0.95 };
    }
  }

  // 2. Explicit roster name as agent: at clause start, or directly before a modal/commit cue.
  for (const n of found) {
    if (n.mention) continue;
    const after = text.slice(n.end, n.end + 40);
    if (VOCATIVE_AFTER.test(after)) continue;
    const atStart = LIST_MARKER.test(text.slice(0, n.start));
    if (atStart || n.clitic || MODAL_AFTER.test(after)) return { owner: n.name, source: 'explicit', confidence: 0.95 };
  }

  // 2b. Unknown capitalized name directly before a modal ("Kim will send the deck").
  const named = new Set(found.map((f) => f.tok));
  for (let i = 0; i < toks.length; i++) {
    if (named.has(i)) continue;
    const t = toks[i];
    const [, clitic] = stripClitic(t.raw);
    const after = text.slice(t.end, t.end + 40);
    if (!clitic && (!MODAL_AFTER.test(after) || VOCATIVE_AFTER.test(after))) continue;
    const owner = capitalizedOwnerToken(t.raw);
    if (!owner) continue;
    if (roster.length && matchRoster(owner, roster)) continue; // roster name rejected above (e.g. modal "Will")
    return { owner, source: 'explicit', confidence: 0.95 };
  }

  // 3. @mention
  const mention = found.find((f) => f.mention);
  if (mention) return { owner: mention.name, source: 'mention', confidence: 0.9 };

  const lo = lower(text);

  // 4. Request "you": vocative name, two-party addressee, or previous questioner.
  if (REQUEST_YOU.test(lo) && !GENERIC_YOU.test(lo)) {
    const voc = found.find((f) => !f.mention && f.name !== speaker);
    if (voc) return { owner: voc.name, source: 'pronoun', confidence: 0.85 };
    const lead = /^\s*(\p{Lu}[\p{L}'’\-]*)\s*,/u.exec(text) ?? /,\s*(\p{Lu}[\p{L}'’\-]*)\s*[?.!]*\s*$/u.exec(text.slice(-60));
    const vocName = lead ? capitalizedOwnerToken(lead[1]) : null;
    if (vocName && vocName !== speaker) return { owner: vocName, source: 'pronoun', confidence: 0.85 };
    if (prevSpeaker && prevSpeaker !== speaker) {
      if (ctx.speakerCount === 2) return { owner: prevSpeaker, source: 'pronoun', confidence: 0.75 };
      const pt = (ctx.previousTurnText ?? '').trim();
      if (pt) {
        const asked = pt.endsWith('?');
        const first = speaker ? normalizeName(speaker.split(' ')[0]) : '';
        const namedSpeaker =
          speaker !== null &&
          (findNames(pt, roster).some((n) => n.name === speaker) ||
            (!roster.length && first.length > 1 && words(pt).some((w) => normalizeName(w.raw) === first)));
        if (asked || namedSpeaker) return { owner: prevSpeaker, source: 'pronoun', confidence: 0.6 };
      }
    }
    return NO_OWNER;
  }

  // 5. First person -> speaker; we/let's -> team (null).
  const noHedge = lo.replace(HEDGE, ' ');
  if (FIRST_PERSON.test(noHedge)) return speaker ? { owner: speaker, source: 'pronoun', confidence: 0.9 } : NO_OWNER;
  if (TEAM.test(lo)) return NO_OWNER;
  return NO_OWNER;
}
