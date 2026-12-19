// Calendar import (.ics from Google Calendar, Outlook, Apple Calendar). A small RFC 5545 reader,
// no dependency and no OAuth: the file never leaves the browser. Each VEVENT becomes a meeting
// note shell (title, date, attendees, agenda). Recurring events import only their next occurrence.
// Pure and React-free so node tests run it; time zones go through Intl.

export const MAX_EVENTS = 200;
const MAX_AGENDA = 4000;
const MAX_ATTENDEES = 40;
const MAX_STEPS = 20_000;
const DAY_MS = 86_400_000;

export type CalendarEvent = {
  uid: string;
  title: string;
  /** Start instant (ms). All-day events use local noon of their date so the local day never shifts. */
  startMs: number;
  endMs: number | null;
  allDay: boolean;
  /** Local calendar day of the start, YYYY-MM-DD (the literal date for all-day events). */
  date: string;
  attendees: string[];
  agenda: string;
  location: string;
  recurring: boolean;
};

export type CalendarParse = { events: CalendarEvent[]; truncated: boolean; skipped: number };

// ---------- lines, properties, text ----------

/** RFC 5545 3.1: a CRLF (or LF) followed by one space or tab continues the previous line. */
export function unfold(text: string): string[] {
  const raw = text.replace(/^\uFEFF/, '').split(/\r\n|\n|\r/);
  const out: string[] = [];
  for (const line of raw) {
    if ((line.startsWith(' ') || line.startsWith('\t')) && out.length > 0) out[out.length - 1] += line.slice(1);
    else out.push(line);
  }
  return out;
}

/** TEXT unescape: \n and \N are newlines, \, \; \\ are literal. */
export function unescapeText(v: string): string {
  return v.replace(/\\([nN,;\\])/g, (_, c: string) => (c === 'n' || c === 'N' ? '\n' : c));
}

type Prop = { name: string; params: Record<string, string>; value: string };

/** `NAME;P1=a;P2="b:c":value`. The value starts at the first colon outside quotes. */
export function parseProp(line: string): Prop | null {
  let inQ = false;
  let colon = -1;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') inQ = !inQ;
    else if (c === ':' && !inQ) {
      colon = i;
      break;
    }
  }
  if (colon <= 0) return null;
  const head = line.slice(0, colon);
  const value = line.slice(colon + 1);
  const parts: string[] = [];
  let cur = '';
  inQ = false;
  for (const c of head) {
    if (c === '"') inQ = !inQ;
    if (c === ';' && !inQ) {
      parts.push(cur);
      cur = '';
    } else cur += c;
  }
  parts.push(cur);
  const name = parts[0].trim().toUpperCase();
  if (!name) return null;
  const params: Record<string, string> = {};
  for (const p of parts.slice(1)) {
    const eq = p.indexOf('=');
    if (eq <= 0) continue;
    const k = p.slice(0, eq).trim().toUpperCase();
    if (k === '__PROTO__') continue;
    params[k] = p.slice(eq + 1).trim().replace(/^"(.*)"$/, '$1');
  }
  return { name, params, value };
}

// ---------- dates and time zones ----------

type Wall = { y: number; mo: number; d: number; h: number; mi: number; s: number };
type DateVal = { wall: Wall; allDay: boolean; zone: 'utc' | 'floating' | string };

// Outlook writes Windows zone names; Intl only knows IANA ones.
const WINDOWS_ZONES: Record<string, string> = {
  'pacific standard time': 'America/Los_Angeles',
  'mountain standard time': 'America/Denver',
  'central standard time': 'America/Chicago',
  'eastern standard time': 'America/New_York',
  'gmt standard time': 'Europe/London',
  'w. europe standard time': 'Europe/Berlin',
  'romance standard time': 'Europe/Paris',
  'central europe standard time': 'Europe/Budapest',
  'india standard time': 'Asia/Kolkata',
  'singapore standard time': 'Asia/Singapore',
  'tokyo standard time': 'Asia/Tokyo',
  'china standard time': 'Asia/Shanghai',
  'aus eastern standard time': 'Australia/Sydney',
  'e. south america standard time': 'America/Sao_Paulo',
  'arabian standard time': 'Asia/Dubai',
  utc: 'UTC',
};

