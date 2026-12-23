import type { CSSProperties, ReactNode } from 'react';
import { CalendarBlank, ClockCounterClockwise, Flag, LinkSimple, Lock, User, WarningCircle } from '@phosphor-icons/react';
import type { Priority } from '../engine/types.ts';
import type { Status } from '../lib/store.ts';
import { formatDue as formatRelativeDue, historyLabel, isOverdue, type TaskHistory } from '../lib/format.ts';

function formatDue(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
}

const PRIORITY_LABEL: Record<Priority, string> = { high: 'High priority', medium: 'Medium priority', low: 'Low priority' };

/**
 * Glass orb avatar (index.css .orb): the initial over a hue from the name, or a person icon in the
 * accent hue when there is no name (guests). Hues run warm to green only (15 to 155), so they sit
 * with the orange accent.
 */
export function Avatar({ name }: { name: string | null }) {
  const hue = name ? 15 + ([...name].reduce((h, c) => h + c.charCodeAt(0), 0) % 141) : 45;
  return (
    <span
      aria-hidden
      className="orb grid size-6 shrink-0 place-items-center rounded-full text-[12px] font-medium leading-4"
      style={{ '--orb-hue': hue } as CSSProperties}
    >
      {name ? [...name][0].toUpperCase() : <User size={14} weight="fill" />}
    </span>
  );
}

type Props = {
  title: string;
  assignee: string | null;
  due: string | null;
  priority: Priority;
  muted?: boolean;
  /** Model confidence 0..1, shown for extracted (not yet committed) tasks. */
  confidence?: number;
  /** ISO day. Enables `Today`/`Tomorrow` labels and the overdue state. */
  today?: string;
  /** Board status. `done` mutes the title and never shows overdue. */
  status?: Status;
  /** Replaces the plain title text (e.g. a typed-in title); `title` stays the source of truth. */
  titleNode?: ReactNode;
  /** Commitment memory (S-04): set when the task belongs to a cross-meeting thread. */
  history?: TaskHistory;
  /** Open tasks this one waits on (SIG-04); the chip row only renders when non-empty. */
  blockers?: readonly { title: string; overdue: boolean }[];
  /** In To do with an unfinished blocker: reduced emphasis plus a lock. Drag and keyboard moves still work. */
  locked?: boolean;
  /** Highlighted by the board's Critical path toggle. */
  critical?: boolean;
  /** Board style: no shadow, dates and blockers as plain text. */
  quiet?: boolean;
};

function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}\u2026` : text;
}

export function TaskCard({ title, assignee, due, priority, muted, confidence, today, status, titleNode, history, blockers, locked, critical, quiet }: Props) {
  const done = status === 'done';
  const dim = muted || done;
  const overdue = today !== undefined && isOverdue(due, today, done);
  const chip = quiet ? '' : 'rounded-lg bg-sunken px-2 py-1';
  const blockerOverdue = blockers?.some((b) => b.overdue) ?? false;
  return (
    <div className={`rounded-xl border border-line bg-surface p-3 ${quiet ? '' : 'shadow-card'} ${critical ? 'ring-2 ring-accent' : ''}`}>
      {critical && <span className="sr-only">On the critical path. </span>}
      <p className={`text-[14px] leading-5 ${dim ? 'text-muted line-through decoration-line' : locked ? 'text-muted' : 'text-ink'}`}>
        {locked && (
          <>
            <Lock size={12} weight="bold" aria-hidden className="mr-1 inline-block align-[-1px]" />
            <span className="sr-only">Blocked, waiting on another task. </span>
          </>
        )}
        {titleNode ?? title}
      </p>
      {blockers && blockers.length > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-[12px] leading-4 text-muted">
          <span title={blockers.map((b) => b.title).join('\n')} className={`flex min-w-0 items-center gap-1 ${chip}`}>
            <LinkSimple size={12} weight="bold" aria-hidden className="shrink-0" />
            <span className="truncate">Blocked by {clip(blockers[0].title, 32)}</span>
            {blockers.length > 1 && <span className="shrink-0 font-mono tabular-nums"> +{blockers.length - 1}</span>}
          </span>
          {blockerOverdue && (
            <span className={`flex shrink-0 items-center gap-1 text-danger ${chip}`}>
              <WarningCircle size={12} weight="bold" aria-hidden />
              <span className="sr-only">Warning: </span>
              Blocker overdue
            </span>
          )}
        </div>
      )}
      <div className="mt-3 flex items-center gap-2 text-[12px] leading-4 text-muted">
        {assignee ? (
          <span className="flex min-w-0 items-center gap-2">
            <Avatar name={assignee} />
            <span className="sr-only">Assigned to</span>
            <span className="truncate">{assignee}</span>
          </span>
        ) : (
          <span>Unassigned</span>
        )}
        {due && (
          <span className={`flex shrink-0 items-center gap-1 ${chip} ${overdue ? 'text-danger' : ''}`}>
            <CalendarBlank size={12} weight="bold" aria-hidden />
            {overdue && <span className="sr-only">Overdue</span>}
            {today !== undefined ? formatRelativeDue(due, today) : formatDue(due)}
          </span>
        )}
        {confidence !== undefined && (
          <span className="font-mono text-[12px] tabular-nums text-muted">
            <span className="sr-only">Model confidence </span>
            {Math.round(confidence * 100)}%
          </span>
        )}
        {history && (
          <span
            role="img"
            aria-label={historyLabel(history)}
            title={historyLabel(history)}
            className={`flex shrink-0 items-center gap-1 font-mono tabular-nums ${history.slipCount > 0 ? 'text-accent-text' : 'text-muted'}`}
          >
            <ClockCounterClockwise size={12} weight="bold" aria-hidden />
            <span aria-hidden>x{history.mentions}</span>
          </span>
        )}
        {priority === 'high' && (
          <span className="ml-auto flex items-center gap-1 text-accent-text">
            <Flag size={12} weight="fill" aria-hidden />
            <span className="sr-only">{PRIORITY_LABEL.high}</span>
          </span>
        )}
      </div>
    </div>
  );
}
