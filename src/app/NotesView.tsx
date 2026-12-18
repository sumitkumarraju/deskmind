import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { CaretLeft, DotsThree, Lightning, Notepad, Trash } from '@phosphor-icons/react';
import { HighlightEditor } from '../components/HighlightEditor.tsx';
import { Button } from '../components/ui/Button.tsx';
import { Dropzone, useFileDrop } from '../components/ui/Dropzone.tsx';
import { EmptyState } from '../components/ui/EmptyState.tsx';
import { IconButton } from '../components/ui/IconButton.tsx';
import { SaveIndicator } from '../components/ui/SaveIndicator.tsx';
import { Segmented } from '../components/ui/Segmented.tsx';
import { extract } from '../engine/client.ts';
import type { MeetingResult } from '../engine/types.ts';
import { todayIso } from '../engine/dates.ts';
import { cn } from '../lib/cn.ts';
import { checkFile, IMPORT_ACCEPT, importMessage, MAX_IMPORT_FILES, prepareBody, titleFromFile } from '../lib/importFile.ts';
import { navigate, useRoute } from '../lib/router.ts';
import { createNote, deleteNote, restoreDeleted, updateNote, useSaveStatus, useWorkspace } from '../lib/store.ts';
import { toast } from '../lib/toast.ts';
import { consumeImportRequest, openRecord, requestAutoExtract, useUi } from '../lib/ui.ts';
import { NoteList } from './NoteList.tsx';
import { focusNoteItem, noteHref, sortNotes } from './noteNav.ts';

type Tab = 'note' | 'review';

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

// ---------- view ----------