const zoneOk = new Map<string, boolean>();

function validZone(tz: string): boolean {
  let ok = zoneOk.get(tz);
  if (ok === undefined) {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: tz });
      ok = true;
    } catch {
      ok = false;
    }
    zoneOk.set(tz, ok);
  }
  return ok;
}

/** TZID → IANA name, or null for unknown zones (then the time is read as floating local time). */
export function resolveZone(tzid: string): string | null {
  const t = tzid.trim().replace(/^"|"$/g, '');
  if (!t) return null;
  if (validZone(t)) return t;
  const win = WINDOWS_ZONES[t.toLowerCase()];
  if (win) return win;
  // "/mozilla.org/20050126_1/America/New_York" and similar prefixed ids.
  const m = /([A-Za-z_]+\/[A-Za-z_+-]+(?:\/[A-Za-z_]+)?)$/.exec(t);
  if (m && validZone(m[1])) return m[1];
  return null;
}

const dtfCache = new Map<string, Intl.DateTimeFormat>();

function wallIn(tz: string, ms: number): Wall {
  let f = dtfCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    });
    dtfCache.set(tz, f);
  }
  const get: Record<string, number> = {};
  for (const p of f.formatToParts(ms)) if (p.type !== 'literal') get[p.type] = Number(p.value);
  return { y: get.year, mo: get.month, d: get.day, h: get.hour % 24, mi: get.minute, s: get.second };
}

const wallUtc = (w: Wall) => Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi, w.s);

/** Wall-clock time in an IANA zone → instant. DST gaps resolve forward, overlaps to the first. */
export function zonedToUtc(w: Wall, tz: string): number {
  const guess = wallUtc(w);
  const off1 = wallUtc(wallIn(tz, guess)) - guess;
  let t = guess - off1;
  const off2 = wallUtc(wallIn(tz, t)) - t;
  if (off2 !== off1) t = guess - off2;
  return t;
}

function parseDateVal(p: Prop): DateVal | null {
  const v = p.value.trim();
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(v);
  if (!m) return null;
  const wall: Wall = { y: +m[1], mo: +m[2], d: +m[3], h: m[4] ? +m[4] : 0, mi: m[5] ? +m[5] : 0, s: m[6] ? +m[6] : 0 };
  if (wall.mo < 1 || wall.mo > 12 || wall.d < 1 || wall.d > 31 || wall.h > 23 || wall.mi > 59 || wall.s > 60) return null;
  const allDay = !m[4] || p.params.VALUE === 'DATE';
  if (allDay) return { wall: { ...wall, h: 0, mi: 0, s: 0 }, allDay: true, zone: 'floating' };
  if (m[7]) return { wall, allDay: false, zone: 'utc' };
  const tz = p.params.TZID ? resolveZone(p.params.TZID) : null;
  return { wall, allDay: false, zone: tz ?? 'floating' };
}

function toMs(w: Wall, allDay: boolean, zone: DateVal['zone']): number {
  if (allDay) return new Date(w.y, w.mo - 1, w.d, 12).getTime();
  if (zone === 'utc') return wallUtc(w);
  if (zone === 'floating') return new Date(w.y, w.mo - 1, w.d, w.h, w.mi, w.s).getTime();
  return zonedToUtc(w, zone);
}

