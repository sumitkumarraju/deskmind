import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { CaretLeft, DotsThree, Lightning, ListChecks, MagnifyingGlass, Microphone, Notepad, Play, Trash } from '@phosphor-icons/react';
import { HighlightEditor, type SelectSpan } from '../components/HighlightEditor.tsx';
import { Button } from '../components/ui/Button.tsx';
import { Dropzone, useFileDrop } from '../components/ui/Dropzone.tsx';
import { EmptyState } from '../components/ui/EmptyState.tsx';
import { ErrorState } from '../components/ui/ErrorState.tsx';
import { IconButton } from '../components/ui/IconButton.tsx';
import { Kbd } from '../components/ui/Kbd.tsx';
import { SaveIndicator } from '../components/ui/SaveIndicator.tsx';
import { Segmented } from '../components/ui/Segmented.tsx';
import { Skeleton } from '../components/ui/Skeleton.tsx';
import { extract } from '../engine/client.ts';
import type { MeetingResult } from '../engine/types.ts';
import { todayIso } from '../engine/dates.ts';
import { cn } from '../lib/cn.ts';
import { resolveSpan } from '../lib/decisions.ts';
import { checkFile, IMPORT_ACCEPT, IMPORT_LABEL, importMessage, isCalendarFile, MAX_IMPORT_FILES, prepareBody, titleFromFile } from '../lib/importFile.ts';
import { bodyHash, toExtraction } from '../lib/review.ts';
import { navigate, useRoute } from '../lib/router.ts';
import type { Route } from '../lib/routes.ts';
import { CALENDAR_TAG, noteAttendees, toShell, upcomingNotes } from '../lib/calendarNotes.ts';
import { createNote, createNotes, deleteNote, restoreDeleted, saveExtraction, updateNote, useSaveStatus, useWorkspace, type Note } from '../lib/store.ts';
import { toast } from '../lib/toast.ts';
import { hasRevealed, markRevealed } from '../lib/typing.ts';
import { consumeAutoExtract, consumeImportRequest, openPalette, openRecord, requestAutoExtract, requestDemo, useUi } from '../lib/ui.ts';
import { AskPanel } from './AskPanel.tsx';
import { NoteList } from './NoteList.tsx';
import { NoteTags } from './NoteTags.tsx';
import { ReviewPanel } from './ReviewPanel.tsx';
import { SummaryPanel } from './SummaryPanel.tsx';
import { focusNoteItem, noteHref, sortNotes } from './noteNav.ts';

type Tab = 'note' | 'review' | 'summary' | 'ask';
type SideTab = Exclude<Tab, 'note'>;

const SIDE_LABEL: Record<SideTab, string> = { review: 'Review', summary: 'Summary', ask: 'Ask' };

/** Below 1024px the editor is a tab; at lg+ it is always visible, so 'note' shows Review on the right. */
function isDesktop(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(min-width: 1024px)').matches;
}

function NoteTools({ className }: { className?: string }) {
  return (
    <div data-tour="capture" className={cn('flex shrink-0 items-center gap-1', className)}>
      <IconButton label="Record" onClick={openRecord}>
        <Microphone size={16} aria-hidden />
      </IconButton>
      <IconButton label="Search" onClick={openPalette}>
        <MagnifyingGlass size={16} aria-hidden />
      </IconButton>
    </div>
  );
}

// ---------- small environment hooks ----------

function subscribeViewport(cb: () => void): () => void {
  const vv = window.visualViewport;
  vv?.addEventListener('resize', cb);
  window.addEventListener('resize', cb);
  return () => {
    vv?.removeEventListener('resize', cb);
    window.removeEventListener('resize', cb);
  };
}

/** On-screen keyboard heuristic for mobile: the visual viewport shrinks below 75% of the layout viewport. */
function useKeyboardOpen(): boolean {
  return useSyncExternalStore(
    subscribeViewport,
    () => !!window.visualViewport && window.visualViewport.height < 0.75 * window.innerHeight,
    () => false,
  );
}

