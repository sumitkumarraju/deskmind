import { useEffect, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Check, ListChecks } from '@phosphor-icons/react';
import { Button } from '../components/ui/Button.tsx';
import { EmptyState } from '../components/ui/EmptyState.tsx';
import { TypeText, useTypeBatch } from '../components/ui/TypeText.tsx';
import { todayIso } from '../engine/dates.ts';
import type { MeetingResult } from '../engine/types.ts';
import { cn } from '../lib/cn.ts';
import { plural, resultsHeader } from '../lib/format.ts';
import { buildReviewItems, selectedForAdd, taskKey, type ReviewItem } from '../lib/review.ts';
import { priorMentions } from '../lib/commitments.ts';
import { addTasks, getState, useWorkspace, type Note, type Task } from '../lib/store.ts';
import { hasRevealed } from '../lib/typing.ts';
import { ReviewCard, type ReviewPatch } from './ReviewCard.tsx';

const EASE_OUT = [0.23, 1, 0.32, 1] as const;
const ADDING_LABEL_AFTER_MS = 150;
const ADDED_HOLD_MS = 900;

type Props = {
  note: Note;
  result: MeetingResult;
  revealKey: string;
  stale: boolean;
  members: string[];
  tasks: Task[];
  onSelectDecision(d: { start: number; end: number }): void;
  onOpenBoard(): void;
  onRevealDone?(): void;
};

type AddPhase = 'idle' | 'adding' | 'added' | 'success';

