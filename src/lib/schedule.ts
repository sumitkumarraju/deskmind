// Meetings planned in Deskmind: the form's rules, and which one should start now. Pure.
import { formatIso } from '../engine/dates.ts';
import { toShell } from './calendarNotes.ts';
import type { MeetingPlan, Note, Task } from './persist.ts';

/** A meeting still starts by itself this long after its time, for a tab that was opened late. */
export const LATE_MS = 10 * 60_000;

const pad = (n: number) => String(n).padStart(2, '0');

/** The next half hour that is at least five minutes away. */
export function defaultStart(now: Date): { date: string; time: string } {
  const half = 30 * 60_000;
  const d = new Date(Math.ceil((now.getTime() + 5 * 60_000) / half) * half);
  return { date: formatIso({ y: d.getFullYear(), m: d.getMonth() + 1, d: d.getDate() }), time: `${pad(d.getHours())}:${pad(d.getMinutes())}` };
}

export type MeetingForm = { title: string; date: string; time: string; people: string; link: string; kind: MeetingPlan; auto: boolean };
export type PlannedNote = ReturnType<typeof toShell> & { plan?: MeetingPlan };

export function planMeeting(f: MeetingForm, nowMs: number): PlannedNote | { error: string } {
  const title = f.title.trim();
  if (!title) return { error: 'Give the meeting a name.' };
  const startMs = new Date(`${f.date}T${f.time}`).getTime();
  if (!f.time || Number.isNaN(startMs)) return { error: 'Choose a time.' };
  if (startMs <= nowMs) return { error: 'That time has passed. Choose a later one.' };
  let location = '';
  const link = f.link.trim();
  if (link) {
    const url = safeLink(/^[a-z][a-z\d+.-]*:/i.test(link) ? link : `https://${link}`);
    if (!url) return { error: 'That call link does not look right. It should start with https://' };
    location = url;
  }
  const attendees = [...new Set(f.people.split(/[,\n]/).map((p) => p.trim()).filter(Boolean))];
  const shell = toShell({ uid: '', title, startMs, endMs: null, allDay: false, date: f.date, attendees, agenda: '', location, recurring: false });
  return f.auto ? { ...shell, plan: f.kind } : shell;
}

function safeLink(s: string): string | null {
  try {
    const u = new URL(s);
    return u.protocol === 'https:' && u.hostname.includes('.') ? u.href : null;
  } catch {
    return null;
  }
}

/** The call link in a meeting note's "Where" line. https only: the text can come from an imported file. */
export function meetingLink(body: string): string | null {
  const where = body.split('\n', 4).find((l) => l.startsWith('Where '));
  const m = where && /https:\/\/[^\s<>"]+/.exec(where);
  return m ? safeLink(m[0]) : null;
}

/** Open tasks that are overdue or due by `until` (YYYY-MM-DD), soonest first. */
export function dueTasks(tasks: readonly Task[], until: string): Task[] {
  return tasks.filter((t) => t.status !== 'done' && t.due !== null && t.due <= until).sort((a, b) => a.due!.localeCompare(b.due!));
}

type Planned = Pick<Note, 'id' | 'createdAt' | 'plan'>;

/** The planned meeting whose time has come. */
export function dueMeeting<N extends Planned>(notes: readonly N[], nowMs: number): N | null {
  return (
    notes.find((n) => {
      const late = nowMs - Date.parse(n.createdAt);
      return n.plan !== undefined && late >= 0 && late < LATE_MS;
    }) ?? null
  );
}

/** When the next planned meeting starts, or null. */
export function nextStart(notes: readonly Planned[], nowMs: number): number | null {
  const times = notes.filter((n) => n.plan !== undefined).map((n) => Date.parse(n.createdAt)).filter((t) => t > nowMs);
  return times.length ? Math.min(...times) : null;
}
