// Commitments insight (S-04): who promised what across meetings, and which promises slipped.
// Computed on the fly from local tasks and notes (src/lib/commitments.ts); nothing is stored.
import { useMemo } from 'react';
import { ArrowUpRight, ClockCounterClockwise, Handshake } from '@phosphor-icons/react';
import { Avatar } from '../components/TaskCard.tsx';
import { todayIso } from '../engine/dates.ts';
import { cn } from '../lib/cn.ts';
import { buildThreads, openPromisesByPerson, type CommitmentThread } from '../lib/commitments.ts';
import { formatDay, plural } from '../lib/format.ts';
import { navigate } from '../lib/router.ts';
import { formatRoute } from '../lib/routes.ts';
import { useWorkspace } from '../lib/store.ts';

const HEADING_ID = 'commitments-heading';
const MAX_THREADS = 5;

/** Latest mention whose source note still exists. */
function latestNoteId(th: CommitmentThread, noteIds: Set<string>): string | null {
  for (let i = th.mentions.length - 1; i >= 0; i--) {
    const id = th.mentions[i].noteId;
    if (id && noteIds.has(id)) return id;
  }
  return null;
}

export function CommitmentsPanel() {
  const { tasks, notes } = useWorkspace();
  const { people, threads } = useMemo(() => {
    const all = buildThreads(tasks, notes, todayIso());
    const rank = (t: CommitmentThread) => (t.status === 'open' ? 1 : 0);
    const top = [...all]
      .sort((a, b) => rank(b) - rank(a) || b.slipCount - a.slipCount || b.mentions.length - a.mentions.length || a.title.localeCompare(b.title))
      .slice(0, MAX_THREADS);
    return { people: openPromisesByPerson(all, tasks).filter((p) => p.open > 0 || p.slipped > 0), threads: top };
  }, [tasks, notes]);
  const noteIds = useMemo(() => new Set(notes.map((n) => n.id)), [notes]);
  const anyOpen = people.some((p) => p.open > 0);

  return (
    <section aria-labelledby={HEADING_ID} className="rounded-xl border border-line bg-surface p-4 shadow-card">
      <h2 id={HEADING_ID} className="text-[14px] font-medium leading-5 text-ink">
        Commitments
      </h2>
      <p className="mt-1 text-[12px] leading-4 text-muted">Promises tracked across meetings, on this device.</p>

      {!anyOpen ? (
        <p className="mt-4 flex items-center gap-2 text-[14px] leading-5 text-muted">
          <Handshake size={16} aria-hidden className="shrink-0" />
          No open promises yet. Extract a meeting to start tracking.
        </p>
      ) : (
        <>
          <ul className="mt-4 flex flex-wrap gap-2" aria-label="Open promises by person">
            {people.map((p) => (
              <li key={p.person} className="flex items-center gap-2 rounded-full border border-line bg-bg py-1 pl-1 pr-3 text-[12px] leading-4">
                <Avatar name={p.person} />
                <span className="font-medium text-ink">{p.person}</span>
                <span className="font-mono tabular-nums text-muted">{p.open} open</span>
                {p.slipped > 0 && <span className="font-mono tabular-nums text-accent-text">{p.slipped} slipped</span>}
              </li>
            ))}
          </ul>

          {threads.length > 0 && (
            <ul className="mt-4 flex flex-col" aria-label="Repeated and slipped promises">
              {threads.map((th) => {
                const noteId = latestNoteId(th, noteIds);
                const slipped = th.slipCount > 0 && th.status === 'open';
                return (
                  <li key={th.id}>
                    <button
                      type="button"
                      disabled={!noteId}
                      onClick={() => noteId && navigate(formatRoute({ view: 'note', id: noteId, decisionStart: null, query: null }))}
                      className="group flex w-full items-center gap-3 rounded-lg p-2 text-left transition-colors duration-[120ms] hover:bg-sunken disabled:cursor-default disabled:hover:bg-transparent"
                    >
                      <ClockCounterClockwise size={16} aria-hidden className={cn('shrink-0', slipped ? 'text-accent-text' : 'text-muted')} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[14px] leading-5 text-ink">{th.title}</span>
                        <span className="flex flex-wrap gap-x-2 text-[12px] leading-4 text-muted">
                          <span>{th.owner}</span>
                          <span className="font-mono tabular-nums">{plural(th.mentions.length, 'meeting', 'meetings')}</span>
                          <span>since {formatDay(th.firstDate)}</span>
                          <span className={cn(slipped && 'text-accent-text')}>
                            {th.status === 'done' ? 'Done' : slipped ? `Slipped ${th.slipCount === 1 ? 'once' : `${th.slipCount} times`}` : 'Open'}
                          </span>
                        </span>
                      </span>
                      {noteId && (
                        <ArrowUpRight size={12} aria-hidden className="shrink-0 text-muted opacity-0 transition-opacity duration-[120ms] group-hover:opacity-100 group-focus-visible:opacity-100" />
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
