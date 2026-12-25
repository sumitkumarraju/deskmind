// Sample workspace behind "Try the demo" (demo.ts); a new workspace starts empty (emptyState). Pure and React-free so node tests can
// run the real engine over it. It is built so every signature feature shows immediately:
// a decision that drifts (Paperplane -> Northmail), a blocker chain with an overdue blocker, a
// slipped commitment (the venue) and a vague, ownerless line for the gap coach.
import { addDays, formatIso, parseIsoDate } from '../engine/dates.ts';
import type { Priority } from '../engine/types.ts';
import type { State, Status, Task } from './persist.ts';

export const SAMPLE_NOTE = `Weekly product sync, Thursday.

Good energy after the Acorn pilot call. We agreed to keep the free tier at three seats.
Priya will send the revised pricing deck to Acorn by Friday.
Tomas: fix the CSV import crash before the demo, it is blocking two customers.
Marco should book the venue for the January offsite by next week.
@Amara draft the onboarding email sequence.
We'll go with Northmail for transactional email.
Amara will record the product demo once the CSV import crash is fixed.
Someone should look into the pricing page sometime.`;

export const EARLIER_TITLE = 'Launch planning';
export const EARLIER_NOTE = `Pre-launch sync.

We decided to go with Paperplane for transactional email.
Marco will book the venue for the January offsite by Monday.`;

export const SAMPLE_TEAM = 'Northwind Product';
export const SAMPLE_MEMBERS: readonly string[] = ['Priya', 'Tomas', 'Marco', 'Amara'];

/** What every new workspace starts with: nothing made up. */
export function emptyState(): State {
  return { teamName: 'My team', members: [], notes: [], tasks: [] };
}

const DAY_MS = 86_400_000;

function shift(today: string, days: number): string {
  const d = parseIsoDate(today);
  return d ? formatIso(addDays(d, days)) : today;
}

/**
 * The seed state. `today` is the user's local calendar day (todayIso()); `now` is the current
 * timestamp (defaults to noon UTC on `today` so tests stay deterministic).
 */
export function sampleState(today: string, uuid: () => string, now: string = `${today}T12:00:00.000Z`): State {
  const nowMs = Date.parse(now);
  const earlierAt = Number.isNaN(nowMs) ? `${shift(today, -7)}T12:00:00.000Z` : new Date(nowMs - 7 * DAY_MS).toISOString();
  const earlierId = uuid();
  const currentId = uuid();
  const positions: Record<Status, number> = { todo: 0, doing: 0, done: 0 };

  const task = (
    title: string,
    status: Status,
    assignee: string,
    priority: Priority,
    extra: { due?: string | null; sourceNoteId?: string | null; blockedBy?: string[]; createdAt?: string } = {},
  ): Task => ({
    id: uuid(),
    title,
    status,
    assignee,
    due: extra.due ?? null,
    priority,
    sourceNoteId: extra.sourceNoteId ?? null,
    position: ++positions[status],
    notes: '',
    createdAt: extra.createdAt ?? now,
    blockedBy: extra.blockedBy ?? [],
  });

  const billing = task('Ship billing settings page', 'doing', 'Amara', 'medium');
  const hiring = task('Write Q1 hiring plan', 'todo', 'Marco', 'low');
  const statusPage = task('Migrate status page to new domain', 'done', 'Tomas', 'low');
  // Same promise in two meetings, first due date already passed: a slipped commitment.
  const venueThen = task('Book the venue for the January offsite', 'todo', 'Marco', 'medium', {
    due: shift(today, -4),
    sourceNoteId: earlierId,
    createdAt: earlierAt,
  });
  const venueNow = task('Book the venue for the January offsite', 'todo', 'Marco', 'medium', { due: shift(today, 7), sourceNoteId: currentId });
  // Blocker chain: CSV crash (overdue) -> product demo -> send the recording.
  const csv = task('Fix the CSV import crash', 'doing', 'Tomas', 'high', { due: shift(today, -1), sourceNoteId: currentId });
  const demo = task('Record the product demo', 'todo', 'Amara', 'medium', { sourceNoteId: currentId, blockedBy: [csv.id] });
  const send = task('Send the demo recording to Acorn', 'todo', 'Priya', 'medium', { sourceNoteId: currentId, blockedBy: [demo.id] });

  return {
    teamName: SAMPLE_TEAM,
    members: [...SAMPLE_MEMBERS],
    // One category each, the kind of meeting: never its language or topic.
    notes: [
      { id: earlierId, title: EARLIER_TITLE, body: EARLIER_NOTE, createdAt: earlierAt, updatedAt: earlierAt, extraction: null, tags: ['planning'] },
      { id: currentId, title: 'Weekly product sync', body: SAMPLE_NOTE, createdAt: now, updatedAt: now, extraction: null, tags: ['weekly sync'] },
    ],
    tasks: [billing, hiring, statusPage, venueThen, venueNow, csv, demo, send],
  };
}
