import { lazy, Suspense, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { CaretLeft, DotsThree, FileText, FolderPlus, Lightning, ListChecks, MagnifyingGlass, Microphone, Notepad, Play, SidebarSimple, Trash, UploadSimple } from '@phosphor-icons/react';
import { HighlightEditor, type SelectSpan } from '../components/HighlightEditor.tsx';
import { Button } from '../components/ui/Button.tsx';
import { Dropzone, useFileDrop } from '../components/ui/Dropzone.tsx';
import { EmptyState } from '../components/ui/EmptyState.tsx';
import { ErrorState } from '../components/ui/ErrorState.tsx';
import { IconButton } from '../components/ui/IconButton.tsx';
import { Kbd } from '../components/ui/Kbd.tsx';
import { Menu, MenuItem } from '../components/ui/Menu.tsx';
import { SaveIndicator } from '../components/ui/SaveIndicator.tsx';
import { Segmented } from '../components/ui/Segmented.tsx';
import { Skeleton } from '../components/ui/Skeleton.tsx';
import type { MeetingResult } from '../engine/types.ts';
import { cn } from '../lib/cn.ts';
import { resolveSpan } from '../lib/decisions.ts';
import { checkFile, decodeText, IMPORT_ACCEPT, IMPORT_LABEL, importMessage, isCalendarFile, MAX_IMPORT_FILES, prepareBody, titleFromFile } from '../lib/importFile.ts';
import { readMeeting } from './readMeeting.ts';
import { buildReport, type Report } from '../lib/report.ts';
import { setTranscriptView, shiftSpans, transcriptParts, useTranscriptView, type TranscriptView } from '../lib/transcriptView.ts';
import { bodyHash, toExtraction } from '../lib/review.ts';
import { useRememberedOpen } from '../lib/panels.ts';
import { navigate, useRoute } from '../lib/router.ts';
import type { Route } from '../lib/routes.ts';
import { toShell, upcomingNotes } from '../lib/calendarNotes.ts';
import { createNote, createNotes, deleteNote, restoreDeleted, saveExtraction, updateNote, useSaveStatus, useWorkspace, type Note } from '../lib/store.ts';
import { MAX_TAGS } from '../lib/tags.ts';
import { toast } from '../lib/toast.ts';
import { hasRevealed, markRevealed } from '../lib/typing.ts';
import { consumeAutoExtract, consumeImportRequest, openPalette, openRecord, requestAutoExtract, requestDemo, useUi } from '../lib/ui.ts';
import { AskPanel } from './AskPanel.tsx';
import { NoteList } from './NoteList.tsx';
import { NoteTags } from './NoteTags.tsx';
import { ReviewPanel } from './ReviewPanel.tsx';
import { SummaryPanel } from './SummaryPanel.tsx';
import { consumeTitleFocus, focusNoteItem, noteHref, requestTitleFocus, sortNotes } from './noteNav.ts';

const ReportView = lazy(() => import('./ReportView.tsx'));

type Tab = 'note' | 'review' | 'summary' | 'ask';
type SideTab = Exclude<Tab, 'note'>;

const SIDE_LABEL: Record<SideTab, string> = { review: 'Review', summary: 'Summary', ask: 'Ask' };

/** Below 1024px the editor is a tab; at lg+ it is always visible, so 'note' shows Review on the right. */
function isDesktop(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(min-width: 1024px)').matches;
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

type NoteMenuProps = {
  /** Absent when the note already has every folder it can hold. */
  onAddFolder?(): void;
  /** Absent while the note is empty. */
  onReport?(): void;
  onImport(): void;
  onDelete(): void;
  className?: string;
};

function NoteMenu({ onAddFolder, onReport, onImport, onDelete, className }: NoteMenuProps) {
  return (
    <Menu
      label="Note actions"
      className={className}
      panelClassName="right-0 top-full mt-1 w-80 max-w-[calc(100vw-16px)]"
      trigger={(t) => (
        <IconButton {...t} label="Note actions" tooltip={!t['aria-expanded']} className="max-md:size-11">
          <DotsThree size={18} weight="bold" aria-hidden />
        </IconButton>
      )}
    >
      {onReport && (
        <MenuItem icon={<FileText size={16} aria-hidden />} onSelect={onReport}>
          Download report
        </MenuItem>
      )}
      {onAddFolder && (
        <MenuItem icon={<FolderPlus size={16} aria-hidden />} onSelect={onAddFolder}>
          Add folder
        </MenuItem>
      )}
      <MenuItem icon={<Microphone size={16} aria-hidden />} onSelect={openRecord}>
        Record a meeting
      </MenuItem>
      <MenuItem icon={<MagnifyingGlass size={16} aria-hidden />} onSelect={openPalette}>
        Search meetings
      </MenuItem>
      <MenuItem icon={<UploadSimple size={16} aria-hidden />} onSelect={onImport}>
        {IMPORT_LABEL}
      </MenuItem>
      <MenuItem danger icon={<Trash size={16} aria-hidden />} onSelect={onDelete}>
        Delete note
      </MenuItem>
    </Menu>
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
  const { notes, members, tasks, teamName } = useWorkspace();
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
  // Side panel (desktop): shown once there is something to review, unless it was collapsed (remembered).
  // `panel` overrides that for the open note: opened by hand before extraction, or by an extraction.
  const [panelPref, setPanelPref] = useRememberedOpen('deskmind:review-panel', true);
  const [panel, setPanel] = useState<boolean | null>(null);
  const [jump, setJump] = useState<SelectSpan | null>(null);
  const [report, setReport] = useState<{ noteId: string; createdAt: string; report: Report } | null>(null);
  const transcriptView = useTranscriptView();
  const [addingFolder, setAddingFolder] = useState(false);
  const folderReturn = useRef<HTMLElement | null>(null);
  const sidePanel = useRef<HTMLElement>(null);
  const request = useRef(0);
  const handledFor = useRef<string | null>(null);

  const fileInput = useRef<HTMLInputElement>(null);
  const titleInput = useRef<HTMLInputElement>(null);

  // Route-driven resets, adjusted during render (no effect round-trip). `undefined`/`null`
  // initial values make the first render apply them too (fresh mount from another view).
  const [seenNoteId, setSeenNoteId] = useState<string | null | undefined>(undefined);
  if (seenNoteId !== activeId) {
    setSeenNoteId(activeId);
    setTab('note');
    // An unchanged note rebuilds its results right after this render: silent, so nothing flashes meanwhile.
    const willRebuild = !!note?.extraction && note.extraction.bodyHash === bodyHash(note.body);
    setEx({ ...restoreState(activeId), silent: willRebuild });
    setAddingFolder(false);
    setSkeleton(false);
    setJump(null);
    setPanel(null);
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

  // A note switch discards any in-flight extraction. Only a real switch: a development StrictMode
  // re-run of this effect must not drop the extraction the first run started.
  const requestFor = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (requestFor.current === activeId) return;
    requestFor.current = activeId;
    request.current++;
  }, [activeId]);

  const currentHash = useMemo(() => (note ? bodyHash(note.body) : null), [note]);
  const mine = note !== null && ex.noteId === note.id;
  const result = mine ? ex.result : null;
  const stale = result !== null && ex.hash !== currentHash;
  const busy = mine && ex.status === 'pending' && !ex.silent;

  // Known results (or ones being rebuilt from cache) count, so the panel does not pop in late.
  const rebuilding = note !== null && !result && note.extraction !== null && note.extraction.bodyHash === currentHash;
  // Extract is offered only when it would find something new: never read, edited since, or failed.
  const waiting = rebuilding && (!mine || ex.silent);
  const canExtract = note !== null && note.body.trim() !== '' && (busy || stale || (result === null && !waiting));
  const reviewable = result !== null || rebuilding || (mine && ex.status === 'error');
  const panelOpen = panel ?? (reviewable && panelPref);

  function togglePanel() {
    setPanel(!panelOpen);
    if (reviewable) setPanelPref(!panelOpen);
  }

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
    if (!note) return undefined;
    const raf = requestAnimationFrame(() => {
      if (!consumeTitleFocus(note.id)) return;
      titleInput.current?.focus();
      titleInput.current?.select();
    });
    return () => cancelAnimationFrame(raf);
  }, [note]);

  // ---------- CRUD ----------

  function newNote() {
    const created = createNote('Untitled note', '');
    requestTitleFocus(created.id);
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
      let text: string | null;
      try {
        text = decodeText(new Uint8Array(await file.arrayBuffer()));
      } catch {
        text = null;
      }
      if (text === null) {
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
      lastId = createNote(titleFromFile(file.name), body.body, 'import').id;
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

  /** The report always matches the text as it is now, so an edited or unread note is read again first. */
  async function openReport(target: Note) {
    try {
      const r = result && !stale ? result : await readMeeting(target, members);
      setReport({ noteId: target.id, createdAt: target.createdAt, report: buildReport(target, r, tasks, transcriptView) });
    } catch {
      toast({ text: 'Could not build the report. Try again.', tone: 'error' });
    }
  }

  async function runExtract(target: Note | null = note, silent = false) {
    if (!target || !target.body.trim()) return;
    if (!silent && busy && ex.noteId === target.id) return; // repeated ⌘↵ while pending
    if (!silent) setPanel(true);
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
      const r = await readMeeting(target, members);
      clearTimeout(timer);
      if (shownAt) await wait(SKELETON_HOLD_MS - (performance.now() - shownAt));
      if (id !== request.current) return;
      saveExtraction(target.id, toExtraction(r, body));
      const revealKey = `${target.id}:${hash}`;
      if (silent) markRevealed(revealKey);
      resultCache.set(target.id, { result: r, hash, revealKey });
      setEx({ noteId: target.id, status: 'done', result: r, hash, errorKind: null, revealKey, animate: !hasRevealed(revealKey), silent: false });
      if (!silent && !isDesktop()) setTab('review'); // below 1024px the switcher moves to Review once results land
      // The Extract button leaves with its job done, so focus it held moves on to the results.
      if (!silent) {
        requestAnimationFrame(() => {
          const at = document.activeElement;
          if (!at || at === document.body) sidePanel.current?.focus({ preventScroll: true });
        });
      }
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
    if (waiting) return null;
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
            Record a meeting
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
      <section className={cn('min-h-0 overflow-y-auto pb-8 md:col-start-2 md:row-span-2 md:row-start-1 lg:col-span-full lg:col-start-1', onHome && 'max-md:hidden')}>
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
    // A recording in another language can be read as it was spoken, in English, or both. A jump to a
    // sentence in the hidden part shows the part that holds it.
    const parts = transcriptParts(note.body);
    const inside = (r: { start: number; end: number }) => !jump || (jump.start >= r.start && jump.end <= r.end);
    let shownAs: TranscriptView = parts ? transcriptView : 'both';
    if (parts && shownAs !== 'both' && !inside(parts[shownAs])) shownAs = inside(parts.english) ? 'english' : inside(parts.spoken) ? 'spoken' : 'both';
    const shown = parts && shownAs !== 'both' ? parts[shownAs] : null;
    main = (
      <>
        {/* Header: toolbar, then title and folders in the reading column, then the tabs below 1024px */}
        <header className="flex min-w-0 flex-col max-lg:border-b max-lg:border-line md:col-start-2 md:row-start-1 lg:col-start-1">
          <div className="flex h-14 shrink-0 items-center gap-1 px-2 pt-[env(safe-area-inset-top)] md:px-4">
            <Button variant="ghost" size="lg" icon={<CaretLeft size={16} aria-hidden />} onClick={() => navigate('/app')} className="px-2 text-ink md:hidden">
              Notes
            </Button>
            <span className="flex-1 md:hidden" />
            <SaveIndicator status={saveStatus} />
            <span className="flex-1 max-md:hidden" />
            <IconButton
              label={panelOpen ? 'Hide review panel' : 'Show review panel'}
              data-tour={panelOpen ? undefined : 'review'}
              aria-expanded={panelOpen}
              aria-controls="note-side-panel"
              onClick={togglePanel}
              className={cn('max-lg:hidden', panelOpen && 'text-ink')}
            >
              <SidebarSimple size={18} weight={panelOpen ? 'fill' : 'regular'} mirrored aria-hidden />
            </IconButton>
            <NoteMenu
              onReport={note.body.trim() ? () => void openReport(note) : undefined}
              onAddFolder={
                note.tags.length < MAX_TAGS
                  ? () => {
                      folderReturn.current = document.activeElement as HTMLElement | null;
                      setAddingFolder(true);
                    }
                  : undefined
              }
              onImport={() => fileInput.current?.click()}
              onDelete={() => removeNote(note.id)}
            />
            {canExtract && (
              <Button
                variant="accent"
                kbd="mod enter"
                icon={<Lightning size={14} weight="fill" aria-hidden />}
                disabled={!note.body.trim() || busy}
                onClick={() => void runExtract()}
                className="ml-2 max-md:hidden"
              >
                {busy ? 'Extracting…' : 'Extract tasks'}
              </Button>
            )}
          </div>
          <div className="reading-gutter min-w-0 pb-2 pt-1 lg:pt-6">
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
              className="h-10 w-full min-w-0 truncate bg-transparent text-[22px] font-semibold leading-8 tracking-[-0.02em] text-ink outline-none placeholder:text-muted lg:text-[26px]"
            />
            <div className="mt-1">
              <NoteTags
                note={note}
                adding={addingFolder}
                onDone={(refocus) => {
                  setAddingFolder(false);
                  if (refocus) folderReturn.current?.focus();
                }}
              />
            </div>
          </div>
          <div data-tour="review" className="mx-4 mb-3 mt-1 overflow-x-auto [scrollbar-width:none] lg:hidden [&::-webkit-scrollbar]:hidden">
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
        </header>

        {/* Editor */}
        <section aria-label="Note" className={cn('flex min-h-0 min-w-0 flex-col md:col-start-2 md:row-start-2 lg:col-start-1', tab !== 'note' && 'max-lg:hidden')}>
          {parts && (
            <div className="reading-gutter shrink-0 pt-2">
              <Segmented<TranscriptView>
                label="Transcript language"
                layoutId="transcript-language"
                value={shownAs}
                onChange={(v) => {
                  setJump(null);
                  setTranscriptView(v);
                }}
                options={[
                  { value: 'both', label: 'Both' },
                  { value: 'spoken', label: parts.language },
                  { value: 'english', label: 'English' },
                ]}
                className="w-full sm:w-72"
              />
            </div>
          )}
          <HighlightEditor
            key={shownAs}
            label={shown ? `Note body, ${shownAs === 'english' ? 'English' : parts!.language}` : 'Note body'}
            value={shown ? note.body.slice(shown.start, shown.end) : note.body}
            onChange={(text) => updateNote(note.id, { body: shown ? note.body.slice(0, shown.start) + text + note.body.slice(shown.end) : text })}
            result={shown && result ? { actions: shiftSpans(result.actions, shown), decisions: shiftSpans(result.decisions, shown) } : result}
            stale={stale}
            animateMarks={mine && ex.animate}
            selectSpan={jump && shown ? { ...jump, start: jump.start - shown.start, end: jump.end - shown.start } : jump}
            placeholder="Paste a transcript or start typing. Lines like “Priya will send the deck by Friday” become tasks."
            onSubmit={() => void runExtract()}
            className="min-h-0 flex-1"
          />
        </section>

        {/* Review panel */}
        <aside
          ref={sidePanel}
          tabIndex={-1}
          id="note-side-panel"
          data-tour="review"
          aria-label={SIDE_LABEL[side]}
          className={cn(
            '@container min-h-0 overflow-y-auto p-4 md:col-start-2 md:row-start-2 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:px-5',
            tab === 'note' && 'max-lg:hidden',
            !panelOpen && 'lg:hidden',
          )}
        >
          <div className="mb-6 max-lg:hidden">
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
            <SummaryPanel note={note} result={result} tasks={tasks} onJump={jumpTo} onOpenReview={() => setTab('review')} onReport={() => void openReport(note)} />
          )}
          {side === 'ask' && <AskPanel body={note.body} result={result} onJump={jumpTo} />}
        </aside>

        {/* Mobile sticky action bar */}
        {/* On the Review tab with results, the review panel's sticky footer (Add N tasks) takes this place. */}
        {canExtract && !keyboardOpen && !(tab === 'review' && result && result.actions.length > 0) && (
          <div className="border-t border-line bg-bg p-4 pb-[calc(16px+env(safe-area-inset-bottom))] md:hidden">
            <Button
              variant="accent"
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
      className={cn(
        'relative grid min-h-0 flex-1 grid-cols-1 grid-rows-[auto_minmax(0,1fr)_auto] md:grid-rows-[auto_minmax(0,1fr)] md:max-lg:grid-cols-[240px_minmax(0,1fr)]',
        note && panelOpen && 'lg:grid-cols-[minmax(0,1fr)_320px] xl:grid-cols-[minmax(0,1fr)_380px] min-[1440px]:grid-cols-[minmax(0,1fr)_420px]',
      )}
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
      {/* Below 1024px only: the desktop list lives in the sidebar (Workspace.tsx). */}
      <NoteList
        notes={notes}
        activeId={activeId}
        onNew={newNote}
        onImport={() => fileInput.current?.click()}
        onRecord={openRecord}
        fullWidth={onHome}
        empty={emptyAll}
        className={cn('md:col-start-1 md:row-span-2 md:row-start-1 md:border-r md:border-line lg:hidden', onHome ? 'max-md:row-span-3' : 'max-md:hidden')}
      />
      {main}
      {report && report.noteId === note?.id && (
        <Suspense fallback={null}>
          <ReportView report={report.report} teamName={teamName} createdAt={report.createdAt} onClose={() => setReport(null)} />
        </Suspense>
      )}
      <Dropzone active={drop.active} heading={IMPORT_LABEL} caption="Zoom, Meet or Teams .vtt or .txt, .srt, .md or a calendar .ics, up to 2 MB" />
    </div>
  );
}
