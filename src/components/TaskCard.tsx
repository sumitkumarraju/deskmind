import type { ReactNode } from 'react';
import { CalendarBlank, ClockCounterClockwise, Flag } from '@phosphor-icons/react';
import type { Priority } from '../engine/types.ts';
import type { Status } from '../lib/store.ts';
import { formatDue as formatRelativeDue, historyLabel, isOverdue, type TaskHistory } from '../lib/format.ts';

function formatDue(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
}

const PRIORITY_LABEL: Record<Priority, string> = { high: 'High priority', medium: 'Medium priority', low: 'Low priority' };

/** Theme-aware initial avatar (UI-SPEC Color > Avatars): hue from the name, chroma at or below 0.08. */
export function Avatar({ name }: { name: string }) {
  const hue = [...name].reduce((h, c) => h + c.charCodeAt(0), 0) % 360;
  return (
    <span
      aria-hidden
      className="grid size-6 shrink-0 place-items-center rounded-full text-[12px] font-medium leading-4"
      style={{
        background: `light-dark(oklch(0.9 0.05 ${hue}), oklch(0.36 0.06 ${hue}))`,
        color: `light-dark(oklch(0.32 0.08 ${hue}), oklch(0.92 0.04 ${hue}))`,
      }}
    >
      {name.slice(0, 1).toUpperCase()}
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
};

export function TaskCard({ title, assignee, due, priority, muted, confidence, today, status, titleNode, history }: Props) {
  const done = status === 'done';
  const dim = muted || done;
  const overdue = today !== undefined && isOverdue(due, today, done);
  return (
    <div className="rounded-xl border border-line bg-surface p-3 shadow-card">
      <p className={`text-[14px] leading-5 ${dim ? 'text-muted line-through decoration-line' : 'text-ink'}`}>{titleNode ?? title}</p>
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
          <span className={`flex shrink-0 items-center gap-1 rounded-lg bg-sunken px-2 py-1 ${overdue ? 'text-danger' : ''}`}>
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