function localIso(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** ISO 8601 duration (P1DT2H30M, PT45M, P1W) → ms. */
export function parseDuration(v: string): number | null {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(v.trim());
  if (!m || v.trim() === 'P' || v.trim().endsWith('T')) return null;
  const ms = ((+(m[2] ?? 0) * 7 + +(m[3] ?? 0)) * 24 * 3600 + +(m[4] ?? 0) * 3600 + +(m[5] ?? 0) * 60 + +(m[6] ?? 0)) * 1000;
  return m[1] === '-' ? -ms : ms;
}

// ---------- recurrence (next occurrence only) ----------

const DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

type Rule = {
  freq: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';
  interval: number;
  count: number | null;
  until: number | null;
  byDay: { n: number; day: number }[];
  byMonthDay: number[];
};

function parseRule(v: string, start: DateVal): Rule | null {
  const kv: Record<string, string> = {};
  for (const part of v.split(';')) {
    const eq = part.indexOf('=');
    if (eq > 0) kv[part.slice(0, eq).toUpperCase()] = part.slice(eq + 1);
  }
  const freq = kv.FREQ?.toUpperCase();
  if (freq !== 'DAILY' && freq !== 'WEEKLY' && freq !== 'MONTHLY' && freq !== 'YEARLY') return null;
  const interval = Math.max(1, Math.min(1000, Number.parseInt(kv.INTERVAL ?? '1', 10) || 1));
  const count = kv.COUNT ? Math.max(1, Number.parseInt(kv.COUNT, 10) || 1) : null;
  let until: number | null = null;
  if (kv.UNTIL) {
    const u = parseDateVal({ name: 'UNTIL', params: {}, value: kv.UNTIL });
    // A floating UNTIL is read in the start's zone; an all-day one includes that whole day.
    if (u) {
      until = u.allDay
        ? toMs({ ...u.wall, h: 23, mi: 59, s: 59 }, false, start.zone)
        : toMs(u.wall, false, u.zone === 'floating' ? start.zone : u.zone);
    }
  }
  const byDay: Rule['byDay'] = [];
  for (const t of (kv.BYDAY ?? '').split(',')) {
    const m = /^([+-]?\d{1,2})?(SU|MO|TU|WE|TH|FR|SA)$/i.exec(t.trim());
    if (m) byDay.push({ n: m[1] ? Number(m[1]) : 0, day: DAYS.indexOf(m[2].toUpperCase()) });
  }
  const byMonthDay = (kv.BYMONTHDAY ?? '')
    .split(',')
    .map((x) => Number.parseInt(x, 10))
    .filter((n) => Number.isInteger(n) && n !== 0 && n >= -31 && n <= 31);
  return { freq, interval, count, until, byDay, byMonthDay };
}

const civil = (y: number, mo: number, d: number) => new Date(Date.UTC(y, mo - 1, d));
const dim = (y: number, mo: number) => new Date(Date.UTC(y, mo, 0)).getUTCDate();

/** Candidate days (y, mo, d) in one period of the rule, in order. */
function periodDays(rule: Rule, start: Wall, k: number): { y: number; mo: number; d: number }[] {
  const base = civil(start.y, start.mo, start.d);
  if (rule.freq === 'DAILY') {
    const t = new Date(base.getTime() + k * rule.interval * DAY_MS);
    return [{ y: t.getUTCFullYear(), mo: t.getUTCMonth() + 1, d: t.getUTCDate() }];
  }
  if (rule.freq === 'WEEKLY') {
    // Weeks start on Monday (WKST default).
    const dow = (base.getUTCDay() + 6) % 7;
    const monday = base.getTime() - dow * DAY_MS + k * rule.interval * 7 * DAY_MS;
    const days = rule.byDay.length ? [...new Set(rule.byDay.map((b) => (b.day + 6) % 7))].sort((a, b) => a - b) : [dow];
    return days.map((o) => {
      const t = new Date(monday + o * DAY_MS);
      return { y: t.getUTCFullYear(), mo: t.getUTCMonth() + 1, d: t.getUTCDate() };
    });
  }
  if (rule.freq === 'MONTHLY') {
    const idx = start.mo - 1 + k * rule.interval;
    const y = start.y + Math.floor(idx / 12);
    const mo = (idx % 12) + 1;
    const n = dim(y, mo);
    const out = new Set<number>();
    for (const md of rule.byMonthDay) {
      const d = md > 0 ? md : n + md + 1;
      if (d >= 1 && d <= n) out.add(d);
    }
    for (const b of rule.byDay) {
      const matches: number[] = [];
      for (let d = 1; d <= n; d++) if (civil(y, mo, d).getUTCDay() === b.day) matches.push(d);
      if (b.n === 0) matches.forEach((d) => out.add(d));
      else {
        const d = b.n > 0 ? matches[b.n - 1] : matches[matches.length + b.n];
        if (d) out.add(d);
      }
    }
    if (!rule.byMonthDay.length && !rule.byDay.length && start.d <= n) out.add(start.d);
    return [...out].sort((a, b) => a - b).map((d) => ({ y, mo, d }));
  }
  const y = start.y + k * rule.interval;
  return start.d <= dim(y, start.mo) ? [{ y, mo: start.mo, d: start.d }] : [];
}

/**
 * The first occurrence that starts at or after `nowMs`, or the last one when the series has
 * ended. EXDATE instants are skipped. Bounded by MAX_STEPS candidates.
 */
function nextOccurrence(start: DateVal, rule: Rule, nowMs: number, exdates: ReadonlySet<number>): number {
  const startMs = toMs(start.wall, start.allDay, start.zone);
  let last = startMs;
  let seen = 0;
  let steps = 0;
  for (let k = 0; steps < MAX_STEPS; k++) {
    const days = periodDays(rule, start.wall, k);
    steps++;
    for (const day of days) {
      steps++;
      const ms = toMs({ ...start.wall, y: day.y, mo: day.mo, d: day.d }, start.allDay, start.zone);
      if (ms < startMs) continue; // days before DTSTART in its first period
      if (rule.until !== null && ms > rule.until) return last;
      seen++;
      if (rule.count !== null && seen > rule.count) return last;
      if (exdates.has(ms)) continue;
      if (ms >= nowMs) return ms;
      last = ms;
    }
  }
  return last;
}

// ---------- description and people ----------

/** Google and Teams append join boilerplate under a separator line; HTML descriptions are flattened. */
export function cleanAgenda(raw: string): string {
  let t = raw;
  if (/<[a-z][\s\S]*>/i.test(t)) {
    t = t
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li|h\d)>/gi, '\n')
      .replace(/<li[^>]{0,200}>/gi, '- ')
      .replace(/<[^>]{1,500}>/g, '')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'");
  }
  const lines = t.split('\n');
  const cut = lines.findIndex((l) => /^\s*(-::~[:~]+|_{10,}|─{10,}|Join (with Google Meet|Zoom Meeting|on your computer)|Microsoft Teams meeting)/i.test(l));
  const kept = (cut >= 0 ? lines.slice(0, cut) : lines).map((l) => l.trimEnd());
  if (kept.length && /^\s*agenda:?\s*$/i.test(kept[0])) kept.shift(); // the note adds its own heading
  return kept.join('\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, MAX_AGENDA);
}