function isMobile(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 767px)').matches;
}

// ---------- overflow menu ----------

function NoteMenu({ onDelete, className }: { onDelete(): void; className?: string }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const item = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return undefined;
    item.current?.focus();
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open]);

  return (
    <div
      ref={root}
      className={cn('relative', className)}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open) {
          e.stopPropagation();
          setOpen(false);
          trigger.current?.focus();
        }
      }}
    >
      <IconButton
        ref={trigger}
        label="Note actions"
        aria-haspopup="menu"
        aria-expanded={open}
        tooltip={!open}
        onClick={() => setOpen((v) => !v)}
        className="max-md:size-11"
      >
        <DotsThree size={16} weight="bold" aria-hidden />
      </IconButton>
      {open && (
        <div role="menu" aria-label="Note actions" className="absolute right-0 top-full z-50 mt-1 min-w-44 rounded-xl border border-line bg-surface p-1 shadow-popover">
          <button
            ref={item}
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onDelete();
            }}
            className="press flex h-9 w-full items-center gap-2 rounded-lg px-3 text-left text-[14px] leading-5 text-danger hover:bg-danger-soft [@media(pointer:coarse)]:h-11"
          >
            <Trash size={16} aria-hidden />
            Delete note
          </button>
        </div>
      )}
    </div>
  );
}

// ---------- extraction state ----------

type ExState = {
  noteId: string | null;
  status: 'idle' | 'pending' | 'done' | 'error';
  result: MeetingResult | null;
  /** bodyHash of the text `result` was extracted from. */
  hash: number | null;
  errorKind: 'engine' | 'note' | null;
  revealKey: string | null;
  /** Editor marks fade in on the typing stagger (first reveal only). */
  animate: boolean;
  /** Background rebuild of cached results: no pending label, no skeleton, no tab switch. */
  silent: boolean;
};

const ENGINE_ERROR = /^(extraction worker|Web Workers are not available|extraction timed out)/;
const SKELETON_AFTER_MS = 150;
const SKELETON_HOLD_MS = 300;

// Full results per note for this tab session, so switching notes never re-extracts or retypes.
const resultCache = new Map<string, { result: MeetingResult; hash: number; revealKey: string }>();
let jumpNonce = 0;

function idleState(noteId: string | null): ExState {
  return { noteId, status: 'idle', result: null, hash: null, errorKind: null, revealKey: null, animate: false, silent: false };
}

function restoreState(noteId: string | null): ExState {
  const cached = noteId ? resultCache.get(noteId) : undefined;
  if (!cached) return idleState(noteId);
  markRevealed(cached.revealKey); // a note switch completes typing; never retype
  return { noteId, status: 'done', result: cached.result, hash: cached.hash, errorKind: null, revealKey: cached.revealKey, animate: false, silent: false };
}

function meetingDateOf(note: Note): string {
  const created = new Date(note.createdAt);
  return Number.isNaN(created.getTime()) ? todayIso() : todayIso(created);
}

/** `?d=` selects the saved decision span (re-found by text if the note changed); `?q=` the first hit of the first query word. */
function routeJump(route: Route, note: Note | null): { start: number; end: number } | null {
  if (route.view !== 'note' || !note) return null;
  if (route.decisionStart !== null && note.extraction) {
    const d = note.extraction.decisions.find((x) => x.start === route.decisionStart);
    if (d) {
      const span = resolveSpan(note.body, bodyHash(note.body), note.extraction.bodyHash, d);
      if (span) return span;
    }
  }
  if (route.query) {
    const word = route.query.trim().split(/\s+/)[0]?.toLowerCase() ?? '';
    const body = note.body.toLowerCase();
    const i = word && body.length === note.body.length ? body.indexOf(word) : -1;
    if (i >= 0) return { start: i, end: i + word.length };
  }
  return null;
}

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function ReviewSkeleton() {
  return (
    <div aria-hidden className="flex flex-col gap-2">
      <Skeleton className="mb-2 h-3.5 w-1/2" />
      {[0, 1, 2].map((i) => (
        <div key={i} className="rounded-xl border border-line bg-surface p-3">
          <Skeleton className="h-3.5 w-4/5" />
          <div className="mt-3 flex items-center gap-2">
            <Skeleton className="size-6 rounded-full" />
            <Skeleton className="h-3 w-16" />
            <Skeleton className="h-3 w-12" />
          </div>
        </div>
      ))}
    </div>
  );
}

