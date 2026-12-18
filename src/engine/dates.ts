// Relative due-date parser (D-05, D-23). Self-contained: no imports from other engine files.
// All calendar math runs on {y, m, d} integers through Date.UTC so results never depend on
// the machine time zone. Only todayIso() reads local calendar fields (the user's "today").
// Matching is a single linear tokenization followed by token-array lookups (no backtracking
// regex over the whole input), so long or adversarial input stays linear (T-01-05).

export type Ymd = { y: number; m: number; d: number }; // m 1..12
export type DateLocale = 'en-US' | 'en-GB';
export type DueMatch = { iso: string; phraseStart: number; phraseEnd: number; confidence: number; phrase: string };

const DAY_MS = 86_400_000;

// ---------------------------------------------------------------------------
// Civil-date helpers

const toUtc = (a: Ymd): number => Date.UTC(a.y, a.m - 1, a.d);

function fromUtc(t: number): Ymd {
  const x = new Date(t);
  return { y: x.getUTCFullYear(), m: x.getUTCMonth() + 1, d: x.getUTCDate() };
}

export function lastDayOfMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

function makeYmd(y: number, m: number, d: number): Ymd | null {
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return null;
  if (y < 1000 || y > 9999 || m < 1 || m > 12 || d < 1) return null;
  if (d > lastDayOfMonth(y, m)) return null;
  return { y, m, d };
}

export function parseIsoDate(s: string): Ymd | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return null;
  return makeYmd(Number(m[1]), Number(m[2]), Number(m[3]));
}

export function formatIso(d: Ymd): string {
  return `${d.y}-${String(d.m).padStart(2, '0')}-${String(d.d).padStart(2, '0')}`;
}

export function addDays(d: Ymd, n: number): Ymd {
  return fromUtc(toUtc(d) + n * DAY_MS);
}

export function weekday(d: Ymd): number {
  return new Date(toUtc(d)).getUTCDay();
}

export function todayIso(now: Date = new Date()): string {
  return formatIso({ y: now.getFullYear(), m: now.getMonth() + 1, d: now.getDate() });
}

function addMonthsClamped(a: Ymd, n: number): Ymd {
  const total = a.y * 12 + (a.m - 1) + n;
  const y = Math.floor(total / 12);
  const m = (total % 12) + 1;
  return { y, m, d: Math.min(a.d, lastDayOfMonth(y, m)) };
}

const mondayOf = (a: Ymd): Ymd => addDays(a, -((weekday(a) + 6) % 7));
const endOfMonth = (y: number, m: number): Ymd => ({ y, m, d: lastDayOfMonth(y, m) });
const quarterOf = (a: Ymd): number => Math.floor((a.m - 1) / 3) + 1;
const endOfQuarter = (y: number, q: number): Ymd => endOfMonth(y, q * 3);

function endOfWeek(M: Ymd): Ymd {
  const wd = weekday(M);
  if (wd === 6) return addDays(M, 6);
  if (wd === 0) return addDays(M, 5);
  return addDays(mondayOf(M), 4);
}

// ---------------------------------------------------------------------------
// Vocabulary

const WEEKDAY: Record<string, number> = {
  sunday: 0, sun: 0,
  monday: 1, mon: 1,
  tuesday: 2, tue: 2, tues: 2,
  wednesday: 3, wed: 3, weds: 3,
  thursday: 4, thu: 4, thur: 4, thurs: 4,
  friday: 5, fri: 5,
  saturday: 6, sat: 6,
};
// Short forms that are also common English words must be capitalised to count.
const AMBIGUOUS_SHORT = new Set(['sun', 'sat', 'wed', 'mon']);

const MONTH: Record<string, number> = {
  january: 1, jan: 1,
  february: 2, feb: 2,
  march: 3, mar: 3,
  april: 4, apr: 4,
  may: 5,
  june: 6, jun: 6,
  july: 7, jul: 7,
  august: 8, aug: 8,
  september: 9, sep: 9, sept: 9,
  october: 10, oct: 10,
  november: 11, nov: 11,
  december: 12, dec: 12,
};

