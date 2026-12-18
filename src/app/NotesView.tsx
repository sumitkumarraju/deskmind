import { useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, Lightning, NotePencil, Plus, Trash } from '@phosphor-icons/react';
import { HighlightEditor } from '../components/HighlightEditor.tsx';
import { TaskCard } from '../components/TaskCard.tsx';
import { extract } from '../engine/client.ts';
import type { MeetingResult } from '../engine/types.ts';
import { todayIso } from '../engine/dates.ts';
import { addTasks, createNote, deleteNote, updateNote, useWorkspace } from '../lib/store.ts';

const EASE = [0.23, 1, 0.32, 1] as const;

export function NotesView({ onOpenBoard }: { onOpenBoard: () => void }) {
  const { notes, members } = useWorkspace();
  const [activeId, setActiveId] = useState<string | null>(notes[0]?.id ?? null);
  const [result, setResult] = useState<MeetingResult | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const request = useRef(0);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [added, setAdded] = useState<number | null>(null);

  const note = notes.find((n) => n.id === activeId) ?? null;

  // Any in-flight extraction belongs to the note it started on; switching notes discards it.
  function discardPending() {
    request.current++;
    setPending(false);
  }

  function open(id: string) {
    discardPending();
    setActiveId(id);
    setResult(null);
    setError(null);
    setAdded(null);
  }

  async function runExtract() {
    if (!note || pending) return;
    const id = ++request.current;
    const created = new Date(note.createdAt);
    const meetingDate = Number.isNaN(created.getTime()) ? todayIso() : todayIso(created);
    setPending(true);
    setError(null);
    try {
      const r = await extract(note.body, { roster: members, meetingDate });
      if (id !== request.current) return; // a newer request started or the note changed
      setResult(r);
      setPicked(new Set(r.actions.map((_, i) => i)));
      setAdded(null);
    } catch (err) {
      if (id !== request.current) return;
      setResult(null);
      setError(`Extraction failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      if (id === request.current) setPending(false);
    }
  }

  function commit() {
    if (!result || !note) return;
    const chosen = result.actions.filter((_, i) => picked.has(i));
    addTasks(chosen.map((a) => ({ title: a.title, assignee: a.owner, due: a.due, priority: a.priority, sourceNoteId: note.id })));
    setAdded(chosen.length);
    setResult(null);
  }

  return (
    <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[240px_minmax(0,1fr)] lg:grid-cols-[220px_minmax(0,1fr)_300px] xl:grid-cols-[260px_minmax(0,1fr)_340px]">
      <aside className="flex min-h-0 flex-col border-b border-line md:border-b-0 md:border-r">
        <div className="flex items-center justify-between px-4 py-3">
          <h2 className="text-[13px] font-medium">Notes</h2>
          <button
            type="button"
            onClick={() => open(createNote('Untitled note', '').id)}
            className="press flex items-center gap-1 rounded-lg px-2 py-1 text-[13px] text-muted hover:bg-sunken hover:text-ink"
          >
            <Plus size={14} weight="bold" aria-hidden /> New
          </button>
        </div>
        <ul className="flex max-h-48 flex-col overflow-auto px-2 pb-2 md:max-h-none">
          {notes.map((n) => (
            <li key={n.id}>
              <button
                type="button"
                onClick={() => open(n.id)}
                aria-current={n.id === activeId}
                className={`w-full rounded-lg px-3 py-2 text-left transition-colors duration-150 ${
                  n.id === activeId ? 'bg-sunken text-ink' : 'text-muted hover:text-ink'
                }`}
              >
                <span className="block truncate text-[14px]">{n.title || 'Untitled note'}</span>
                <span className="block truncate text-[12px] text-muted">{n.body.split('\n').find((l) => l.trim()) || 'Empty'}</span>
              </button>
            </li>
          ))}
        </ul>
      </aside>

      {note ? (
        <section className="flex min-h-0 flex-col">
          <div className="flex items-center gap-2 border-b border-line px-4 py-2">
            <input
              aria-label="Note title"
              value={note.title}
              onChange={(e) => updateNote(note.id, { title: e.target.value })}
              className="min-w-0 flex-1 bg-transparent py-1 text-[17px] font-medium tracking-tight outline-none"
            />
            <button
              type="button"
              aria-label="Delete note"
              title="Delete note"
              onClick={() => {
                discardPending();
                deleteNote(note.id);
                setActiveId(notes.find((n) => n.id !== note.id)?.id ?? null);
                setResult(null);
              }}
              className="press grid size-8 place-items-center rounded-lg text-muted hover:bg-sunken hover:text-ink"
            >
              <Trash size={16} aria-hidden />
            </button>
            <button
              type="button"
              onClick={runExtract}
              disabled={!note.body.trim() || pending}
              className="press flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-[13px] font-medium text-accent-ink hover:brightness-105 disabled:opacity-40"
            >
              <Lightning size={14} weight="fill" aria-hidden />
              {pending ? 'Extracting…' : 'Extract tasks'}
              <kbd className="ml-1 hidden font-mono text-[11px] opacity-60 sm:inline">⌘↵</kbd>
            </button>
          </div>
          <HighlightEditor
            label="Note body"
            value={note.body}
            onChange={(body) => {
              updateNote(note.id, { body });
              if (result) setResult(null);
              if (error) setError(null);
            }}
            result={result}
            onSubmit={runExtract}
            className="min-h-[50dvh] flex-1"
          />
        </section>
      ) : (
        <section className="grid place-items-center p-8 text-center">
          <div>
            <NotePencil size={28} className="mx-auto text-muted" aria-hidden />
            <p className="mt-3 text-[14px] text-muted">Create a note or paste a meeting transcript to begin.</p>
          </div>
        </section>
      )}

      <aside aria-live="polite" className="min-h-0 overflow-auto border-t border-line p-4 md:col-span-2 lg:col-span-1 lg:border-l lg:border-t-0">
        <AnimatePresence mode="wait" initial={false}>
          {result ? (
            <motion.div
              key="result"
              initial={{ opacity: 0, transform: 'translateY(8px)' }}
              animate={{ opacity: 1, transform: 'translateY(0px)' }}
              exit={{ opacity: 0, transition: { duration: 0.12 } }}
              transition={{ duration: 0.24, ease: EASE }}
            >
              <h3 className="text-[13px] font-medium">
                {result.actions.length} {result.actions.length === 1 ? 'action' : 'actions'} found
              </h3>
              {result.actions.length === 0 && (
                <p className="mt-2 text-[13px] text-muted">No action items in this note. Try lines like “Priya will send the deck by Friday.”</p>
              )}
              <ul className="mt-3 flex flex-col gap-2">
                {result.actions.map((a, i) => (
                  <motion.li
                    key={`${a.start}-${a.title}`}
                    initial={{ opacity: 0, transform: 'translateY(6px)' }}
                    animate={{ opacity: 1, transform: 'translateY(0px)' }}
                    transition={{ duration: 0.24, delay: i * 0.04, ease: EASE }}
                  >
                    <label className="flex cursor-pointer items-start gap-2">
                      <input
                        type="checkbox"
                        checked={picked.has(i)}
                        onChange={() =>
                          setPicked((prev) => {
                            const next = new Set(prev);
                            if (next.has(i)) next.delete(i);
                            else next.add(i);
                            return next;
                          })
                        }
                        className="mt-3.5 size-4 accent-[var(--accent)]"
                      />
                      <span className={`flex-1 transition-opacity duration-150 ${picked.has(i) ? '' : 'opacity-50'}`}>
                        <TaskCard title={a.title} assignee={a.owner} due={a.due} priority={a.priority} confidence={a.confidence} />
                      </span>
                    </label>
                  </motion.li>
                ))}
              </ul>
              {result.decisions.length > 0 && (
                <div className="mt-5">
                  <h3 className="text-[13px] font-medium">Decisions</h3>
                  <ul className="mt-2 flex flex-col gap-1.5 text-[13px] text-muted">
                    {result.decisions.map((d) => (
                      <li key={d.start} className="border-l-2 border-line pl-3">{d.text}</li>
                    ))}
                  </ul>
                </div>
              )}
              {result.actions.length > 0 && (
                <button
                  type="button"
                  onClick={commit}
                  disabled={picked.size === 0}
                  className="press mt-5 w-full rounded-lg bg-ink px-3 py-2 text-[13px] font-medium text-bg hover:opacity-90 disabled:opacity-40"
                >
                  Add {picked.size} {picked.size === 1 ? 'task' : 'tasks'} to board
                </button>
              )}
            </motion.div>
          ) : error ? (
            <motion.p key="error" role="alert" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="text-[13px] leading-relaxed text-muted">
              {error}
            </motion.p>
          ) : added !== null ? (
            <motion.div
              key="added"
              initial={{ opacity: 0, transform: 'scale(0.97)' }}
              animate={{ opacity: 1, transform: 'scale(1)' }}
              transition={{ duration: 0.22, ease: EASE }}
              className="rounded-xl border border-line bg-surface p-4"
            >
              <p className="flex items-center gap-2 text-[14px]">
                <Check size={16} weight="bold" className="text-accent" aria-hidden />
                Added {added} {added === 1 ? 'task' : 'tasks'} to the board.
              </p>
              <button type="button" onClick={onOpenBoard} className="mt-2 text-[13px] text-muted underline underline-offset-4 hover:text-ink">
                Open board
              </button>
            </motion.div>
          ) : (
            <motion.p key="idle" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="text-[13px] leading-relaxed text-muted">
              Extract tasks to see action items, owners and due dates here. Extraction runs in this browser tab.
            </motion.p>
          )}
        </AnimatePresence>
      </aside>
    </div>
  );
}
