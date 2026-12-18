import { CalendarBlank, Flag } from '@phosphor-icons/react';
import type { Priority } from '../engine/types.ts';

function formatDue(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
}

const PRIORITY_LABEL: Record<Priority, string> = { high: 'High priority', medium: 'Medium priority', low: 'Low priority' };

export function Avatar({ name }: { name: string }) {
  const hue = [...name].reduce((h, c) => h + c.charCodeAt(0), 0) % 360;
  return (
    <span
      aria-hidden
      className="grid size-6 shrink-0 place-items-center rounded-full text-[11px] font-semibold"
      style={{ background: `oklch(0.9 0.05 ${hue})`, color: `oklch(0.32 0.08 ${hue})` }}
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
};

export function TaskCard({ title, assignee, due, priority, muted, confidence }: Props) {
  return (
    <div className="rounded-xl border border-line bg-surface p-3 shadow-card">
      <p className={`text-[14px] leading-snug ${muted ? 'text-muted line-through decoration-line' : 'text-ink'}`}>{title}</p>
      <div className="mt-3 flex items-center gap-2 text-[12px] text-muted">
        {assignee ? (
          <span className="flex items-center gap-1.5">
            <Avatar name={assignee} />
            <span className="sr-only">Assigned to</span>
            {assignee}
          </span>
        ) : (
          <span>Unassigned</span>
        )}
        {due && (
          <span className="flex items-center gap-1 rounded-md bg-sunken px-1.5 py-0.5">
            <CalendarBlank size={12} weight="bold" aria-hidden />
            {formatDue(due)}
          </span>
        )}
        {confidence !== undefined && (
          <span className="font-mono text-[11px] tabular-nums text-muted" title="Model confidence">
            {Math.round(confidence * 100)}%
          </span>
        )}
        {priority === 'high' && (
          <span className="ml-auto flex items-center gap-1 text-accent" title={PRIORITY_LABEL.high}>
            <Flag size={12} weight="fill" aria-hidden />
            <span className="sr-only">{PRIORITY_LABEL.high}</span>
          </span>
        )}
      </div>
    </div>
  );
}