/** "nadia.brooks@example.com" → "Nadia Brooks". */
export function nameFromEmail(email: string): string {
  const local = email.split('@')[0] ?? '';
  return local
    .split(/[._+-]+/)
    .filter((p) => p && !/^\d+$/.test(p))
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1).toLowerCase())
    .join(' ')
    .slice(0, 40);
}

function personOf(p: Prop): string | null {
  const cutype = (p.params.CUTYPE ?? '').toUpperCase();
  if (cutype === 'RESOURCE' || cutype === 'ROOM') return null;
  const email = p.value.replace(/^mailto:/i, '').trim();
  if (/@resource\.calendar\.google\.com$/i.test(email) || /@group\.calendar\.google\.com$/i.test(email)) return null;
  let cn = (p.params.CN ?? '').trim();
  // Outlook writes "Last, First".
  const lf = /^([^,@]+),\s*([^,@]+)$/.exec(cn);
  if (lf) cn = `${lf[2].trim()} ${lf[1].trim()}`;
  const name = cn && !cn.includes('@') ? cn.slice(0, 40) : email.includes('@') ? nameFromEmail(email) : cn.includes('@') ? nameFromEmail(cn) : '';
  return name.trim() || null;
}

// ---------- events ----------

type Raw = { props: Prop[] };

function first(e: Raw, name: string): Prop | undefined {
  return e.props.find((p) => p.name === name);
}

