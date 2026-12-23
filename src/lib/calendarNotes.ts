// Calendar meeting shells on the main thread: the note body written for an imported event, the
// attendee line read back for owner resolution, and the Upcoming check. Kept apart from the .ics
// parser (calendar.ts) so the note list does not load the parser; that loads on import only.
import type { CalendarEvent } from './calendar.ts';

const DAY_MS = 86_400_000;
const MAX_ATTENDEES = 40;

export const CALENDAR_TAG = 'calendar';
const ALL_DAY = ' · All day';
const WITH_PREFIX = 'With ';

function joinNames(names: readonly string[]): string {
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** "Mon, Dec 21, 2026 · 10:00 AM to 10:30 AM" in the viewer's locale and zone. */
export function formatWhen(ev: Pick<CalendarEvent, 'startMs' | 'endMs' | 'allDay'>, locale?: string): string {
  const day = new Intl.DateTimeFormat(locale, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }).format(ev.startMs);
  if (ev.allDay) return `${day}${ALL_DAY}`;
  const time = new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' });
  const end = ev.endMs !== null && ev.endMs > ev.startMs && ev.endMs - ev.startMs < DAY_MS ? ` to ${time.format(ev.endMs)}` : '';
  return `${day} · ${time.format(ev.startMs)}${end}`;
}

/**
 * The note body for a meeting shell. Header lines avoid "Label: text" so the transcript reader
 * never takes them for speakers; the attendee line is read back by noteAttendees().
 */
export function shellBody(ev: CalendarEvent, locale?: string): string {
  const head = [formatWhen(ev, locale)];
  if (ev.location) head.push(`Where ${ev.location}`);
  if (ev.attendees.length) head.push(`${WITH_PREFIX}${joinNames(ev.attendees)}`);
  const parts = [head.join('\n')];
  if (ev.agenda) parts.push(`Agenda\n${ev.agenda}`);
  return parts.join('\n\n');
}

/** Attendee names written by shellBody, for owner resolution. [] for any other note. */
export function noteAttendees(body: string): string[] {
  const head = body.split('\n', 4);
  const line = head.find((l) => l.startsWith(WITH_PREFIX));
  if (!line) return [];
  const rest = line.slice(WITH_PREFIX.length);
  const parts = rest.split(/, | and /);
  return parts.map((p) => p.trim()).filter((p) => p.length > 0 && p.length <= 40).slice(0, MAX_ATTENDEES);
}

/** Upcoming: a meeting in the future that has not been recorded yet. */
export function isUpcoming(note: { tags: readonly string[]; createdAt: string; source?: unknown }, nowMs: number = Date.now()): boolean {
  if (!note.tags.includes(CALENDAR_TAG) || note.source !== undefined) return false;
  const t = Date.parse(note.createdAt);
  return Number.isFinite(t) && t > nowMs;
}

/** Note input for one imported event; createdAt carries the meeting start (the meeting date). */
export function toShell(ev: CalendarEvent, locale?: string): { title: string; body: string; createdAt: string; tags: string[] } {
  return { title: ev.title, body: shellBody(ev, locale), createdAt: new Date(ev.startMs).toISOString(), tags: [CALENDAR_TAG] };
}

/** Short list label for an upcoming meeting: "Tue, Jan 5 · 10:00 AM", or "· All day" for all-day shells. */
export function formatUpcoming(note: { createdAt: string; body: string }, locale?: string): string {
  const t = Date.parse(note.createdAt);
  if (!Number.isFinite(t)) return '';
  const day = new Intl.DateTimeFormat(locale, { weekday: 'short', month: 'short', day: 'numeric' }).format(t);
  if (note.body.split('\n', 1)[0].endsWith(ALL_DAY)) return `${day}${ALL_DAY}`;
  const time = new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' }).format(t);
  return `${day} · ${time}`;
}

/** Upcoming calendar shells, soonest first. */
export function upcomingNotes<N extends { tags: readonly string[]; createdAt: string; source?: unknown }>(notes: readonly N[], nowMs: number = Date.now()): N[] {
  return notes.filter((n) => isUpcoming(n, nowMs)).sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
}