// ---------- view ----------

export function NotesView({ onOpenBoard }: { onOpenBoard: () => void }) {
  const { notes, members, tasks } = useWorkspace();
  const { status: saveStatus } = useSaveStatus();
  const { importPending, autoExtract } = useUi();
  const route = useRoute();
  const keyboardOpen = useKeyboardOpen();

  const activeId = route.view === 'note' ? route.id : null;
  const note = activeId ? (notes.find((n) => n.id === activeId) ?? null) : null;
  const sorted = useMemo(() => sortNotes(notes), [notes]);

  const [tab, setTab] = useState<Tab>('note');
  const [ex, setEx] = useState<ExState>(() => idleState(null));
  const [skeleton, setSkeleton] = useState(false);
  const [jump, setJump] = useState<SelectSpan | null>(null);
  const request = useRef(0);
  const handledFor = useRef<string | null>(null);

  const fileInput = useRef<HTMLInputElement>(null);
  const titleInput = useRef<HTMLInputElement>(null);
  const focusTitleFor = useRef<string | null>(null);

  // Route-driven resets, adjusted during render (no effect round-trip). `undefined`/`null`
  // initial values make the first render apply them too (fresh mount from another view).
  const [seenNoteId, setSeenNoteId] = useState<string | null | undefined>(undefined);
  if (seenNoteId !== activeId) {
    setSeenNoteId(activeId);
    setTab('note');
    setEx(restoreState(activeId));
    setSkeleton(false);
    setJump(null);
  }
  const [seenRoute, setSeenRoute] = useState<Route | null>(null);
  if (seenRoute !== route) {
    setSeenRoute(route);
    const span = routeJump(route, note);
    if (span) {
      setJump({ ...span, nonce: ++jumpNonce });
      setTab('note');
    }
  }

  // A note switch discards any in-flight extraction.
  useEffect(() => {
    request.current++;
  }, [activeId]);

  const currentHash = useMemo(() => (note ? bodyHash(note.body) : null), [note]);
  const mine = note !== null && ex.noteId === note.id;
  const result = mine ? ex.result : null;
  const stale = result !== null && ex.hash !== currentHash;
  const busy = mine && ex.status === 'pending' && !ex.silent;

  // Auto-extract after import/record (consume once), else silently rebuild cached results
  // (about 6 ms) for an unchanged note so they show without retyping (D-15 skip rule).
  const noteId = note?.id ?? null;
  useEffect(() => {
    if (!note) {
      handledFor.current = null;
      return;
    }
    if (consumeAutoExtract(note.id)) {
      handledFor.current = note.id;
      void runExtract(note, false);
      return;
    }
    if (handledFor.current === note.id) return;
    handledFor.current = note.id;
    if (!resultCache.has(note.id) && note.extraction && note.extraction.bodyHash === bodyHash(note.body)) void runExtract(note, true);
    // Runs per note activation and per auto-extract request only; `note` edits must not re-trigger it.
  }, [noteId, autoExtract]); // eslint-disable-line react-hooks/exhaustive-deps

  // Import requests from the palette, shell or record dialog: consume once after navigation.
  useEffect(() => {
    if (consumeImportRequest()) fileInput.current?.click();
  }, [importPending]);

  // New note: focus and select the title once the note has rendered (after the shell's h1 focus).
  useEffect(() => {
    if (!note || focusTitleFor.current !== note.id) return undefined;
    focusTitleFor.current = null;
    const raf = requestAnimationFrame(() => {
      titleInput.current?.focus();
      titleInput.current?.select();
    });
    return () => cancelAnimationFrame(raf);
  }, [note]);

  // ---------- CRUD ----------

  function newNote() {
    const created = createNote('Untitled note', '');
    focusTitleFor.current = created.id;
    navigate(noteHref(created.id));
  }

  function removeNote(id: string) {
    const index = sorted.findIndex((n) => n.id === id);
    const next = sorted[index + 1] ?? sorted[index - 1] ?? null;
    const removed = deleteNote(id);
    if (!removed) return;
    navigate(next && !isMobile() ? noteHref(next.id) : '/app');
    if (next) requestAnimationFrame(() => focusNoteItem(next.id));
    toast({
      text: `Deleted “${removed.title.trim() || 'Untitled note'}”`,
      action: {
        label: 'Undo',
        onClick: () => {
          if (restoreDeleted()) navigate(noteHref(removed.id));
        },
      },
    });
  }

  // ---------- import (D-02) ----------

  async function importFiles(list: File[]) {
    if (list.length === 0) return;
    if (list.length > MAX_IMPORT_FILES) toast({ text: importMessage('too-many', '') });
    let lastId: string | null = null;
    let calendarId: string | null = null;
    let imported = 0;
    for (const file of list.slice(0, MAX_IMPORT_FILES)) {
      const check = checkFile(file.name, file.size); // before reading, so a huge file never enters memory
      if (check.ok === false) {
        toast({ text: importMessage(check.problem, file.name, file.size), tone: 'error' });
        continue;
      }
      let text: string;
      try {
        text = await file.text();
      } catch {
        toast({ text: importMessage('read', file.name), tone: 'error' });
        continue;
      }
      const body = prepareBody(text);
      if (body.ok === false) {
        toast({ text: importMessage('empty', file.name), tone: 'error' });
        continue;
      }
      if (isCalendarFile(file.name)) {
        const shellId = await importCalendar(file.name, body.body);
        if (shellId) calendarId = shellId;
        continue;
      }
      lastId = createNote(titleFromFile(file.name), body.body).id;
      imported++;
    }
    if (imported >= 2) toast({ text: `Imported ${imported} files` });
    if (lastId) {
      requestAutoExtract(lastId);
      navigate(noteHref(lastId));
    } else if (calendarId) navigate(noteHref(calendarId));
  }

  /** .ics: one meeting shell per event (no extraction yet). Returns the note to open. */
  async function importCalendar(name: string, text: string): Promise<string | null> {
    const { parseCalendar } = await import('../lib/calendar.ts'); // parser loads on first calendar import only
    const { events, truncated } = parseCalendar(text);
    if (events.length === 0) {
      toast({ text: `No meetings found in “${name}”. Export an .ics file from Google Calendar, Outlook or Apple Calendar.`, tone: 'error' });
      return null;
    }
    const created = createNotes(events.map((e) => toShell(e)));
    const up = upcomingNotes(created);
    const n = created.length;
    toast({
      text: `Imported ${n} ${n === 1 ? 'meeting' : 'meetings'}${up.length ? `, ${up.length} upcoming` : ''}${truncated ? ` (the first ${n})` : ''}`,
    });
    return (up[0] ?? created[0]).id;
  }

  const drop = useFileDrop((files) => void importFiles(files));
  const { active: dropActive, cancel: cancelDrop } = drop;
  useEffect(() => {
    if (!dropActive) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') cancelDrop();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dropActive, cancelDrop]);

  // ---------- extraction (D-09) ----------

  async function runExtract(target: Note | null = note, silent = false) {
    if (!target || !target.body.trim()) return;
    if (!silent && busy && ex.noteId === target.id) return; // repeated ⌘↵ while pending
    const id = ++request.current;
    const body = target.body;
    const hash = bodyHash(body);
    setEx((prev) => ({ ...(prev.noteId === target.id ? prev : idleState(target.id)), status: 'pending', errorKind: null, silent }));
    // Skeleton only after 150 ms of pending work, then held for at least 300 ms once shown.
    let shownAt = 0;
    const timer = silent
      ? undefined
      : setTimeout(() => {
          if (request.current !== id) return;
          shownAt = performance.now();
          setSkeleton(true);
        }, SKELETON_AFTER_MS);
    try {
      // Calendar attendees count as known names for owner resolution, like the team roster.
      const attendees = target.tags.includes(CALENDAR_TAG) ? noteAttendees(body) : [];
      const roster = attendees.length ? [...new Set([...members, ...attendees])] : members;
      const r = await extract(body, { roster, meetingDate: meetingDateOf(target) });
      clearTimeout(timer);
      if (shownAt) await wait(SKELETON_HOLD_MS - (performance.now() - shownAt));
      if (id !== request.current) return;
      saveExtraction(target.id, toExtraction(r, body));
      const revealKey = `${target.id}:${hash}`;
      if (silent) markRevealed(revealKey);
      resultCache.set(target.id, { result: r, hash, revealKey });
      setEx({ noteId: target.id, status: 'done', result: r, hash, errorKind: null, revealKey, animate: !hasRevealed(revealKey), silent: false });
      if (!silent && !isDesktop()) setTab('review'); // below 1024px the switcher moves to Review once results land
    } catch (err) {
      clearTimeout(timer);
      if (id !== request.current) return;
      if (silent) {
        setEx(idleState(target.id)); // a failed background rebuild just leaves the panel idle
        return;
      }
      const message = err instanceof Error ? err.message : String(err);
      setEx({ ...idleState(target.id), status: 'error', errorKind: ENGINE_ERROR.test(message) ? 'engine' : 'note' });
    } finally {
      if (id === request.current) setSkeleton(false);
    }
  }

  function selectDecision(span: { start: number; end: number }) {
    setJump({ ...span, nonce: ++jumpNonce });
    setTab('note');
  }

  /** Summary / Ask / Key moments: select the span in the editor; below lg switch to it. */
  function jumpTo(start: number, end: number) {
    setJump({ start, end, nonce: ++jumpNonce });
    if (!isDesktop()) setTab('note');
  }

  // ---------- review panel content ----------

  function renderReview(n: Note): ReactNode {
    if (skeleton) return <ReviewSkeleton />;
    if (mine && ex.status === 'error') {
      return ex.errorKind === 'engine' ? (
        <ErrorState
          compact
          heading="The extraction engine stopped"
          body="It runs in a background worker in this tab. Restart it and try again. Your note is saved."
          actions={<Button onClick={() => void runExtract()}>Restart engine</Button>}
        />
      ) : (
        <ErrorState
          compact
          heading="Could not extract tasks"
          body="Something in this note stopped the engine. Edit the note or try again."
          actions={<Button onClick={() => void runExtract()}>Try again</Button>}
        />
      );
    }
    if (result && ex.revealKey) {
      return (
        <ReviewPanel
          key={n.id}
          note={n}
          result={result}
          revealKey={ex.revealKey}
          stale={stale}
          members={members}
          tasks={tasks}
          onSelectDecision={selectDecision}
          onOpenBoard={onOpenBoard}
        />
      );
    }
    const changed = n.extraction !== null && n.extraction.bodyHash !== currentHash;
    return (
      <>
        {changed && <p className="text-[12px] leading-4 text-muted">Note changed since extraction. Extract again to refresh.</p>}
        <EmptyState
          compact
          icon={ListChecks}
          heading="Tasks appear here"
          body="Extract tasks to see owners, due dates and decisions. It runs in this tab and takes under a second."
          actions={<Kbd keys="mod enter" />}
        />
      </>
    );
  }

  // ---------- render ----------

  const onHome = route.view === 'home';
  const emptyAll = (
    <EmptyState
      icon={Notepad}
      heading="No notes yet"
      body="Paste meeting notes, import a transcript file or record a meeting. Deskmind finds the tasks on this device."
      actions={
        <>
          <Button variant="ink" onClick={newNote}>
            New note
          </Button>
          <Button variant="secondary" onClick={() => fileInput.current?.click()}>
            {IMPORT_LABEL}
          </Button>
          <Button variant="secondary" onClick={openRecord}>
            Record meeting
          </Button>
          <Button variant="primary" icon={<Play size={14} weight="fill" aria-hidden />} onClick={requestDemo}>
            Try the demo
          </Button>
        </>
      }
    />
  );

  let main: ReactNode;
  if (!note) {
    const missing = route.view === 'note';
    main = (
      <section className={cn('min-h-0 overflow-y-auto pb-8 md:col-start-2 md:row-span-2 md:row-start-1 lg:col-span-2', onHome && 'max-md:hidden')}>
        <h1 tabIndex={-1} className="sr-only">
          {missing ? 'Note not found' : 'Notes'}
        </h1>
        {missing ? (
          <EmptyState
            icon={Notepad}
            heading="This note does not exist"
            body="It may have been deleted. Pick another note from the list."
            actions={
              <Button variant="secondary" onClick={() => navigate('/app')}>
                Go to notes
              </Button>
            }
          />
        ) : notes.length === 0 ? (
          emptyAll
        ) : null}
      </section>
    );
  } else {
    const count = result?.actions.length;
    const side: SideTab = tab === 'note' ? 'review' : tab;
    main = (
      <>
        {/* Header: mobile top bar, title row, Note | Review switcher */}
        <header className="flex min-w-0 flex-col border-b border-line md:col-start-2 md:row-start-1">
          <div className="flex h-14 shrink-0 items-center gap-1 border-b border-line px-2 pt-[env(safe-area-inset-top)] md:hidden">
            <Button variant="ghost" size="lg" icon={<CaretLeft size={16} aria-hidden />} onClick={() => navigate('/app')} className="px-2 text-ink">
              Notes
            </Button>
            <span className="flex-1" />
            <NoteTools />
            <SaveIndicator status={saveStatus} />
            <NoteMenu onDelete={() => removeNote(note.id)} />
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 px-4 py-2">
            <h1 tabIndex={-1} className="sr-only">
              {note.title.trim() || 'Untitled note'}
            </h1>
            <input
              ref={titleInput}
              aria-label="Note title"
              value={note.title}
              placeholder="Untitled note"
              onChange={(e) => updateNote(note.id, { title: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  void runExtract();
                }
              }}
              className="h-9 min-w-[8rem] flex-1 truncate rounded-lg bg-transparent text-[16px] font-medium leading-6 text-ink outline-none placeholder:text-muted md:text-[20px] md:tracking-[-0.01em]"
            />
            <div className="ml-auto hidden shrink-0 items-center gap-2 md:flex">
              <NoteTools className="max-lg:hidden" />
              <SaveIndicator status={saveStatus} />
              <NoteMenu onDelete={() => removeNote(note.id)} />
              <Button
                variant="primary"
                kbd="mod enter"
                icon={<Lightning size={14} weight="fill" aria-hidden />}
                disabled={!note.body.trim() || busy}
                onClick={() => void runExtract()}
              >
                <span className="lg:max-xl:sr-only">{busy ? 'Extracting…' : 'Extract tasks'}</span>
              </Button>
            </div>
          </div>
          <div className="px-4 pb-2">
            <NoteTags note={note} />
          </div>
          <div className="flex items-center gap-2 px-4 pb-2 lg:hidden">
            <div data-tour="review" className="min-w-0 flex-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <Segmented<Tab>
                label="Show"
                layoutId="note-tabs"
                value={tab}
                onChange={setTab}
                options={[
                  { value: 'note', label: 'Transcript' },
                  { value: 'review', label: 'Review', count },
                  { value: 'summary', label: 'Summary' },
                  { value: 'ask', label: 'Ask' },
                ]}
                className="min-w-full md:min-w-0"
              />
            </div>
            <NoteTools className="max-md:hidden" />
          </div>
        </header>

        {/* Editor */}
        <section aria-label="Note" className={cn('flex min-h-0 min-w-0 flex-col md:col-start-2 md:row-start-2', tab !== 'note' && 'max-lg:hidden')}>
          <HighlightEditor
            label="Note body"
            value={note.body}
            onChange={(body) => updateNote(note.id, { body })}
            result={result}
            stale={stale}
            animateMarks={mine && ex.animate}
            selectSpan={jump}
            placeholder="Paste a transcript or start typing. Lines like “Priya will send the deck by Friday” become tasks."
            onSubmit={() => void runExtract()}
            className="min-h-0 flex-1"
          />
        </section>

        {/* Review panel */}
        <aside
          data-tour="review"
          aria-label={SIDE_LABEL[side]}
          className={cn(
            '@container min-h-0 overflow-y-auto p-4 md:col-start-2 md:row-start-2 lg:col-start-3 lg:row-span-2 lg:row-start-1 lg:border-l lg:border-line',
            tab === 'note' && 'max-lg:hidden',
          )}
        >
          <div className="mb-4 max-lg:hidden">
            <Segmented<SideTab>
              label="Panel"
              layoutId="note-side-tabs"
              value={side}
              onChange={setTab}
              options={[
                { value: 'review', label: 'Review', count },
                { value: 'summary', label: 'Summary' },
                { value: 'ask', label: 'Ask' },
              ]}
              className="w-full"
            />
          </div>
          <p className="sr-only" aria-live="polite">
            {skeleton ? 'Extracting tasks' : ''}
          </p>
          {side === 'review' && renderReview(note)}
          {side === 'summary' && (
            <SummaryPanel note={note} result={result} tasks={tasks} onJump={jumpTo} onOpenReview={() => setTab('review')} />
          )}
          {side === 'ask' && <AskPanel body={note.body} result={result} onJump={jumpTo} />}
        </aside>

        {/* Mobile sticky action bar */}
        {/* On the Review tab with results, the review panel's sticky footer (Add N tasks) takes this place. */}
        {!keyboardOpen && !(tab === 'review' && result && result.actions.length > 0) && (
          <div className="border-t border-line bg-bg p-4 pb-[calc(16px+env(safe-area-inset-bottom))] md:hidden">
            <Button
              variant="primary"
              size="lg"
              className="w-full"
              icon={<Lightning size={14} weight="fill" aria-hidden />}
              disabled={!note.body.trim() || busy}
              onClick={() => void runExtract()}
            >
              {busy ? 'Extracting…' : 'Extract tasks'}
            </Button>
          </div>
        )}
      </>
    );
  }

  return (
    <div
      {...drop.bind}
      className="relative grid min-h-0 flex-1 grid-cols-1 grid-rows-[auto_minmax(0,1fr)_auto] md:grid-rows-[auto_minmax(0,1fr)] md:max-lg:grid-cols-[240px_minmax(0,1fr)] lg:max-xl:grid-cols-[208px_minmax(0,1fr)_300px] xl:max-[1440px]:grid-cols-[240px_minmax(0,1fr)_400px] min-[1440px]:grid-cols-[260px_minmax(0,1fr)_520px]"
    >
      <input
        ref={fileInput}
        type="file"
        multiple
        accept={IMPORT_ACCEPT}
        tabIndex={-1}
        aria-hidden
        className="hidden"
        onChange={(e) => {
          const files = Array.from(e.currentTarget.files ?? []);
          e.currentTarget.value = ''; // picking the same file again still fires change
          void importFiles(files);
        }}
      />
      <NoteList
        notes={notes}
        activeId={activeId}
        onNew={newNote}
        onImport={() => fileInput.current?.click()}
        onRecord={openRecord}
        fullWidth={onHome}
        empty={emptyAll}
        className={cn('md:col-start-1 md:row-span-2 md:row-start-1 md:border-r md:border-line', onHome ? 'max-md:row-span-3' : 'max-md:hidden')}
      />
      {main}
      <Dropzone active={drop.active} heading={IMPORT_LABEL} caption="Zoom, Meet or Teams .vtt or .txt, .srt, .md or a calendar .ics, up to 2 MB" />
    </div>
  );
}