function toEvent(e: Raw, nowMs: number, index: number): CalendarEvent | null {
  const ds = first(e, 'DTSTART');
  const start = ds ? parseDateVal(ds) : null;
  if (!start) return null;
  const status = (first(e, 'STATUS')?.value ?? '').trim().toUpperCase();
  if (status === 'CANCELLED') return null;
  const baseMs = toMs(start.wall, start.allDay, start.zone);
  let durMs: number | null = null;
  const de = first(e, 'DTEND');
  const endVal = de ? parseDateVal(de) : null;
  if (endVal) {
    durMs = endVal.allDay ? new Date(endVal.wall.y, endVal.wall.mo - 1, endVal.wall.d, 12).getTime() - baseMs : toMs(endVal.wall, false, endVal.zone) - baseMs;
  } else {
    const dur = first(e, 'DURATION');
    if (dur) durMs = parseDuration(dur.value);
  }
  if (durMs !== null && durMs < 0) durMs = null;

  const rr = first(e, 'RRULE');
  const rule = rr ? parseRule(rr.value, start) : null;
  let startMs = baseMs;
  if (rule) {
    const ex = new Set<number>();
    for (const p of e.props) {
      if (p.name !== 'EXDATE') continue;
      for (const v of p.value.split(',')) {
        const d = parseDateVal({ name: 'EXDATE', params: p.params, value: v });
        if (d) ex.add(toMs(d.wall, start.allDay, d.allDay ? start.zone : d.zone));
      }
    }
    startMs = nextOccurrence(start, rule, nowMs, ex);
  }

  const attendees: string[] = [];
  for (const p of e.props) {
    if (p.name !== 'ATTENDEE' && p.name !== 'ORGANIZER') continue;
    const name = personOf(p);
    if (name && !attendees.some((a) => a.toLowerCase() === name.toLowerCase())) attendees.push(name);
    if (attendees.length >= MAX_ATTENDEES) break;
  }

  const title = unescapeText(first(e, 'SUMMARY')?.value ?? '').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Untitled meeting';
  return {
    uid: (first(e, 'UID')?.value ?? '').trim() || `event-${index}`,
    title,
    startMs,
    endMs: durMs !== null ? startMs + durMs : null,
    allDay: start.allDay,
    date: localIso(startMs),
    attendees,
    agenda: cleanAgenda(unescapeText(first(e, 'DESCRIPTION')?.value ?? '')),
    location: unescapeText(first(e, 'LOCATION')?.value ?? '').replace(/\s+/g, ' ').trim().slice(0, 200),
    recurring: rule !== null,
  };
}

/** Parses an .ics file. At most MAX_EVENTS events; recurrence overrides (RECURRENCE-ID) are skipped. */
export function parseCalendar(text: string, now: Date = new Date()): CalendarParse {
  const lines = unfold(text);
  const events: CalendarEvent[] = [];
  let skipped = 0;
  let truncated = false;
  let cur: Raw | null = null;
  let depth = 0; // nested components (VALARM) inside a VEVENT
  const seen = new Set<string>();
  for (const line of lines) {
    const upper = line.trim().toUpperCase();
    if (upper === 'BEGIN:VEVENT') {
      cur = { props: [] };
      depth = 0;
      continue;
    }
    if (!cur) continue;
    if (upper.startsWith('BEGIN:')) {
      depth++;
      continue;
    }
    if (upper.startsWith('END:') && depth > 0) {
      depth--;
      continue;
    }
    if (upper === 'END:VEVENT') {
      const raw: Raw = cur;
      cur = null;
      if (first(raw, 'RECURRENCE-ID')) {
        skipped++;
        continue;
      }
      if (events.length >= MAX_EVENTS) {
        truncated = true;
        continue;
      }
      const ev = toEvent(raw, now.getTime(), events.length);
      if (!ev || seen.has(ev.uid)) {
        skipped++;
        continue;
      }
      seen.add(ev.uid);
      events.push(ev);
      continue;
    }
    if (depth > 0) continue;
    const p = parseProp(line);
    if (p && cur.props.length < 500) cur.props.push(p);
  }
  return { events, truncated, skipped };
}
