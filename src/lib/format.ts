// Display formatting shared by the workspace views. English month/weekday names are fixed
// arrays so output does not depend on the runtime locale (UI copy is English).

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function wordCount(s: string): number {
  const t = s.trim();
  return t ? t.split(/\s+/).length : 0;
}

export function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

export function resultsHeader(tasks: number, decisions: number): string {
  return `${plural(tasks, 'task', 'tasks')} and ${plural(decisions, 'decision', 'decisions')} found`;
}

const pad = (n: number) => String(n).padStart(2, '0');

export function formatListDate(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  if (d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate()) {
    return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
  const dm = `${d.getDate()} ${MONTHS[d.getMonth()]}`;
  return d.getFullYear() === now.getFullYear() ? dm : `${dm} ${d.getFullYear()}`;
}

function parseDay(iso: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function dayDiff(iso: string, today: string): number | null {
  const a = parseDay(today);
  const b = parseDay(iso);
  if (!a || !b) return null;
  return Math.round((Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) - Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / 86_400_000);
}

/** A calendar day (`YYYY-MM-DD`, local) as `Today`, `19 Dec` or `19 Dec 2025`. formatListDate is for timestamps. */
export function formatDay(iso: string, now: Date = new Date()): string {
  const d = parseDay(iso);
  if (!d) return '';
  if (d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate()) return 'Today';
  const dm = `${d.getDate()} ${MONTHS[d.getMonth()]}`;
  return d.getFullYear() === now.getFullYear() ? dm : `${dm} ${d.getFullYear()}`;
}

export function formatDue(iso: string, today: string): string {
  const diff = dayDiff(iso, today);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  const d = parseDay(iso);
  if (!d) return iso;
  return `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

export function isOverdue(iso: string | null, today: string, done: boolean): boolean {
  if (!iso || done) return false;
  const diff = dayDiff(iso, today);
  return diff !== null && diff < 0;
}

export function formatDuration(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return h > 0 ? `${h}:${pad(m)}:${pad(r)}` : `${pad(m)}:${pad(r)}`;
}

/** Board card history indicator data for a task inside a commitment thread (S-04). */
export type TaskHistory = { mentions: number; slipCount: number; status: 'open' | 'done' };

/** Accessible sentence for a task's commitment history. */
export function historyLabel(h: TaskHistory): string {
  return `Promised in ${h.mentions} meetings, slipped ${h.slipCount} ${h.slipCount === 1 ? 'time' : 'times'}`;
}
