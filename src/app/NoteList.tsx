import { useMemo, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { ListChecks, Microphone, Plus, Scales, UploadSimple } from '@phosphor-icons/react';
import { IconButton } from '../components/ui/IconButton.tsx';
import { cn } from '../lib/cn.ts';
import { formatListDate, plural, wordCount } from '../lib/format.ts';
import { navigate } from '../lib/router.ts';
import { noteHref, sortNotes } from './noteNav.ts';
import type { Note } from '../lib/store.ts';

type Props = {
  notes: Note[];
  activeId: string | null;
  onNew(): void;
  onImport(): void;
  onRecord(): void;
  /** `/app` route: the list is the page (mobile), so its heading is the view h1. */
  fullWidth?: boolean;
  /** Shown instead of the list when there are no notes (mobile only; the main column has its own). */
  empty?: ReactNode;
  className?: string;
};

export function NoteList({ notes, activeId, onNew, onImport, onRecord, fullWidth, empty, className }: Props) {
  const sorted = useMemo(() => sortNotes(notes), [notes]);

  function onKeyDown(e: KeyboardEvent<HTMLUListElement>) {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[data-note-item]'));
    const i = items.indexOf(document.activeElement as HTMLElement);
    if (i < 0) return;
    e.preventDefault();
    const next = e.key === 'ArrowDown' ? Math.min(items.length - 1, i + 1) : Math.max(0, i - 1);
    items[next].focus();
  }

  function onClick(e: MouseEvent<HTMLAnchorElement>, id: string) {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; // let the browser open new tabs
    e.preventDefault();
    navigate(noteHref(id));
  }

  const Heading = fullWidth ? 'h1' : 'h2';

  return (
    <aside aria-label="Notes" className={cn('flex min-h-0 flex-col bg-bg', className)}>
      <div className="flex items-center gap-1 p-4">
        <Heading
          tabIndex={fullWidth ? -1 : undefined}
          className="min-w-0 flex-1 truncate text-[12px] font-medium leading-4 text-muted outline-none max-md:text-[20px] max-md:leading-6 max-md:tracking-[-0.01em] max-md:text-ink"
        >
          Notes
        </Heading>
        <IconButton label="New note" onClick={onNew} className="max-md:size-11">
          <Plus size={16} aria-hidden />
        </IconButton>
        <IconButton label="Import file" onClick={onImport} className="max-md:size-11">
          <UploadSimple size={16} aria-hidden />
        </IconButton>
        <IconButton label="Record meeting" onClick={onRecord} className="max-md:size-11">
          <Microphone size={16} aria-hidden />
        </IconButton>
      </div>
      {sorted.length === 0 && empty ? (
        <div className="md:hidden">{empty}</div>
      ) : (
        <ul onKeyDown={onKeyDown} className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-2 pb-4">
          {sorted.map((n) => {
            const active = n.id === activeId;
            return (
              <li key={n.id}>
                <a
                  href={noteHref(n.id)}
                  data-note-item={n.id}
                  aria-current={active ? 'page' : undefined}
                  onClick={(e) => onClick(e, n.id)}
                  className={cn(
                    'press flex items-start gap-2 rounded-lg p-3 transition-colors duration-150',
                    active ? 'bg-sunken text-ink' : 'text-ink hover:bg-sunken',
                  )}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-medium leading-5">{n.title.trim() || 'Untitled note'}</span>
                    <span className="block truncate text-[12px] leading-4 text-muted">
                      {formatListDate(n.updatedAt)} · {plural(wordCount(n.body), 'word', 'words')}
                    </span>
                  </span>
                  {n.extraction && (
                    <span className="flex shrink-0 items-center gap-2 pt-0.5 font-mono text-[12px] leading-4 tabular-nums text-muted">
                      <span className="flex items-center gap-1">
                        <ListChecks size={14} aria-hidden />
                        <span className="sr-only">Tasks</span>
                        {n.extraction.actionCount}
                      </span>
                      <span className="flex items-center gap-1">
                        <Scales size={14} aria-hidden />
                        <span className="sr-only">Decisions</span>
                        {n.extraction.decisions.length}
                      </span>
                    </span>
                  )}
                </a>
              </li>
            );
          })}
        </ul>
      )}
    </aside>
  );
}
