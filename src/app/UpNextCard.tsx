import { useId, useMemo, type MouseEvent } from 'react';
import { CaretRight, Lock } from '@phosphor-icons/react';
import { Avatar } from '../components/TaskCard.tsx';
import { todayIso } from '../engine/dates.ts';
import { cn } from '../lib/cn.ts';
import { buildThreads } from '../lib/commitments.ts';
import { formatDue } from '../lib/format.ts';
import { upNext } from '../lib/insights.ts';
import { useRememberedOpen } from '../lib/panels.ts';
import { navigate } from '../lib/router.ts';
import { formatRoute } from '../lib/routes.ts';
import type { Note, Task } from '../lib/store.ts';

// Board "Up next", a collapsible row above the columns (closed by default, remembered): the soonest-due open commitments, with blockers from 3.1 (P-01, WSP-01).

/** Plain left click → client-side navigation; modified clicks keep the browser default. */
function onLinkClick(e: MouseEvent<HTMLAnchorElement>, href: string) {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  navigate(href);
}

export function UpNextCard({ tasks, notes, className }: { tasks: readonly Task[]; notes: readonly Note[]; className?: string }) {
  const [open, setOpen] = useRememberedOpen('deskmind:up-next', false);
  const listId = useId();
  const today = todayIso();
  // Threads collapse a slipped commitment (same promise, several meetings) to one row. They only
  // read each note's id and date, so typing in a note does not rebuild them.
  const noteDates = notes.map((n) => n.id + '@' + n.createdAt).join('|');
  const threads = useMemo(() => buildThreads(tasks, notes, today), [tasks, noteDates, today]); // eslint-disable-line react-hooks/exhaustive-deps
  const items = upNext(tasks, today, 3, threads);

  if (items.length === 0) return null;

  return (
    <section aria-label="Up next" className={className}>
      <h2>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={listId}
          onClick={() => setOpen(!open)}
          className="press -ml-3 flex h-8 items-center gap-2 rounded-full px-3 text-[13px] [@media(pointer:coarse)]:h-11 font-medium leading-5 text-muted hover:bg-ink/5 hover:text-ink"
        >
          <CaretRight size={12} weight="bold" aria-hidden className={cn('motion-safe:transition-transform', open && 'rotate-90')} />
          Up next
          <span className="font-mono text-[12px] font-normal tabular-nums leading-4">{items.length}</span>
        </button>
      </h2>
      {open && (
        <ul id={listId} className="mt-1 grid gap-1 md:grid-cols-3">
          {items.map((it) => {
            const href = formatRoute({ view: 'board', taskId: it.id });
            return (
              <li key={it.id}>
                <a
                  href={href}
                  onClick={(e) => onLinkClick(e, href)}
                  className="press flex flex-col gap-1 rounded-lg px-3 py-1.5 motion-safe:transition-colors motion-safe:duration-[120ms] hover:bg-ink/5"
                >
                  <span className="truncate text-[13px] leading-5 text-ink">{it.title}</span>
                  <span className="flex min-w-0 items-center gap-1.5 text-[12px] leading-4">
                    {it.assignee && (
                      <span className="flex shrink-0" title={it.assignee}>
                        <Avatar name={it.assignee} />
                        <span className="sr-only">{it.assignee}</span>
                      </span>
                    )}
                    <span className={cn('shrink-0 tabular-nums', it.overdue ? 'text-danger' : 'text-muted')}>
                      {formatDue(it.due, today)}
                      {it.overdue && <span className="sr-only"> overdue</span>}
                    </span>
                    {it.blockers.length > 0 && (
                      <span className="flex min-w-0 items-center gap-1 text-muted">
                        <Lock size={12} weight="bold" aria-hidden className="shrink-0" />
                        <span className="truncate">Blocked by {it.blockers[0]}</span>
                      </span>
                    )}
                  </span>
                </a>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
