import { useId, useMemo, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { CalendarBlank, CaretDown, Microphone, Notepad, Plus, UploadSimple } from '@phosphor-icons/react';
import { IconButton } from '../components/ui/IconButton.tsx';
import { Menu, MenuItem } from '../components/ui/Menu.tsx';
import { cn } from '../lib/cn.ts';
import { IMPORT_LABEL } from '../lib/importFile.ts';
import { formatUpcoming, upcomingNotes } from '../lib/calendarNotes.ts';
import { navigate } from '../lib/router.ts';
import { folderCounts } from '../lib/tags.ts';
import { openRecordForMeeting, openSchedule, setFolder, useUi } from '../lib/ui.ts';
import { meetingLink } from '../lib/schedule.ts';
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
  /** Desktop sidebar: the folder filter is a menu in the heading row. */
  sidebar?: boolean;
  onFolderPick?(tag: string | null): void;
  /** Shown instead of the list when there are no notes (mobile only; the main column has its own). */
  empty?: ReactNode;
  className?: string;
};

const MAX_FOLDERS = 8;

function Count({ n }: { n: number }) {
  return <span className="font-mono text-[12px] tabular-nums leading-4 text-muted">{n}</span>;
}

export function NoteList({ notes, activeId, onNew, onImport, onRecord, fullWidth, sidebar, onFolderPick, empty, className }: Props) {
  const upcomingId = useId();
  const { folder } = useUi();
  const all = useMemo(() => sortNotes(notes), [notes]);
  const folders = useMemo(() => {
    const list = folderCounts(notes);
    // Keep the active folder pickable (so it can be cleared) after its last note is gone.
    return folder && !list.some((f) => f.tag === folder) ? [{ tag: folder, count: 0 }, ...list] : list;
  }, [notes, folder]);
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

  const pick = (tag: string | null) => {
    setFolder(tag);
    onFolderPick?.(tag);
  };

  // The sidebar sits on the sunken backdrop, so its rows tint with ink instead of the sunken token.
  const rowRound = sidebar ? 'rounded-full' : 'rounded-lg';
  const rowOn = sidebar ? 'bg-ink/[0.07]' : 'bg-sunken';
  const rowHover = sidebar ? 'hover:bg-ink/5' : 'hover:bg-sunken';
  const rowPad = sidebar ? 'px-3 py-2.5' : 'p-3';

  const Heading = fullWidth ? 'h1' : 'h2';

  return (
    <section aria-label="Notes" className={cn('flex min-h-0 flex-col', className)}>
      <div className={cn('flex items-center gap-1', sidebar ? 'pb-1 pl-2' : 'p-4 md:px-3 md:py-3')}>
        {folders.length > 0 && (
          <Menu
            label="Folder"
            className="-ml-1 min-w-0 flex-1 max-md:hidden"
            panelClassName="left-0 top-full mt-1 w-56"
            trigger={(t) => (
              <button
                {...t}
                type="button"
                aria-label={`Folder filter: ${folder ?? 'All notes'}`}
                className="press flex h-8 max-w-full items-center gap-1.5 rounded-lg px-2 text-[13px] font-medium leading-5 text-muted hover:bg-ink/5 hover:text-ink"
              >
                {folder && <TagDot tag={folder} />}
                <span className="truncate first-letter:uppercase">{folder ?? 'All notes'}</span>
                <CaretDown size={12} weight="bold" aria-hidden className="shrink-0" />
              </button>
            )}
          >
            <MenuItem checked={folder === null} onSelect={() => pick(null)} trailing={<Count n={notes.length} />}>
              All notes
            </MenuItem>
            {folders.slice(0, MAX_FOLDERS).map((f) => (
              <MenuItem key={f.tag} checked={f.tag === folder} onSelect={() => pick(f.tag)} icon={<TagDot tag={f.tag} />} trailing={<Count n={f.count} />}>
                <span className="block truncate first-letter:uppercase">{f.tag}</span>
              </MenuItem>
            ))}
          </Menu>
        )}
        <Heading
          tabIndex={fullWidth ? -1 : undefined}
          className={`min-w-0 flex-1 truncate text-[13px] font-medium leading-5 text-ink outline-none md:text-muted max-md:text-[24px] max-md:leading-8 max-md:tracking-[-0.02em] ${folders.length > 0 ? ' md:sr-only' : ' md:pl-2'}`}
        >
          Notes
        </Heading>
        {/* The desktop sidebar and the phone tab bar have their own Record button. */}
        <span className="flex items-center gap-1">
          {!sidebar && (
            <IconButton label="Record a meeting" data-tour="capture" onClick={onRecord} className="max-md:hidden">
              <Microphone size={16} aria-hidden />
            </IconButton>
          )}
          <Menu
            label="Add"
            panelClassName="right-0 top-full mt-1 w-72 max-w-[calc(100vw-32px)]"
            trigger={(t) => (
              <IconButton {...t} label="Add a note" tooltip={!t['aria-expanded']} className="max-md:size-11">
                <Plus size={16} aria-hidden />
              </IconButton>
            )}
          >
            <MenuItem icon={<Notepad size={16} aria-hidden />} onSelect={onNew}>
              New note
            </MenuItem>
            <MenuItem icon={<CalendarBlank size={16} aria-hidden />} onSelect={openSchedule}>
              Schedule a meeting or task
            </MenuItem>
            <MenuItem icon={<UploadSimple size={16} aria-hidden />} onSelect={onImport}>
              {IMPORT_LABEL}
            </MenuItem>
          </Menu>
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
                onClick={() => pick(on ? null : f.tag)}
                className={cn(
                  'press inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[13px] leading-5',
                  on ? 'border-ink bg-ink text-bg' : 'border-line bg-surface text-ink hover:bg-sunken',
                )}
              >
                <TagDot tag={f.tag} />
                <span className="inline-block first-letter:uppercase">{f.tag}</span>
                <span className={cn('font-mono text-[12px] tabular-nums', on ? 'text-bg/70' : 'text-muted')}>{f.count}</span>
              </button>
            );
          })}
        </div>
      )}
      {all.length === 0 && empty ? (
        <div className="md:hidden">{empty}</div>
      ) : folder && inFolder.length === 0 ? (
        <p className="px-4 py-6 text-[14px] leading-5 text-muted">No notes in this folder.</p>
      ) : (
        <div onKeyDown={onKeyDown} className={cn('flex min-h-0 flex-1 flex-col overflow-y-auto pb-4', sidebar ? '-mx-1 px-1' : 'px-2')}>
          {upcoming.length > 0 && (
            <section aria-labelledby={upcomingId} className="mb-3">
              <h3 id={upcomingId} className="flex items-center gap-1.5 px-3 pb-1 pt-1 text-[12px] font-medium leading-4 text-muted">
                <CalendarBlank size={14} aria-hidden />
                Upcoming meetings
              </h3>
              <ul className="flex flex-col gap-1">
                {upcoming.map((n) => {
                  const active = n.id === activeId;
                  return (
                    <li key={n.id} className={cn('flex items-center gap-1 pr-1.5 transition-colors duration-150', rowRound, active ? rowOn : rowHover)}>
                      <a
                        href={noteHref(n.id)}
                        data-note-item={n.id}
                        aria-current={active ? 'page' : undefined}
                        onClick={(e) => onClick(e, n.id)}
                        className={cn('press min-w-0 flex-1 text-ink', rowRound, rowPad)}
                      >
                        <span className="block truncate text-[14px] font-medium leading-5">{n.title.trim() || 'Untitled meeting'}</span>
                        <span className="block truncate text-[12px] leading-4 text-muted">{formatUpcoming(n)}</span>
                      </a>
                      <button
                        type="button"
                        onClick={() => openRecordForMeeting({ id: n.id, mode: n.plan ?? (meetingLink(n.body) ? 'call' : 'mic'), auto: false })}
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
                      'press block text-ink transition-colors duration-150',
                      rowRound,
                      rowPad,
                      active ? rowOn : rowHover,
                    )}
                  >
                    <span className="block truncate text-[14px] leading-5">{n.title.trim() || 'Untitled note'}</span>
                  </a>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
