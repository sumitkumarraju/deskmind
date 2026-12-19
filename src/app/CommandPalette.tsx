import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  CalendarBlank,
  CheckSquare,
  Kanban,
  MagnifyingGlass,
  Microphone,
  Notepad,
  Play,
  Plus,
  Scales,
  UploadSimple,
  type Icon,
} from '@phosphor-icons/react';
import { Dialog } from '../components/ui/Dialog.tsx';
import { EmptyState } from '../components/ui/EmptyState.tsx';
import { Kbd } from '../components/ui/Kbd.tsx';
import { Skeleton } from '../components/ui/Skeleton.tsx';
import { COL_LABEL } from '../lib/board.ts';
import { cn } from '../lib/cn.ts';
import { formatListDate } from '../lib/format.ts';
import { prefersReducedMotion } from '../lib/platform.ts';
import { navigate } from '../lib/router.ts';
import { formatRoute } from '../lib/routes.ts';
import { highlight, snippet } from '../lib/search/index.ts';
import { parseDecisionDocId, useSearch } from '../lib/search/live.ts';
import { createNote, getState, useWorkspace } from '../lib/store.ts';
import { closePalette, openRecord, requestDemo, requestImport, useUi } from '../lib/ui.ts';

// Rotating placeholder adapted from https://ui.aceternity.com/components/placeholders-and-vanish-input
// (rotation only: fade + translateY(8px -> 0), 200 ms, every 3 s; the canvas vanish effect is dropped).
const PLACEHOLDERS = ['Search notes, tasks and decisions', 'Try “pricing deck”', 'Try “Priya”', 'Try “Postmark”'];
const ROTATE_MS = 3000;
const SLOW_BUILD_MS = 150;
const LISTBOX_ID = 'palette-listbox';
const TITLE_ID = 'palette-title';

type Row = {
  id: string; // DOM id
  group: string;
  icon: Icon;
  title: ReactNode;
  sub?: ReactNode;
  meta?: ReactNode;
  run: (e: { mod: boolean }) => void;
};

function Marked({ text, terms }: { text: string; terms: ReadonlySet<string> }) {
  return (
    <>
      {highlight(text, terms).map((s, i) =>
        s.mark ? (
          <mark key={i} className="rounded-[4px] bg-accent-soft text-ink">
            {s.text}
          </mark>
        ) : (
          <span key={i}>{s.text}</span>
        ),
      )}
    </>
  );
}

function Snip({ text, terms, width = 40 }: { text: string; terms: ReadonlySet<string>; width?: number }) {
  const s = snippet(text.replace(/\s+/g, ' '), terms, width);
  return (
    <>
      {s.cutStart && '…'}
      <Marked text={s.text} terms={terms} />
      {s.cutEnd && '…'}
    </>
  );
}

function go(to: string) {
  closePalette();
  navigate(to);
}

function mostRecentNoteId(): string | null {
  let best: { id: string; updatedAt: string } | null = null;
  for (const n of getState().notes) if (!best || n.updatedAt > best.updatedAt) best = n;
  return best?.id ?? null;
}

function noteRoute(id: string, query: string | null = null, decisionStart: number | null = null): string {
  return formatRoute({ view: 'note', id, query, decisionStart });
}

