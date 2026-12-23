import { useEffect, useId, useMemo, useState, type MouseEvent } from 'react';
import { ArrowsClockwise, ArrowUpRight, CaretDown, MagnifyingGlass, Scales } from '@phosphor-icons/react';
import { Button } from '../components/ui/Button.tsx';
import { EmptyState } from '../components/ui/EmptyState.tsx';
import { ErrorState } from '../components/ui/ErrorState.tsx';
import { Skeleton } from '../components/ui/Skeleton.tsx';
import { extract } from '../engine/client.ts';
import { todayIso } from '../engine/dates.ts';
import { groupDecisions } from '../lib/decisions.ts';
import { teamDecisions } from '../lib/cloud/merge.ts';
import { useSyncStatus } from '../lib/cloud/syncRunner.ts';
import { CommitmentsPanel } from './CommitmentsPanel.tsx';
import { findDrift, type DriftPair, type DriftSide } from '../lib/drift.ts';
import { formatDay, formatListDate, plural } from '../lib/format.ts';
import { bodyHash, toExtraction } from '../lib/review.ts';
import { navigate } from '../lib/router.ts';
import { highlight } from '../lib/search/index.ts';
import { tokenize } from '../lib/search/tokenize.ts';
import { getState, saveExtraction, useWorkspace, type Note } from '../lib/store.ts';

const SHOW_AFTER_MS = 150;
const HOLD_MS = 300;

function needsExtraction(n: Note): boolean {
  return n.body.trim() !== '' && (n.extraction === null || n.extraction.bodyHash !== bodyHash(n.body));
}

function noteHref(noteId: string, start: number): string {
  return '/app/notes/' + encodeURIComponent(noteId) + '?d=' + start;
}

function go(e: MouseEvent<HTMLAnchorElement>, href: string) {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  navigate(href);
}

function DriftSideView({ label, side }: { label: string; side: DriftSide }) {
  const href = noteHref(side.noteId, side.start);
  return (
    <div className="flex min-w-0 flex-col gap-1 rounded-lg bg-sunken p-3">
      <span className="text-[12px] font-medium leading-4 text-muted">
        {label} · {formatDay(side.date)} · {side.title || 'Untitled note'}
      </span>
      <span className="text-[14px] leading-5 text-ink">{side.text}</span>
      <a
        href={href}
        onClick={(e) => go(e, href)}
        className="inline-flex items-center gap-1 self-start text-[12px] leading-4 text-ink underline decoration-line-strong underline-offset-4 hover:decoration-ink"
      >
        Jump to note <ArrowUpRight size={12} aria-hidden />
      </a>
    </div>
  );
}

