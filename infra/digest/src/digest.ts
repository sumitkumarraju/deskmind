// Pure logic of the daily accountability digest (D-4). No AWS imports, so node:test covers it.
//
// Rules (the server keeps no history of due-date changes, so "slipped" is defined by age):
// - open task: status != 'done' and deleted_at is null
// - overdue:  open, due before today and at most SLIP_DAYS days late
// - slipped:  open, due more than SLIP_DAYS days before today
// - blocked:  open and blocked_by names an open task of the same team
// A task goes to every team member whose display_name equals its assignee, trimmed and
// case-insensitive. A member with nothing to report gets no email. One email per user, across teams.
// Email text carries only task titles, due dates and source note titles (T-04-21).

export const SLIP_DAYS = 2;
export const PAGE_SIZE = 1000; // the Data API returns at most 1,000 rows per read

export type DigestTask = {
  team_id: string;
  id: string;
  title: string;
  status: string;
  assignee: string | null;
  due: string | null; // YYYY-MM-DD
  blocked_by: string[] | null;
  source_note_title: string | null;
  deleted_at: string | null;
};

export type DigestMember = {
  team_id: string;
  user_id: string;
  display_name: string;
};

export type Digest = { userId: string; subject: string; text: string };

type Line = { title: string; due: string | null; source: string | null; waitingOn?: string[] };

const DAY_MS = 86_400_000;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Days from an ISO date to another (b - a), or null for a missing or malformed date. */
export function daysBetween(a: string | null, b: string): number | null {
  if (!a) return null;
  const ma = DATE_RE.exec(a);
  const mb = DATE_RE.exec(b);
  if (!ma || !mb) return null;
  const ta = Date.UTC(Number(ma[1]), Number(ma[2]) - 1, Number(ma[3]));
  const tb = Date.UTC(Number(mb[1]), Number(mb[2]) - 1, Number(mb[3]));
  return Math.round((tb - ta) / DAY_MS);
}

/** Today's date in UTC as YYYY-MM-DD (the schedule runs at 13:00 UTC). */
export function utcToday(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

const norm = (s: string | null | undefined) => (s ?? '').trim().toLowerCase();
/** One line of plain text: no control characters or line breaks, bounded length. */
const clean = (s: string, max = 200) => {
  // oxlint-disable-next-line no-control-regex -- stripping control characters is the point
  const flat = s.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
};

const isOpen = (t: DigestTask) => t.status !== 'done' && t.deleted_at == null;
const byDue = (a: Line, b: Line) => (a.due ?? '9999').localeCompare(b.due ?? '9999') || a.title.localeCompare(b.title);

function formatLine(l: Line): string {
  let s = `- ${l.title}`;
  const meta: string[] = [];
  if (l.due) meta.push(`due ${l.due}`);
  if (l.source) meta.push(`from "${l.source}"`);
  if (meta.length) s += ` (${meta.join(', ')})`;
  if (l.waitingOn?.length) s += `, waiting on: ${l.waitingOn.join('; ')}`;
  return s;
}

const plural = (n: number, word: string) => `${n} ${word}`;

export function buildDigests(tasks: DigestTask[], members: DigestMember[], today: string): Digest[] {
  if (!DATE_RE.test(today)) throw new Error(`today must be YYYY-MM-DD, got ${today}`);
  const open = tasks.filter(isOpen);
  const openById = new Map<string, DigestTask>();
  for (const t of open) openById.set(`${t.team_id}\u0000${t.id}`, t);

  type Bucket = { slipped: Line[]; overdue: Line[]; blocked: Line[]; seen: Set<string> };
  const buckets = new Map<string, Bucket>();

  for (const m of members) {
    const name = norm(m.display_name);
    if (!name) continue;
    for (const t of open) {
      if (t.team_id !== m.team_id || norm(t.assignee) !== name) continue;
      let b = buckets.get(m.user_id);
      if (!b) buckets.set(m.user_id, (b = { slipped: [], overdue: [], blocked: [], seen: new Set() }));
      const key = `${t.team_id}\u0000${t.id}`;
      if (b.seen.has(key)) continue; // same user listed twice in a team
      b.seen.add(key);
      const line: Line = { title: clean(t.title), due: t.due && DATE_RE.test(t.due) ? t.due : null, source: t.source_note_title ? clean(t.source_note_title) : null };
      const late = daysBetween(line.due, today);
      if (late != null && late > SLIP_DAYS) b.slipped.push(line);
      else if (late != null && late > 0) b.overdue.push(line);
      const blockers = (t.blocked_by ?? [])
        .filter((id) => id !== t.id)
        .map((id) => openById.get(`${t.team_id}\u0000${id}`))
        .filter((x): x is DigestTask => x !== undefined);
      if (blockers.length) b.blocked.push({ ...line, waitingOn: blockers.map((x) => clean(x.title)) });
    }
  }

  const out: Digest[] = [];
  for (const [userId, b] of buckets) {
    if (!b.slipped.length && !b.overdue.length && !b.blocked.length) continue;
    const counts: string[] = [];
    if (b.slipped.length) counts.push(plural(b.slipped.length, 'slipped'));
    if (b.overdue.length) counts.push(plural(b.overdue.length, 'overdue'));
    if (b.blocked.length) counts.push(plural(b.blocked.length, 'blocked'));
    const sections: string[] = [];
    if (b.slipped.length) sections.push(`Slipped (more than ${SLIP_DAYS} days past due):\n${b.slipped.sort(byDue).map(formatLine).join('\n')}`);
    if (b.overdue.length) sections.push(`Overdue:\n${b.overdue.sort(byDue).map(formatLine).join('\n')}`);
    if (b.blocked.length) sections.push(`Blocked:\n${b.blocked.sort(byDue).map(formatLine).join('\n')}`);
    const text = [
      `Your Deskmind digest for ${today}.`,
      ...sections,
      'Open Deskmind to update these tasks.',
      'You get this email because you are a member of a Deskmind team.',
    ].join('\n\n');
    out.push({ userId, subject: `Deskmind: ${counts.join(', ')}`, text });
  }
  return out.sort((a, b) => a.userId.localeCompare(b.userId));
}

/**
 * Reads every row through a ranged reader, PAGE_SIZE rows at a time, until a short page. Stopping at
 * `max` is logged (LO-08), so skipped members or tasks never go unnoticed.
 */
export async function readAll<T>(page: (from: number, to: number) => Promise<T[]>, max = 100_000, warn: (msg: string) => void = console.warn): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; from < max; from += PAGE_SIZE) {
    const chunk = await page(from, from + PAGE_SIZE - 1);
    rows.push(...chunk);
    if (chunk.length < PAGE_SIZE) return rows;
  }
  warn(`digest: stopped reading at ${max} rows; later rows are skipped`);
  return rows;
}