function RotatingPlaceholder({ active }: { active: boolean }) {
  const [i, setI] = useState(0);
  const reduced = prefersReducedMotion();
  useEffect(() => {
    if (!active || reduced) return;
    const t = setInterval(() => setI((n) => (n + 1) % PLACEHOLDERS.length), ROTATE_MS);
    return () => clearInterval(t);
  }, [active, reduced]);
  const text = reduced ? PLACEHOLDERS[0] : PLACEHOLDERS[i];
  return (
    <span aria-hidden className="pointer-events-none absolute inset-y-0 left-10 right-16 flex items-center overflow-hidden text-[16px] text-muted">
      <AnimatePresence mode="wait" initial={false}>
        <motion.span
          key={text}
          className="truncate"
          initial={{ opacity: 0, transform: 'translateY(8px)' }}
          animate={{ opacity: 1, transform: 'translateY(0px)' }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2, ease: [0.23, 1, 0.32, 1] }}
        >
          {text}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

function PaletteBody() {
  const { notes, tasks } = useWorkspace();
  const { ready, building, ensure, query } = useSearch();
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const [prevQ, setPrevQ] = useState(q);
  const [focused, setFocused] = useState(true);
  const [slow, setSlow] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  if (prevQ !== q) {
    setPrevQ(q);
    setActive(0);
  }

  useEffect(() => {
    ensure();
    inputRef.current?.focus();
  }, [ensure]);

  useEffect(() => {
    if (!building) return;
    const t = setTimeout(() => setSlow(true), SLOW_BUILD_MS);
    return () => clearTimeout(t);
  }, [building]);

  const trimmed = q.trim();

  const groups = useMemo((): { label: string; rows: Row[] }[] => {
    if (!trimmed) {
      const recent = [...notes].sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0)).slice(0, 5);
      const actions: Row[] = [
        {
          id: 'pa-new',
          group: 'Actions',
          icon: Plus,
          title: 'New note',
          meta: <Kbd keys="Alt N" />,
          run: () => {
            const n = createNote('Untitled note', '');
            go(noteRoute(n.id));
          },
        },
        {
          id: 'pa-import',
          group: 'Actions',
          icon: UploadSimple,
          title: 'Import a Zoom, Meet or Teams transcript',
          run: () => {
            requestImport();
            const id = mostRecentNoteId();
            go(id ? noteRoute(id) : '/app');
          },
        },
        {
          id: 'pa-calendar',
          group: 'Actions',
          icon: CalendarBlank,
          title: 'Import calendar (.ics) as upcoming meetings',
          run: () => {
            requestImport();
            const id = mostRecentNoteId();
            go(id ? noteRoute(id) : '/app');
          },
        },
        {
          id: 'pa-demo',
          group: 'Actions',
          icon: Play,
          title: 'Try the demo (Hindi and English meeting)',
          run: () => {
            closePalette();
            requestDemo();
          },
        },
        {
          id: 'pa-record',
          group: 'Actions',
          icon: Microphone,
          title: 'Record meeting',
          run: () => {
            closePalette();
            openRecord();
          },
        },
        { id: 'pa-board', group: 'Actions', icon: Kanban, title: 'Go to board', run: () => go('/app/board') },
        { id: 'pa-decisions', group: 'Actions', icon: Scales, title: 'Go to decisions', run: () => go('/app/decisions') },
      ];
      const out = [];
      if (recent.length) {
        out.push({
          label: 'Recent',
          rows: recent.map(
            (n): Row => ({
              id: `pr-${n.id}`,
              group: 'Recent',
              icon: Notepad,
              title: n.title || 'Untitled note',
              meta: formatListDate(n.updatedAt),
              run: () => go(noteRoute(n.id)),
            }),
          ),
        });
      }
      out.push({ label: 'Actions', rows: actions });
      return out;
    }
    if (!ready) return [];
    const r = query(trimmed);
    const terms = r.matchTerms;
    const noteById = new Map(notes.map((n) => [n.id, n]));
    const taskById = new Map(tasks.map((t) => [t.id, t]));
    const noteRows: Row[] = [];
    for (const h of r.note) {
      const n = noteById.get(h.id.slice('note:'.length));
      if (!n) continue;
      noteRows.push({
        id: `pn-${n.id}`,
        group: 'Notes',
        icon: Notepad,
        title: <Marked text={n.title || 'Untitled note'} terms={terms} />,
        sub: n.body ? <Snip text={n.body} terms={terms} /> : undefined,
        meta: formatListDate(n.updatedAt),
        run: () => go(noteRoute(n.id, trimmed)),
      });
    }
    const taskRows: Row[] = [];
    for (const h of r.task) {
      const t = taskById.get(h.id.slice('task:'.length));
      if (!t) continue;
      taskRows.push({
        id: `pt-${t.id}`,
        group: 'Tasks',
        icon: CheckSquare,
        title: <Marked text={t.title} terms={terms} />,
        meta: COL_LABEL[t.status],
        run: ({ mod }) => {
          if (mod && t.sourceNoteId && noteById.has(t.sourceNoteId)) go(noteRoute(t.sourceNoteId));
          else go(formatRoute({ view: 'board', taskId: t.id }));
        },
      });
    }
    const decisionRows: Row[] = [];
    for (const h of r.decision) {
      const ref = parseDecisionDocId(h.id);
      const n = ref && noteById.get(ref.noteId);
      const d = n && ref ? n.extraction?.decisions.find((x) => x.start === ref.start) : null;
      if (!n || !d || !ref) continue;
      decisionRows.push({
        id: `pd-${n.id}-${d.start}`,
        group: 'Decisions',
        icon: Scales,
        title: <Snip text={d.text} terms={terms} width={60} />,
        meta: n.title || 'Untitled note',
        run: () => go(noteRoute(n.id, null, d.start)),
      });
    }
    return [
      { label: 'Notes', rows: noteRows },
      { label: 'Tasks', rows: taskRows },
      { label: 'Decisions', rows: decisionRows },
    ].filter((g) => g.rows.length > 0);
  }, [trimmed, ready, query, notes, tasks]);

  const flat = useMemo(() => groups.flatMap((g) => g.rows), [groups]);
  const activeIndex = flat.length ? Math.min(active, flat.length - 1) : -1;
  const activeRow = activeIndex >= 0 ? flat[activeIndex] : null;

  // Keep the active row in view (no smooth scroll: palette navigation is never animated).
  useEffect(() => {
    if (!activeRow) return;
    document.getElementById(activeRow.id)?.scrollIntoView({ block: 'nearest' });
  }, [activeRow]);

  function groupStarts(): number[] {
    const starts: number[] = [];
    let i = 0;
    for (const g of groups) {
      starts.push(i);
      i += g.rows.length;
    }
    return starts;
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    const n = flat.length;
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        if (n) setActive((activeIndex + 1) % n);
        return;
      case 'ArrowUp':
        e.preventDefault();
        if (n) setActive((activeIndex - 1 + n) % n);
        return;
      case 'Home':
        if (!n) return;
        e.preventDefault();
        setActive(0);
        return;
      case 'End':
        if (!n) return;
        e.preventDefault();
        setActive(n - 1);
        return;
      case 'Tab': {
        e.preventDefault();
        if (!n) return;
        const starts = groupStarts();
        let g = 0;
        for (let i = 0; i < starts.length; i++) if (starts[i] <= activeIndex) g = i;
        const next = e.shiftKey ? (g - 1 + starts.length) % starts.length : (g + 1) % starts.length;
        setActive(starts[next]);
        return;
      }
      case 'Enter':
        if (e.nativeEvent.isComposing) return;
        e.preventDefault();
        activeRow?.run({ mod: e.metaKey || e.ctrlKey });
        return;
      case 'Escape':
        if (q) {
          // Clear first; preventDefault stops the dialog's cancel so it stays open.
          e.preventDefault();
          e.stopPropagation();
          setQ('');
        }
        return;
    }
  }

  const showSkeleton = trimmed !== '' && !ready && slow;
  const noResults = trimmed !== '' && ready && flat.length === 0;

  return (
    <div className="flex max-h-[480px] flex-col max-md:h-full max-md:max-h-none">
      <h2 id={TITLE_ID} className="sr-only">
        Search
      </h2>
      <div className="relative flex h-14 shrink-0 items-center gap-3 border-b border-line px-4 max-md:pt-[env(safe-area-inset-top)]">
        <MagnifyingGlass size={16} aria-hidden className="shrink-0 text-muted" />
        <input
          ref={inputRef}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={onKeyDown}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          role="combobox"
          aria-label="Search notes, tasks and decisions"
          aria-expanded="true"
          aria-controls={LISTBOX_ID}
          aria-autocomplete="list"
          aria-activedescendant={activeRow?.id}
          autoComplete="off"
          spellCheck={false}
          className="h-full min-w-0 flex-1 bg-transparent text-[16px] leading-7 text-ink outline-none"
        />
        {!q && <RotatingPlaceholder active={focused} />}
        <Kbd keys="Esc" />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {showSkeleton && (
          <div className="flex flex-col gap-1" aria-busy="true">
            <Skeleton className="h-11" label="Indexing notes" />
            <Skeleton className="h-11" />
            <Skeleton className="h-11" />
          </div>
        )}
        {noResults && (
          <div className="pb-8">
            <EmptyState compact icon={MagnifyingGlass} heading={`No results for “${trimmed}”`} body="Try fewer words or a different spelling." />
          </div>
        )}
        <div id={LISTBOX_ID} role="listbox" aria-label="Results">
          {groups.map((g) => (
            <div key={g.label} role="group" aria-labelledby={`pg-${g.label}`} className="pb-2">
              <div id={`pg-${g.label}`} className="px-3 pb-1 pt-2 text-[12px] font-medium leading-4 text-muted">
                {g.label}
              </div>
              {g.rows.map((row) => {
                const i = flat.indexOf(row);
                const on = i === activeIndex;
                const RowIcon = row.icon;
                return (
                  <div
                    key={row.id}
                    id={row.id}
                    role="option"
                    aria-selected={on}
                    onPointerMove={() => {
                      if (!on) setActive(i);
                    }}
                    onPointerDown={(e) => e.preventDefault()}
                    onClick={(e) => row.run({ mod: e.metaKey || e.ctrlKey })}
                    className={cn('flex min-h-11 cursor-default items-center gap-3 rounded-lg px-3 py-1', on && 'bg-sunken')}
                  >
                    <RowIcon size={16} aria-hidden className="shrink-0 text-muted" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[14px] leading-5 text-ink">{row.title}</div>
                      {row.sub && <div className="truncate text-[12px] leading-4 text-muted">{row.sub}</div>}
                    </div>
                    {row.meta && <div className="max-w-[40%] shrink-0 truncate text-[12px] leading-4 text-muted">{row.meta}</div>}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Cmd/Ctrl+K command palette (D-08). Opens instantly (no animation). Hosted by Workspace. */
export function CommandPalette() {
  const { paletteOpen } = useUi();
  return (
    <Dialog open={paletteOpen} onClose={closePalette} labelledBy={TITLE_ID} size="palette" animate={false}>
      <PaletteBody />
    </Dialog>
  );
}