/** Drift badge (F-3): toggles an inline Then / Now comparison for each pair this decision is part of. */
function DriftBadge({ pairs }: { pairs: readonly DriftPair[] }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  return (
    <div className="px-3 pb-2">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((o) => !o)}
        className="press inline-flex items-center gap-1 rounded-lg bg-sunken px-2 py-1 text-[12px] leading-4 text-accent-text [@media(pointer:coarse)]:min-h-11"
      >
        <ArrowsClockwise size={12} weight="bold" aria-hidden />
        Drift
        <span className="sr-only">: this decision changed over time</span>
        <CaretDown size={12} weight="bold" aria-hidden className={open ? 'rotate-180' : undefined} />
      </button>
      {open && (
        <div id={panelId} className="mt-2 flex flex-col gap-2">
          {pairs.map((p) => (
            <div key={p.id} className="grid grid-cols-1 gap-2 md:grid-cols-2">
              <DriftSideView label="Then" side={p.then} />
              <DriftSideView label="Now" side={p.now} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function DecisionsSkeleton({ count }: { count: number }) {
  return (
    <div aria-busy="true" className="flex flex-col gap-8">
      <span className="sr-only">Reading decisions from {plural(count, 'note', 'notes')}</span>
      {[0, 1].map((g) => (
        <div key={g} className="flex flex-col gap-2">
          <Skeleton className="h-4 w-[40%]" />
          <Skeleton className="h-11 w-full" />
          <Skeleton className="h-11 w-[90%]" />
          <Skeleton className="h-11 w-[95%]" />
        </div>
      ))}
    </div>
  );
}

/** Decisions across every note, grouped by note, newest first (D-06, WS-10). */
export function DecisionsView() {
  const { notes } = useWorkspace();
  const [query, setQuery] = useState('');
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [skeleton, setSkeleton] = useState(false);

  const pendingCount = useMemo(() => notes.filter(needsExtraction).length, [notes]);
  const hasBacklog = pendingCount > 0;

  // Extract notes without a current extraction, one at a time. The loop re-reads the store
  // each step, so saving one result does not restart it.
  useEffect(() => {
    if (!hasBacklog || failed) return;
    let cancelled = false;
    let shownAt = 0;
    const tried = new Set<string>();
    const timer = setTimeout(() => {
      shownAt = performance.now();
      setSkeleton(true);
    }, SHOW_AFTER_MS);
    const hide = () => {
      clearTimeout(timer);
      if (!shownAt) return;
      const wait = Math.max(0, HOLD_MS - (performance.now() - shownAt));
      setTimeout(() => {
        if (!cancelled) setSkeleton(false);
      }, wait);
    };
    void (async () => {
      try {
        for (;;) {
          if (cancelled) return;
          const s = getState();
          const note = s.notes.find((n) => needsExtraction(n) && !tried.has(n.id + ':' + bodyHash(n.body)));
          if (!note) break;
          tried.add(note.id + ':' + bodyHash(note.body));
          const body = note.body;
          const result = await extract(body, { roster: s.members, meetingDate: todayIso(new Date(note.createdAt)) });
          if (cancelled) return;
          const current = getState().notes.find((n) => n.id === note.id);
          if (current && current.body === body) saveExtraction(note.id, toExtraction(result, body));
        }
        hide();
      } catch {
        if (cancelled) return;
        clearTimeout(timer);
        setSkeleton(false);
        setFailed(true);
      }
    })();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [hasBacklog, failed, attempt]);

  const groups = useMemo(() => groupDecisions(notes, query), [notes, query]);
  // Decision drift (F-3). Local calendar day, to match the note list (see 03.1-02).
  const drift = useMemo(
    () =>
      findDrift(
        notes
          .filter((n) => n.extraction)
          .map((n) => ({ noteId: n.id, title: n.title, date: todayIso(new Date(n.createdAt)), decisions: n.extraction!.decisions })),
      ),
    [notes],
  );
  const driftByDecision = useMemo(() => {
    const out = new Map<string, DriftPair[]>();
    const add = (side: DriftSide, p: DriftPair) => {
      const k = `${side.noteId}:${side.start}`;
      const list = out.get(k);
      if (list) list.push(p);
      else out.set(k, [p]);
    };
    for (const p of drift) {
      add(p.then, p);
      add(p.now, p);
    }
    return out;
  }, [drift]);
  const total = useMemo(() => groups.reduce((n, g) => n + g.items.length, 0), [groups]);
  const terms = useMemo(() => new Set(tokenize(query).map((t) => t.term)), [query]);
  const anyDecisions = useMemo(() => notes.some((n) => (n.extraction?.decisions.length ?? 0) > 0), [notes]);

  const showSkeleton = skeleton && hasBacklog && !failed;

  let content;
  if (failed) {
    content = (
      <ErrorState
        heading="The extraction engine stopped"
        body="It runs in a background worker in this tab. Restart it and try again. Your note is saved."
        actions={
          <Button
            variant="ink"
            onClick={() => {
              setFailed(false);
              setAttempt((a) => a + 1);
            }}
          >
            Restart engine
          </Button>
        }
      />
    );
  } else if (showSkeleton) {
    content = <DecisionsSkeleton count={pendingCount} />;
  } else if (!anyDecisions) {
    content = hasBacklog ? null : (
      <EmptyState
        icon={Scales}
        heading="No decisions recorded yet"
        body="Decisions like “We'll go with Northmail” are picked up when you extract a note."
        actions={
          <Button variant="ink" onClick={() => navigate('/app')}>
            Open notes
          </Button>
        }
      />
    );
  } else if (groups.length === 0) {
    content = (
      <EmptyState
        compact
        icon={MagnifyingGlass}
        heading={`No decisions match “${query.trim()}”`}
        body="Try fewer words or a different spelling."
        actions={<Button onClick={() => setQuery('')}>Clear search</Button>}
      />
    );
  } else {
    content = (
      <div className="-mx-3 flex flex-col gap-8">
        {groups.map((g) => (
          <section key={g.noteId} aria-labelledby={`dg-${g.noteId}`}>
            <header className="sticky top-0 z-10 flex items-baseline gap-2 bg-bg/95 px-3 py-2">
              <h2 id={`dg-${g.noteId}`} className="min-w-0 truncate text-[14px] font-medium leading-5 text-ink">
                {g.title || 'Untitled note'}
              </h2>
              <span className="shrink-0 text-[12px] leading-4 text-muted">{formatListDate(g.updatedAt)}</span>
            </header>
            <ul className="flex flex-col">
              {g.items.map((d) => {
                const href = noteHref(g.noteId, d.start);
                const pairs = driftByDecision.get(`${g.noteId}:${d.start}`);
                return (
                  <li key={`${d.start}:${d.end}`}>
                    <a
                      href={href}
                      onClick={(e) => go(e, href)}
                      className="group flex items-start justify-between gap-3 rounded-lg px-3 py-2.5 text-ink transition-colors duration-[120ms] hover:bg-sunken"
                    >
                      <span className="text-[14px] leading-5">
                        {highlight(d.text, terms).map((s, i) =>
                          s.mark ? (
                            <mark key={i} className="rounded-[4px] bg-accent-soft text-ink">
                              {s.text}
                            </mark>
                          ) : (
                            <span key={i}>{s.text}</span>
                          ),
                        )}
                      </span>
                      <span className="flex shrink-0 items-center gap-1 text-[12px] leading-5 text-muted opacity-0 transition-opacity duration-[120ms] group-hover:opacity-100 group-focus-visible:opacity-100 [@media(pointer:coarse)]:opacity-100">
                        <span className="[@media(pointer:coarse)]:sr-only">Jump to note</span> <ArrowUpRight size={12} aria-hidden />
                      </span>
                    </a>
                    {pairs && <DriftBadge pairs={pairs} />}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    );
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-[800px] flex-col gap-8 px-4 py-6 md:px-6 lg:py-8">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <h1 tabIndex={-1} className="text-[24px] font-semibold leading-8 tracking-[-0.02em] text-ink outline-none">
            Decisions
          </h1>
          <div className="ml-auto flex min-w-0 items-center gap-3 max-md:w-full">
            <label className="relative flex min-w-0 flex-1 items-center md:w-[280px] md:flex-none">
              <span className="sr-only">Search decisions</span>
              <MagnifyingGlass size={16} aria-hidden className="pointer-events-none absolute left-3 text-muted" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search decisions"
                className="h-9 w-full rounded-full border border-transparent bg-sunken pl-9 pr-3 text-[14px] text-ink placeholder:text-muted max-md:text-[16px]"
              />
            </label>
            <span className="shrink-0 font-mono text-[12px] tabular-nums leading-4 text-muted" aria-live="polite">
              {plural(total, 'decision', 'decisions')}
            </span>
          </div>
        </div>
        {drift.length > 0 && !failed && (
          <p className="flex items-center gap-2 text-[14px] leading-5 text-accent-text">
            <ArrowsClockwise size={16} weight="bold" aria-hidden />
            {drift.length === 1 ? '1 decision changed over time' : `${drift.length} decisions changed over time`}
          </p>
        )}
        <CommitmentsPanel />
        {content}
        <TeamDecisions query={query} noteIds={notes.map((n) => n.id)} />
      </div>
    </div>
  );
}

// Decisions teammates extracted from their own notes (synced text, date and note title only, D-1).
// No link: the note body lives in the teammate's browser.
function TeamDecisions({ query, noteIds }: { query: string; noteIds: string[] }) {
  const sync = useSyncStatus();
  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    return teamDecisions(sync.remoteDecisions, new Set(noteIds)).filter((d) => !q || d.text.toLowerCase().includes(q));
  }, [sync.remoteDecisions, noteIds, query]);
  if (sync.status === 'off') return null;
  return (
    <section aria-labelledby="dg-team" className="-mx-3">
      <header className="sticky top-0 z-10 flex items-baseline gap-2 bg-bg/95 px-3 py-2">
        <h2 id="dg-team" className="text-[14px] font-medium leading-5 text-ink">
          From your team
        </h2>
        {sync.teamName && <span className="min-w-0 truncate text-[12px] leading-4 text-muted">{sync.teamName}</span>}
      </header>
      {items.length === 0 ? (
        <p className="px-3 py-2 text-[14px] leading-5 text-muted">
          {query.trim() ? 'No team decisions match your search.' : 'No team decisions yet. Decisions your teammates extract show up here.'}
        </p>
      ) : (
        <ul className="flex flex-col">
          {items.map((d) => (
            <li key={d.key} className="flex flex-col gap-1 rounded-lg p-3">
              <span className="text-[14px] leading-5 text-ink">{d.text}</span>
              <span className="text-[12px] leading-4 text-muted">
                {[d.noteTitle, d.decidedOn, d.createdBy && sync.members[d.createdBy] ? `decided by ${sync.members[d.createdBy]}` : null]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