export function NotesView({ onOpenBoard }: { onOpenBoard: () => void }) {
  const { notes, members } = useWorkspace();
  const { status: saveStatus } = useSaveStatus();
  const { importPending } = useUi();
  const route = useRoute();
  const keyboardOpen = useKeyboardOpen();

  const activeId = route.view === 'note' ? route.id : null;
  const note = activeId ? (notes.find((n) => n.id === activeId) ?? null) : null;
  const sorted = useMemo(() => sortNotes(notes), [notes]);

  const [tab, setTab] = useState<Tab>('note');
  const [result, setResult] = useState<MeetingResult | null>(null);
  const [pending, setPending] = useState(false);
  const request = useRef(0);

  const fileInput = useRef<HTMLInputElement>(null);
  const titleInput = useRef<HTMLInputElement>(null);
  const focusTitleFor = useRef<string | null>(null);

  // Route-driven resets (adjusting state during render, so no effect round-trip).
  const [seenNoteId, setSeenNoteId] = useState(activeId);
  if (seenNoteId !== activeId) {
    setSeenNoteId(activeId);
    setTab('note');
    setResult(null);
    setPending(false);
  }

  // A note switch discards any in-flight extraction.
  useEffect(() => {
    request.current++;
  }, [activeId]);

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
      lastId = createNote(titleFromFile(file.name), body.body).id;
      imported++;
    }
    if (imported >= 2) toast({ text: `Imported ${imported} files` });
    if (lastId) {
      requestAutoExtract(lastId);
      navigate(noteHref(lastId));
    }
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

  // ---------- extraction (replaced by the full flow in task 2) ----------

  async function runExtract() {
    if (!note || pending || !note.body.trim()) return;
    const id = ++request.current;
    const created = new Date(note.createdAt);
    const meetingDate = Number.isNaN(created.getTime()) ? todayIso() : todayIso(created);
    setPending(true);
    try {
      const r = await extract(note.body, { roster: members, meetingDate });
      if (id !== request.current) return;
      setResult(r);
      setTab('review');
    } catch {
      if (id !== request.current) return;
      setResult(null);
    } finally {
      if (id === request.current) setPending(false);
    }
  }

  // ---------- render ----------

  const onHome = route.view === 'home';
  const emptyAll = (
    <EmptyState
      icon={Notepad}
      heading="No notes yet"
      body="Paste a meeting transcript, import a file or record a meeting. Deskmind finds the tasks on this device."
      actions={
        <>
          <Button variant="ink" onClick={newNote}>
            New note
          </Button>
          <Button variant="secondary" onClick={() => fileInput.current?.click()}>
            Import file
          </Button>
          <Button variant="secondary" onClick={openRecord}>
            Record meeting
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
    main = (
      <>
        {/* Header: mobile top bar, title row, Note | Review switcher */}
        <header className="flex min-w-0 flex-col border-b border-line md:col-start-2 md:row-start-1">
          <div className="flex h-14 shrink-0 items-center gap-1 border-b border-line px-2 pt-[env(safe-area-inset-top)] md:hidden">
            <Button variant="ghost" size="lg" icon={<CaretLeft size={16} aria-hidden />} onClick={() => navigate('/app')} className="px-2 text-ink">
              Notes
            </Button>
            <span className="flex-1" />
            <SaveIndicator status={saveStatus} />
            <NoteMenu onDelete={() => removeNote(note.id)} />
          </div>
          <div className="flex min-w-0 items-center gap-2 px-4 py-2">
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
              className="h-9 min-w-0 flex-1 rounded-lg bg-transparent text-[16px] font-medium leading-6 text-ink outline-none placeholder:text-muted md:text-[20px] md:tracking-[-0.01em]"
            />
            <div className="hidden shrink-0 items-center gap-2 md:flex">
              <SaveIndicator status={saveStatus} />
              <NoteMenu onDelete={() => removeNote(note.id)} />
              <Button
                variant="primary"
                kbd="mod enter"
                icon={<Lightning size={14} weight="fill" aria-hidden />}
                disabled={!note.body.trim() || pending}
                onClick={() => void runExtract()}
              >
                {pending ? 'Extracting…' : 'Extract tasks'}
              </Button>
            </div>
          </div>
          <div className="px-4 pb-2 lg:hidden">
            <Segmented<Tab>
              label="Show"
              layoutId="note-review"
              value={tab}
              onChange={setTab}
              options={[
                { value: 'note', label: 'Note' },
                { value: 'review', label: 'Review', count },
              ]}
              className="w-full md:w-auto"
            />
          </div>
        </header>

        {/* Editor */}
        <section aria-label="Note" className={cn('flex min-h-0 min-w-0 flex-col md:col-start-2 md:row-start-2', tab === 'review' && 'max-lg:hidden')}>
          <HighlightEditor
            label="Note body"
            value={note.body}
            onChange={(body) => updateNote(note.id, { body })}
            result={result}
            onSubmit={() => void runExtract()}
            className="min-h-0 flex-1"
          />
        </section>

        {/* Review panel */}
        <aside
          aria-label="Review"
          className={cn(
            'min-h-0 overflow-y-auto p-4 md:col-start-2 md:row-start-2 lg:col-start-3 lg:row-span-2 lg:row-start-1 lg:border-l lg:border-line',
            tab === 'note' && 'max-lg:hidden',
          )}
        >
          {result ? (
            <div>
              <p className="text-[14px] font-medium leading-5">{result.actions.length} tasks found</p>
              <Button variant="ghost" onClick={onOpenBoard}>
                Open board
              </Button>
            </div>
          ) : (
            <p className="text-[14px] leading-5 text-muted">Extract tasks to see owners, due dates and decisions.</p>
          )}
        </aside>

        {/* Mobile sticky action bar */}
        {!keyboardOpen && (
          <div className="border-t border-line bg-bg p-4 pb-[calc(16px+env(safe-area-inset-bottom))] md:hidden">
            <Button
              variant="primary"
              size="lg"
              className="w-full"
              icon={<Lightning size={14} weight="fill" aria-hidden />}
              disabled={!note.body.trim() || pending}
              onClick={() => void runExtract()}
            >
              {pending ? 'Extracting…' : 'Extract tasks'}
            </Button>
          </div>
        )}
      </>
    );
  }

  return (
    <div
      {...drop.bind}
      className="relative grid min-h-0 flex-1 grid-cols-1 grid-rows-[auto_minmax(0,1fr)_auto] md:grid-cols-[240px_minmax(0,1fr)] md:grid-rows-[auto_minmax(0,1fr)] lg:grid-cols-[240px_minmax(0,1fr)_320px] xl:grid-cols-[260px_minmax(0,1fr)_360px]"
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
      <Dropzone active={drop.active} heading="Drop to import" caption=".txt, .md, .vtt or .srt, up to 2 MB" />
    </div>
  );
}