/** Review step (D-04, D-05): edit extracted tasks, see confidence and duplicates, add to the board. */
export function ReviewPanel({ note, result, revealKey, stale, members, tasks, onSelectDecision, onOpenBoard, onRevealDone }: Props) {
  const reduced = useReducedMotion();

  // Items reset when a new result arrives (re-extract replaces unadded edits, per UI-SPEC).
  const [items, setItems] = useState<ReviewItem[]>(() => buildReviewItems(result.actions, note.id, tasks));
  const [seenResult, setSeenResult] = useState(result);
  const [phase, setPhase] = useState<AddPhase>('idle');
  const [addedCount, setAddedCount] = useState(0);
  if (seenResult !== result) {
    setSeenResult(result);
    setItems(buildReviewItems(result.actions, note.id, tasks));
    setPhase('idle');
  }

  // Dedupe against the live board: an item whose task is already there shows "On board".
  const boardKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const t of tasks) if (t.sourceNoteId === note.id) keys.add(taskKey(note.id, t.title));
    return keys;
  }, [tasks, note.id]);
  const view = useMemo(
    () => items.map((i) => (i.onBoard || !boardKeys.has(taskKey(note.id, i.title)) ? i : { ...i, onBoard: true, include: false })),
    [items, boardKeys, note.id],
  );
  // Commitment memory (S-04): has this owner promised something similar in an earlier meeting?
  const { notes } = useWorkspace();
  const prior = useMemo(
    () => items.map((i) => priorMentions(tasks, notes, { owner: i.owner, title: i.title, noteId: note.id })),
    [items, tasks, notes, note.id],
  );
  const selected = selectedForAdd(view, note.id, tasks);
  const addable = view.filter((i) => !i.onBoard);
  const allIncluded = addable.length > 0 && addable.every((i) => i.include);

  // D-15 typing: actions first, then decisions, on one continuous stagger index.
  const lengths = useMemo(
    () => [...result.actions.map((a) => a.title.length), ...result.decisions.map((d) => d.text.length)],
    [result],
  );
  const batch = useTypeBatch(revealKey, lengths, !hasRevealed(revealKey));
  const [washing] = useState(() => batch.active && !reduced);

  const onRevealDoneRef = useRef(onRevealDone);
  useEffect(() => {
    onRevealDoneRef.current = onRevealDone;
  });
  useEffect(() => {
    if (!batch.active) return undefined;
    const last = lengths.length - 1;
    if (last < 0) return undefined;
    return batch.onItemDone((i) => {
      if (i === last) onRevealDoneRef.current?.();
    });
  }, [batch, lengths]);

  // Announce once per result (after mount, so the live region is already in the tree).
  const [announcement, setAnnouncement] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setAnnouncement(`${resultsHeader(result.actions.length, result.decisions.length)}.`), 100);
    return () => clearTimeout(t);
  }, [result]);

  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  function patch(index: number, p: ReviewPatch) {
    setItems((prev) => prev.map((it, i) => (i === index ? { ...it, ...p } : it)));
    if (phase === 'success') setPhase('idle');
  }

  function toggleAll() {
    const include = !allIncluded;
    setItems((prev) => prev.map((it) => (it.onBoard ? it : { ...it, include })));
    if (phase === 'success') setPhase('idle');
  }

  // Stateful button, adapted from https://ui.aceternity.com/components/stateful-button:
  // idle, "Adding…" only past 150 ms, Check + "Added" for 900 ms, then the success card.
  function add() {
    if (phase === 'adding' || phase === 'added') return;
    const chosen = selectedForAdd(view, note.id, getState().tasks); // re-check against the store at add time
    if (chosen.length === 0) return;
    const slow = setTimeout(() => setPhase('adding'), ADDING_LABEL_AFTER_MS);
    addTasks(chosen.map((i) => ({ title: i.title.trim(), assignee: i.owner, due: i.due, priority: i.priority, sourceNoteId: note.id })));
    clearTimeout(slow);
    setAddedCount(chosen.length);
    setPhase('added');
    timers.current.push(setTimeout(() => setPhase('success'), ADDED_HOLD_MS));
  }

  const today = todayIso();
  const n = selected.length;

  return (
    <div
      className="relative flex min-h-full flex-col"
      onPointerDownCapture={() => batch.finishAll()}
      onKeyDownCapture={() => batch.finishAll()}
    >
      {washing && (
        <motion.div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 -top-4 h-40"
          style={{ background: 'radial-gradient(circle at top center, var(--accent-soft), transparent 60%)' }}
          initial={{ opacity: 1 }}
          animate={{ opacity: 0 }}
          transition={{ duration: 0.9, ease: EASE_OUT }}
        />
      )}
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>

      <div className="relative flex-1">
        {stale && <p className="mb-2 text-[12px] leading-4 text-muted">Note changed since extraction. Extract again to refresh.</p>}
        <h2 className="text-[14px] font-medium leading-5 text-ink">{resultsHeader(view.length, result.decisions.length)}</h2>
        <p className="font-mono text-[12px] leading-4 tabular-nums text-muted">in {Math.round(result.stats.ms)} ms</p>

        {view.length === 0 ? (
          <EmptyState
            compact
            icon={ListChecks}
            heading="No tasks found in this note"
            body="Tasks usually name a person and an action, like “Tomas will fix the import bug by Monday.”"
          />
        ) : (
          <ul className="mt-4 flex flex-col gap-2">
            {view.map((item, i) => (
              <motion.li
                key={item.key}
                initial={batch.active ? { opacity: 0, transform: 'translateY(6px)' } : false}
                animate={{ opacity: 1, transform: 'translateY(0px)' }}
                transition={{ duration: 0.2, ease: EASE_OUT, delay: Math.min(i, 12) * 0.06 }}
              >
                <ReviewCard item={item} index={i} members={members} batch={batch} today={today} prior={prior[i]} onChange={(p) => patch(i, p)} />
              </motion.li>
            ))}
          </ul>
        )}

        <section aria-label="Decisions in this note" className="mt-6 pb-4">
          <h3 className="text-[12px] font-medium leading-4 text-muted">Decisions</h3>
          {result.decisions.length === 0 ? (
            <p className="mt-2 text-[14px] leading-5 text-muted">No decisions in this note.</p>
          ) : (
            <ul className="mt-2 flex flex-col gap-2">
              {result.decisions.map((d, j) => (
                <li key={`${d.start}:${d.end}`}>
                  <button
                    type="button"
                    onClick={() => onSelectDecision(d)}
                    className="press w-full rounded-r-lg border-l-2 border-line-strong py-1 pl-3 pr-2 text-left text-[14px] leading-5 text-ink hover:bg-sunken"
                  >
                    <TypeText batch={batch} index={view.length + j} text={d.text} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {view.length > 0 && (
        <div className="sticky bottom-0 -mx-4 -mb-4 border-t border-line bg-bg p-4 max-md:pb-[calc(16px+env(safe-area-inset-bottom))]">
          {phase === 'success' ? (
            <motion.div
              initial={{ opacity: 0, transform: 'scale(0.97)' }}
              animate={{ opacity: 1, transform: 'scale(1)' }}
              transition={{ duration: 0.2, ease: EASE_OUT }}
              className="flex items-center gap-2 rounded-xl border border-line bg-surface p-3 shadow-card"
              role="status"
            >
              <Check size={16} weight="bold" aria-hidden className="shrink-0 text-ink" />
              <p className="min-w-0 flex-1 text-[14px] font-medium leading-5 text-ink">
                {addedCount === 1 ? '1 task added to To do' : `${addedCount} tasks added to To do`}
              </p>
              <button type="button" onClick={onOpenBoard} className="press shrink-0 text-[14px] leading-5 text-muted underline underline-offset-4 hover:text-ink">
                Open board
              </button>
            </motion.div>
          ) : (
            <div className="flex items-center gap-2">
              <Button variant="ghost" onClick={toggleAll} disabled={addable.length === 0} className="max-md:h-11">
                {allIncluded ? 'Select none' : 'Select all'}
              </Button>
              <Button variant="ink" onClick={add} disabled={phase === 'idle' && n === 0} className={cn('flex-1 max-md:h-11', phase !== 'idle' && 'pointer-events-none')}>
                {phase === 'added' ? (
                  <motion.span initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.15 }} className="inline-flex items-center gap-2">
                    <Check size={14} weight="bold" aria-hidden />
                    Added
                  </motion.span>
                ) : phase === 'adding' ? (
                  'Adding…'
                ) : n === 0 ? (
                  'Add tasks'
                ) : (
                  `Add ${plural(n, 'task', 'tasks')}`
                )}
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