const WORD_NUM: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6,
  seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
};

const TODAY = new Set(['today', 'tonight', 'tonite', 'eod', 'cob']);
const TOMORROW = new Set(['tomorrow', 'tmrw', 'tmr', 'tomorow', 'tommorow']);
const TIME_OF_DAY = new Set(['morning', 'afternoon', 'evening', 'night', 'eod', 'cob']);
const CUES = new Set(['by', 'before', 'due', 'until', 'till', 'on', 'for', 'this', 'next', 'in', 'within', 'at']);
const PAST_MARKERS = new Set(['last', 'since', 'past', 'previous', 'ago']);
const PAST_VERBS = new Set(['was', 'were', 'did', 'shipped', 'went', 'sent', 'had', 'met', 'launched', 'released', 'finished']);
const SLASH_BLOCK = new Set(['24/7', '24/365', '365/24', '50/50', '7/24']);
const FRACTION_UNITS = new Set([
  'of', 'cup', 'cups', 'mile', 'miles', 'km', 'kg', 'lb', 'lbs', 'inch', 'inches', 'hour', 'hours',
  'pound', 'pounds', 'teaspoon', 'tablespoon', 'percent', 'share', 'stake',
]);

// ---------------------------------------------------------------------------
// Tokenizer: one pass, linear. Separators inside a token must be followed by a letter or digit,
// so "Jan." yields "Jan" while "1/5/2027", "2027-01-05", "10:30" and "Priya's" stay whole.