export type RunDeps = {
  listMembers: () => Promise<DigestMember[]>;
  listOpenTasks: () => Promise<DigestTask[]>;
  /** The user's address only when the backend marks it verified, else null. */
  verifiedEmail: (userId: string) => Promise<string | null>;
  /** True while the SES account is in the sandbox. */
  sesSandbox: () => Promise<boolean>;
  /** True when the address is a verified SES identity (only asked in the sandbox). */
  sesVerified: (email: string) => Promise<boolean>;
  send: (to: string, d: Digest) => Promise<void>;
  log: (msg: string) => void;
  today: string;
};

export type RunResult = { digests: number; sent: number; noVerifiedEmail: number; sandboxSkipped: number; failed: number };

/** One digest run. Per-member errors are counted and logged without addresses, and never stop the run. */
export async function runDigest(deps: RunDeps): Promise<RunResult> {
  const [members, tasks] = await Promise.all([deps.listMembers(), deps.listOpenTasks()]);
  const digests = buildDigests(tasks, members, deps.today);
  const sandbox = digests.length ? await deps.sesSandbox() : false;
  const r: RunResult = { digests: digests.length, sent: 0, noVerifiedEmail: 0, sandboxSkipped: 0, failed: 0 };
  for (const [i, d] of digests.entries()) {
    try {
      const email = await deps.verifiedEmail(d.userId);
      if (!email) {
        r.noVerifiedEmail++;
        continue;
      }
      if (sandbox && !(await deps.sesVerified(email))) {
        r.sandboxSkipped++;
        continue;
      }
      await deps.send(email, d);
      r.sent++;
    } catch (e) {
      r.failed++;
      deps.log(`digest ${i + 1}/${digests.length} failed: ${e instanceof Error ? e.name : 'Error'}`);
    }
  }
  deps.log(
    `digest run ${deps.today}: ${r.digests} digests, ${r.sent} sent, ${r.noVerifiedEmail} without a verified email, ` +
      `${r.sandboxSkipped} skipped (SES sandbox, recipient not verified), ${r.failed} failed; ${members.length} members, ${tasks.length} open tasks`,
  );
  return r;
}
