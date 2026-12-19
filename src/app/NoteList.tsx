import { useMemo, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { CalendarBlank, ListChecks, Microphone, Plus, Scales, UploadSimple, X } from '@phosphor-icons/react';
import { IconButton } from '../components/ui/IconButton.tsx';
import { cn } from '../lib/cn.ts';
import { IMPORT_LABEL } from '../lib/importFile.ts';
import { formatUpcoming, upcomingNotes } from '../lib/calendarNotes.ts';
import { formatListDate, plural, wordCount } from '../lib/format.ts';
import { navigate } from '../lib/router.ts';
import { folderCounts } from '../lib/tags.ts';
import { setFolder, useUi } from '../lib/ui.ts';
import { TagDot } from './NoteTags.tsx';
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
  const { folder } = useUi();
  const all = useMemo(() => sortNotes(notes), [notes]);
  const folders = useMemo(() => folderCounts(notes), [notes]);
  const inFolder = useMemo(() => (folder ? all.filter((n) => n.tags.includes(folder)) : all), [all, folder]);
  // Calendar shells dated in the future sit on top with a Record call to action, soonest first.
  const upcoming = useMemo(() => upcomingNotes(inFolder), [inFolder]);
  const sorted = useMemo(() => {
    const up = new Set(upcoming);
    return up.size ? inFolder.filter((n) => !up.has(n)) : inFolder;
  }, [inFolder, upcoming]);

  function onKeyDown(e: KeyboardEvent<HTMLElement>) {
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
        <span data-tour="capture" className="flex items-center gap-1 rounded-lg">
        <IconButton label="New note" onClick={onNew} className="max-md:size-11">
          <Plus size={16} aria-hidden />
        </IconButton>
        <IconButton label={IMPORT_LABEL} onClick={onImport} className="max-md:size-11">
          <UploadSimple size={16} aria-hidden />
        </IconButton>
        <IconButton label="Record meeting" onClick={onRecord} className="max-md:size-11">
          <Microphone size={16} aria-hidden />
        </IconButton>
        </span>
      </div>
      {folders.length > 0 && (
        <div role="group" aria-label="Folders" className="-mt-2 flex gap-1.5 overflow-x-auto px-4 pb-3 [scrollbar-width:none] md:hidden [&::-webkit-scrollbar]:hidden">
          {folders.map((f) => {
            const on = f.tag === folder;
            return (
              <button
                key={f.tag}
                type="button"
                aria-pressed={on}
                onClick={() => setFolder(on ? null : f.tag)}
                className={cn(
                  'press inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[13px] leading-5',
                  on ? 'border-ink bg-ink text-bg' : 'border-line bg-surface text-ink hover:bg-sunken',
                )}
              >
                <TagDot tag={f.tag} />
                {f.tag}
                <span className={cn('font-mono text-[12px] tabular-nums', on ? 'text-bg/70' : 'text-muted')}>{f.count}</span>
              </button>
            );
          })}
        </div>
      )}
      {folder && (
        <div className="flex items-center gap-2 px-4 pb-2">
          <span className="inline-flex h-7 min-w-0 items-center gap-1.5 rounded-full border border-line bg-surface pl-2.5 pr-0.5 text-[12px] leading-4 text-ink">
            <TagDot tag={folder} />
            <span className="truncate">Folder: {folder}</span>
            <button
              type="button"
              aria-label="Clear folder filter"
              onClick={() => setFolder(null)}
              className="press relative grid size-6 shrink-0 place-items-center rounded-full text-muted hover:bg-sunken hover:text-ink [@media(pointer:coarse)]:after:absolute [@media(pointer:coarse)]:after:-inset-2.5"
            >
              <X size={12} weight="bold" aria-hidden />
            </button>
          </span>
        </div>
      )}
      {all.length === 0 && empty ? (
        <div className="md:hidden">{empty}</div>
      ) : folder && inFolder.length === 0 ? (
        <p className="px-4 py-6 text-[14px] leading-5 text-muted">No notes in this folder.</p>
      ) : (
        <div onKeyDown={onKeyDown} className="flex min-h-0 flex-1 flex-col overflow-y-auto px-2 pb-4">
          {upcoming.length > 0 && (
            <section aria-labelledby="upcoming-heading" className="mb-3">
              <h3 id="upcoming-heading" className="flex items-center gap-1.5 px-3 pb-1 pt-1 text-[12px] font-medium leading-4 text-muted">
                <CalendarBlank size={14} aria-hidden />
                Upcoming meetings
              </h3>
              <ul className="flex flex-col gap-1">
                {upcoming.map((n) => {
                  const active = n.id === activeId;
                  return (
                    <li key={n.id} className={cn('flex items-center gap-1 rounded-lg pr-1.5 transition-colors duration-150', active ? 'bg-sunken' : 'hover:bg-sunken')}>
                      <a
                        href={noteHref(n.id)}
                        data-note-item={n.id}
                        aria-current={active ? 'page' : undefined}
                        onClick={(e) => onClick(e, n.id)}
                        className="press min-w-0 flex-1 rounded-lg p-3 text-ink"
                      >
                        <span className="block truncate text-[14px] font-medium leading-5">{n.title.trim() || 'Untitled meeting'}</span>
                        <span className="block truncate text-[12px] leading-4 text-muted">{formatUpcoming(n.createdAt)}</span>
                      </a>
                      <button
                        type="button"
                        onClick={onRecord}
                        aria-label={`Record ${n.title.trim() || 'meeting'}`}
                        className="press inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-line bg-surface px-3 text-[12px] font-medium leading-4 text-ink hover:border-line-strong max-md:h-11"
                      >
                        <Microphone size={14} aria-hidden />
                        Record
                      </button>
                    </li>
                  );
                })}
              </ul>
              {sorted.length > 0 && <h3 className="px-3 pb-1 pt-4 text-[12px] font-medium leading-4 text-muted">Notes</h3>}
            </section>
          )}
          <ul className="flex flex-col gap-1">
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
        </div>
      )}
    </aside>
  );
}