type Tok = { raw: string; lo: string; start: number; end: number };
const TOKEN_RE = /[\p{L}\p{N}]+(?:[/:.\-'’][\p{L}\p{N}]+)*%?/gu;

function tokenize(text: string): Tok[] {
  const out: Tok[] = [];
  TOKEN_RE.lastIndex = 0;
  for (let m = TOKEN_RE.exec(text); m; m = TOKEN_RE.exec(text)) {
    out.push({ raw: m[0], lo: m[0].toLowerCase(), start: m.index, end: m.index + m[0].length });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Matcher

type Ctx = { text: string; toks: Tok[]; M: Ymd; locale: DateLocale };
type Core = {
  end: number; // exclusive token index
  ymd: Ymd | null; // null = recognised but invalid (e.g. Feb 29 in a non-leap year)
  conf: number;
  anywhere: boolean; // accepted without a cue or sentence-final position
  dated: boolean; // weekday/calendar phrase: apply past-tense guards
  allowThe: boolean; // may be preceded by "the"
};

const lo = (c: Ctx, i: number): string => (i >= 0 && i < c.toks.length ? c.toks[i].lo : '');
const gap = (c: Ctx, i: number): string => c.text.slice(c.toks[i - 1].end, c.toks[i].start);
const GAP_WS = /^[ \t]+$/;
const wsGap = (c: Ctx, i: number): boolean => i > 0 && i < c.toks.length && GAP_WS.test(gap(c, i));
const CLAUSE_BREAK = /[.!?;\n]/;
const FINAL_GAP = /[.!?;,:\n)]/;

function core(ymd: Ymd | null, end: number, conf: number, opts: Partial<Pick<Core, 'anywhere' | 'dated' | 'allowThe'>> = {}): Core {
  return { end, ymd, conf, anywhere: opts.anywhere ?? false, dated: opts.dated ?? false, allowThe: opts.allowThe ?? false };
}

function weekdayToken(c: Ctx, i: number): number | null {
  const t = c.toks[i];
  if (!t) return null;
  const key = t.lo.endsWith('.') ? t.lo.slice(0, -1) : t.lo;
  const wd = WEEKDAY[key];
  if (wd === undefined) return null;
  if (AMBIGUOUS_SHORT.has(key) && !/^\p{Lu}/u.test(t.raw)) return null;
  return wd;
}

/** Consume an optional time-of-day suffix after a weekday ("Friday afternoon", "Friday end of day"). */
function weekdaySuffixEnd(c: Ctx, j: number): number {
  if (wsGap(c, j) && TIME_OF_DAY.has(lo(c, j))) return j + 1;
  if (wsGap(c, j) && lo(c, j) === 'end' && wsGap(c, j + 1) && lo(c, j + 1) === 'of' && wsGap(c, j + 2)) {
    if (lo(c, j + 2) === 'day') return j + 3;
    if (lo(c, j + 2) === 'the' && wsGap(c, j + 3) && lo(c, j + 3) === 'day') return j + 4;
  }
  return j;
}

function bareWeekday(M: Ymd, target: number): { ymd: Ymd; conf: number } {
  const diff = (target - weekday(M) + 7) % 7 || 7;
  return { ymd: addDays(M, diff), conf: diff === 7 ? 0.6 : 0.8 };
}

function thisWeekday(M: Ymd, target: number): Ymd {
  const cand = addDays(mondayOf(M), (target + 6) % 7);
  const delta = toUtc(cand) - toUtc(M);
  if (delta === 0) return M;
  if (delta < 0) return bareWeekday(M, target).ymd;
  return cand;
}

const nextWeekday = (M: Ymd, target: number): Ymd => addDays(mondayOf(M), 7 + ((target + 6) % 7));

/** Month/day with optional year. Roll to next year when more than 7 days before M. */
function monthDay(M: Ymd, month: number, day: number, year: number | null): { ymd: Ymd | null; conf: number } {
  if (year !== null) return { ymd: makeYmd(year, month, day), conf: 0.95 };
  const cand = makeYmd(M.y, month, day);
  if (!cand) return { ymd: null, conf: 0.9 };
  if (toUtc(cand) < toUtc(M) - 7 * DAY_MS) return { ymd: makeYmd(M.y + 1, month, day), conf: 0.9 };
  return { ymd: cand, conf: 0.9 };
}

const DAY_NUM_RE = /^(\d{1,2})(st|nd|rd|th)?$/;
const ORDINAL_RE = /^(\d{1,2})(st|nd|rd|th)$/;
const YEAR_RE = /^(19|20)\d{2}$/;
const SLASH_RE = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?$/;
const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;
const QUARTER_RE = /^q([1-4])$/;

function dayNumber(c: Ctx, i: number): number | null {
  const m = DAY_NUM_RE.exec(lo(c, i));
  if (!m) return null;
  const d = Number(m[1]);
  return d >= 1 && d <= 31 ? d : null;
}

function monthToken(c: Ctx, i: number): number | null {
  const m = MONTH[lo(c, i)];
  return m === undefined ? null : m;
}

/** Optional trailing year: "Jan 5, 2027" / "5 Jan 2027". Returns [year, nextIndex]. */
function trailingYear(c: Ctx, j: number): [number | null, number] {
  if (j < c.toks.length && /^,?[ \t]+$/.test(gap(c, j)) && YEAR_RE.test(lo(c, j))) return [Number(lo(c, j)), j + 1];
  return [null, j];
}

function quantity(c: Ctx, j: number): { n: number; next: number; conf: number } | null {
  const w = lo(c, j);
  let k = j;
  if (w === 'a' && lo(c, j + 1) === 'couple' && wsGap(c, j + 1)) k = j + 1;
  if (w === 'a' && lo(c, j + 1) === 'few' && wsGap(c, j + 1)) return { n: 3, next: j + 2, conf: 0.5 };
  if (lo(c, k) === 'couple') {
    let next = k + 1;
    if (lo(c, next) === 'of' && wsGap(c, next)) next++;
    return { n: 2, next, conf: 0.7 };
  }
  if (w === 'few') return { n: 3, next: j + 1, conf: 0.5 };
  if (/^\d{1,3}$/.test(w)) {
    const n = Number(w);
    return n >= 1 && n <= 365 ? { n, next: j + 1, conf: 0.9 } : null;
  }
  const n = WORD_NUM[w];
  return n === undefined ? null : { n, next: j + 1, conf: 0.9 };
}

function matchNoThe(c: Ctx, i: number): Core | null {
  const { M, toks } = c;
  const w = toks[i].lo;

  // ISO date: exact, anywhere.
  if (ISO_RE.test(w)) {
    const ymd = parseIsoDate(w);
    return core(ymd, i + 1, 0.99, { anywhere: true });
  }

  if (TODAY.has(w)) return core(M, weekdaySuffixEnd(c, i + 1), 0.95, { anywhere: true });
  if (TOMORROW.has(w)) return core(addDays(M, 1), weekdaySuffixEnd(c, i + 1), 0.95, { anywhere: true });
  if (w === 'eow') return core(endOfWeek(M), i + 1, 0.85, { anywhere: true });
  if (w === 'eom') return core(endOfMonth(M.y, M.m), i + 1, 0.9, { anywhere: true });
  if (w === 'eoq') return core(endOfQuarter(M.y, quarterOf(M)), i + 1, 0.85, { anywhere: true });
  if (w === 'eoy') return core(endOfMonth(M.y, 12), i + 1, 0.85, { anywhere: true });

  if (w === 'day' && lo(c, i + 1) === 'after' && wsGap(c, i + 1) && TOMORROW.has(lo(c, i + 2)) && wsGap(c, i + 2)) {
    return core(addDays(M, 2), i + 3, 0.95, { anywhere: true, allowThe: true });
  }

  // end of day / week / month / quarter / year (optionally "the", "this", "next"); close of business
  if ((w === 'end' || w === 'close') && lo(c, i + 1) === 'of' && wsGap(c, i + 1)) {
    let j = i + 2;
    if (lo(c, j) === 'the' && wsGap(c, j)) j++;
    let next = false;
    if ((lo(c, j) === 'this' || lo(c, j) === 'next') && wsGap(c, j)) {
      next = lo(c, j) === 'next';
      j++;
    }
    if (!wsGap(c, j)) return null;
    const unit = lo(c, j);
    const end = j + 1;
    const o = { anywhere: true, allowThe: true };
    if ((unit === 'day' || unit === 'business') && !next) return core(M, end, 0.95, o);
    if (w === 'close') return null;
    if (unit === 'week') return core(next ? addDays(mondayOf(M), 11) : endOfWeek(M), end, 0.85, o);
    if (unit === 'month') {
      const base = next ? addMonthsClamped({ y: M.y, m: M.m, d: 1 }, 1) : M;
      return core(endOfMonth(base.y, base.m), end, 0.9, o);
    }
    if (unit === 'quarter') {
      const q = quarterOf(M) + (next ? 1 : 0);
      return core(q > 4 ? endOfQuarter(M.y + 1, 1) : endOfQuarter(M.y, q), end, 0.85, o);
    }
    if (unit === 'year') return core(endOfMonth(M.y + (next ? 1 : 0), 12), end, 0.85, o);
    return null;
  }

  // this / next + weekday | week
  if ((w === 'this' || w === 'next') && wsGap(c, i + 1)) {
    const wd = weekdayToken(c, i + 1);
    if (wd !== null) {
      const end = weekdaySuffixEnd(c, i + 2);
      return w === 'this'
        ? core(thisWeekday(M, wd), end, 0.8, { anywhere: true, dated: true })
        : core(nextWeekday(M, wd), end, 0.65, { anywhere: true, dated: true });
    }
    if (lo(c, i + 1) === 'week') {
      return w === 'this'
        ? core(endOfWeek(M), i + 2, 0.85, { anywhere: true })
        : core(addDays(mondayOf(M), 7), i + 2, 0.7, { anywhere: true });
    }
    return null;
  }

  // bare weekday
  {
    const wd = weekdayToken(c, i);
    if (wd !== null) {
      const r = bareWeekday(M, wd);
      return core(r.ymd, weekdaySuffixEnd(c, i + 1), r.conf, { dated: true });
    }
  }

  // in / within N days|weeks|months
  if ((w === 'in' || w === 'within') && wsGap(c, i + 1)) {
    const q = quantity(c, i + 1);
    if (!q || !wsGap(c, q.next)) return null;
    const unit = lo(c, q.next);
    let ymd: Ymd | null = null;
    if (unit === 'day' || unit === 'days') ymd = addDays(M, q.n);
    else if (unit === 'week' || unit === 'weeks') ymd = addDays(M, 7 * q.n);
    else if (unit === 'month' || unit === 'months') ymd = addMonthsClamped(M, q.n);
    if (!ymd) return null;
    const conf = w === 'within' ? Math.min(q.conf, 0.85) : q.conf;
    return core(ymd, q.next + 1, conf, { anywhere: true });
  }

  // ordinal: "5th of January", "5th Jan", "the 21st"
  {
    const m = ORDINAL_RE.exec(w);
    if (m) {
      const day = Number(m[1]);
      if (day < 1 || day > 31) return null;
      let j = i + 1;
      if (lo(c, j) === 'of' && wsGap(c, j) && wsGap(c, j + 1)) j++;
      const month = wsGap(c, j) ? monthToken(c, j) : null;
      if (month !== null) {
        const [year, end] = trailingYear(c, j + 1);
        const r = monthDay(M, month, day, year);
        return core(r.ymd, end, r.conf, { dated: true, allowThe: true });
      }
      // day of the current month, else next month (clamped to that month's last day)
      const base = day >= M.d ? { y: M.y, m: M.m } : addMonthsClamped({ y: M.y, m: M.m, d: 1 }, 1);
      const ymd = { y: base.y, m: base.m, d: Math.min(day, lastDayOfMonth(base.y, base.m)) };
      return core(ymd, i + 1, 0.8, { dated: true, allowThe: true });
    }
  }

  // day-first: "5 Jan [2027]"
  if (/^\d{1,2}$/.test(w) && wsGap(c, i + 1)) {
    const month = monthToken(c, i + 1);
    if (month !== null) {
      const day = Number(w);
      if (day < 1 || day > 31) return null;
      const [year, end] = trailingYear(c, i + 2);
      const r = monthDay(M, month, day, year);
      return core(r.ymd, end, r.conf, { dated: true });
    }
  }

  // month-first: "Jan 5", "Jan. 5", "January 5th, 2027"
  {
    const month = monthToken(c, i);
    if (month !== null && i + 1 < toks.length && /^\.?[ \t]+$/.test(gap(c, i + 1))) {
      const day = dayNumber(c, i + 1);
      if (day !== null) {
        const [year, end] = trailingYear(c, i + 2);
        const r = monthDay(M, month, day, year);
        return core(r.ymd, end, r.conf, { dated: true });
      }
    }
  }

  // slash dates
  {
    const m = SLASH_RE.exec(w);
    if (m) {
      if (SLASH_BLOCK.has(w)) return core(null, i + 1, 0);
      const prevChar = toks[i].start > 0 ? c.text[toks[i].start - 1] : '';
      if ('$#€£'.includes(prevChar) && prevChar !== '') return core(null, i + 1, 0);
      if (wsGap(c, i + 1) && FRACTION_UNITS.has(lo(c, i + 1))) return core(null, i + 1, 0);
      const a = Number(m[1]);
      const b = Number(m[2]);
      let month: number;
      let day: number;
      let conf = 0.75;
      if (a > 12 && b <= 12) {
        day = a;
        month = b;
        conf = 0.9;
      } else if (b > 12 && a <= 12) {
        month = a;
        day = b;
        conf = 0.9;
      } else if (c.locale === 'en-GB') {
        day = a;
        month = b;
      } else {
        month = a;
        day = b;
      }
      if (month < 1 || month > 12 || day < 1 || day > 31) return core(null, i + 1, 0);
      let year: number | null = null;
      if (m[3]) {
        year = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
        conf = 0.85;
      }
      const r = monthDay(M, month, day, year);
      return core(r.ymd, i + 1, year !== null ? conf : Math.min(conf, r.conf), { dated: true });
    }
  }

  // quarters: "Q1", "Q2 2027"
  {
    const m = QUARTER_RE.exec(w);
    if (m) {
      const q = Number(m[1]);
      if (wsGap(c, i + 1) && YEAR_RE.test(lo(c, i + 1))) return core(endOfQuarter(Number(lo(c, i + 1)), q), i + 2, 0.7);
      const y = q >= quarterOf(M) ? M.y : M.y + 1;
      return core(endOfQuarter(y, q), i + 1, 0.7);
    }
  }

  return null;
}

function matchAt(c: Ctx, i: number): Core | null {
  if (c.toks[i].lo === 'the' && wsGap(c, i + 1)) {
    const inner = matchNoThe(c, i + 1);
    if (inner && inner.allowThe) return inner;
    return null;
  }
  return matchNoThe(c, i);
}

/** Index of the first token of the cue in front of token i (or i when there is no cue). */
function cueStart(c: Ctx, i: number): number {
  const p = i - 1;
  if (p < 0 || !wsGap(c, i)) return i;
  const w = lo(c, p);
  if (w === 'than' && lo(c, p - 1) === 'later' && lo(c, p - 2) === 'no' && wsGap(c, p) && wsGap(c, p - 1)) return p - 2;
  if (w === 'of' && lo(c, p - 1) === 'ahead' && wsGap(c, p)) return p - 1;
  if (!CUES.has(w)) return i;
  if (w !== 'due' && lo(c, p - 1) === 'due' && wsGap(c, p)) return p - 1;
  return p;
}

function isFinal(c: Ctx, end: number): boolean {
  if (end >= c.toks.length) return true;
  return FINAL_GAP.test(gap(c, end));
}

function pastContext(c: Ctx, coreStart: number, start: number, end: number): boolean {
  if (PAST_MARKERS.has(lo(c, coreStart - 1)) || PAST_MARKERS.has(lo(c, start - 1))) return true;
  if (end < c.toks.length && lo(c, end) === 'ago') return true;
  for (let k = start - 1; k >= Math.max(0, start - 4); k--) {
    if (CLAUSE_BREAK.test(gap(c, k + 1))) break;
    if (PAST_VERBS.has(lo(c, k))) return true;
  }
  return false;
}

export function findAllDues(text: string, meetingDate: string, locale: DateLocale = 'en-US'): DueMatch[] {
  const M = parseIsoDate(meetingDate);
  if (!M || typeof text !== 'string' || !text) return [];
  const c: Ctx = { text, toks: tokenize(text), M, locale };
  const out: DueMatch[] = [];
  let lastEnd = 0;
  for (let i = 0; i < c.toks.length; ) {
    const m = matchAt(c, i);
    if (!m) {
      i++;
      continue;
    }
    const start = Math.max(cueStart(c, i), lastEnd);
    const hasCue = start < i;
    const ok =
      m.ymd !== null &&
      (m.anywhere || hasCue || isFinal(c, m.end)) &&
      !(m.dated && pastContext(c, i, start, m.end));
    if (ok && m.ymd) {
      const phraseStart = c.toks[start].start;
      const phraseEnd = c.toks[m.end - 1].end;
      out.push({ iso: formatIso(m.ymd), phraseStart, phraseEnd, confidence: m.conf, phrase: text.slice(phraseStart, phraseEnd) });
      lastEnd = m.end;
    }
    i = Math.max(m.end, i + 1);
  }
  return out;
}

export function findDue(text: string, meetingDate: string, locale: DateLocale = 'en-US'): DueMatch | null {
  let best: DueMatch | null = null;
  for (const m of findAllDues(text, meetingDate, locale)) if (!best || m.confidence >= best.confidence) best = m;
  return best;
}
