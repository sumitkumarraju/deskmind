import { useEffect, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { ArrowsClockwise, Check, ListChecks } from '@phosphor-icons/react';
import { Button } from '../components/ui/Button.tsx';
import { EmptyState } from '../components/ui/EmptyState.tsx';
import { TypeText, useTypeBatch } from '../components/ui/TypeText.tsx';
import { extract } from '../engine/client.ts';
import { todayIso } from '../engine/dates.ts';
import { findGaps, type GapInput } from '../engine/gaps.ts';
import type { MeetingResult } from '../engine/types.ts';
import { cn } from '../lib/cn.ts';
import { detectDependencies, stripBlockerClause } from '../lib/dependencies.ts';
import { driftAgainst, type DriftNote } from '../lib/drift.ts';
import { formatDay, plural, resultsHeader } from '../lib/format.ts';
import { bodyHash, buildReviewItems, selectedForAdd, taskKey, toExtraction, type ReviewItem } from '../lib/review.ts';
import { priorMentions } from '../lib/commitments.ts';
import { navigate } from '../lib/router.ts';
import { toast } from '../lib/toast.ts';
import { addTasks, getState, linkDependencies, saveExtraction, useWorkspace, type Note, type Task } from '../lib/store.ts';
import { hasRevealed } from '../lib/typing.ts';
import { FoldRow } from './FoldRow.tsx';
import { GapCoach } from './GapCoach.tsx';
import { ReviewCard, type ReviewPatch } from './ReviewCard.tsx';

const EASE_OUT = [0.23, 1, 0.32, 1] as const;
const ADDING_LABEL_AFTER_MS = 150;
const ADDED_HOLD_MS = 900;
/** How long just-added cards keep the "sent to board" glow class (animation is 900 ms). */
const SENT_MS = 1200;
/** Earlier notes extracted in the background for decision drift, per review mount. */
const MAX_BACKFILL = 20;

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

type AddPhase = 'idle' | 'adding' | 'added';

/** The local calendar day of a timestamp, matching how the note list and formatDay show dates. */
function localDay(at: string): string {
  return todayIso(new Date(at));
}

function noteHref(noteId: string, start: number): string {
  return '/app/notes/' + encodeURIComponent(noteId) + '?d=' + start;
}

/** Review step (D-04, D-05): edit extracted tasks, see confidence and duplicates, add to the board. */
export function ReviewPanel({ note, result, revealKey, stale, members, tasks, onSelectDecision, onOpenBoard, onRevealDone }: Props) {
  const reduced = useReducedMotion();

  // Items reset when a new result arrives (re-extract replaces unadded edits, per UI-SPEC).
  const [items, setItems] = useState<ReviewItem[]>(() => buildReviewItems(result.actions, note.id, tasks));
  const [seenResult, setSeenResult] = useState(result);
  const [phase, setPhase] = useState<AddPhase>('idle');
  // One card is open for editing at a time.
  const [openKey, setOpenKey] = useState<string | null>(null);
  // Keys of the cards just sent to the board, for their one-shot glow.
  const [sent, setSent] = useState<ReadonlySet<string>>(() => new Set());
  if (seenResult !== result) {
    setSeenResult(result);
    setItems(buildReviewItems(result.actions, note.id, tasks));
    setPhase('idle');
    setOpenKey(null);
  }

  // Dedupe against the live board: an item whose task is already there shows "On board".
  const boardKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const t of tasks) if (t.sourceNoteId === note.id) keys.add(taskKey(note.id, t.title));
    return keys;
  }, [tasks, note.id]);
  const view = useMemo(
    () =>
      items.map((i) =>
        i.onBoard || !(boardKeys.has(taskKey(note.id, i.title)) || boardKeys.has(taskKey(note.id, stripBlockerClause(i.title))))
          ? i
          : { ...i, onBoard: true, include: false },
      ),
    [items, boardKeys, note.id],
  );
  // Commitment memory (S-04): has this owner promised something similar in an earlier meeting?
  const { notes } = useWorkspace();
  const prior = useMemo(
    () => items.map((i) => priorMentions(tasks, notes, { owner: i.owner, title: i.title, noteId: note.id })),
    [items, tasks, notes, note.id],
  );
  // Gap coach (F-1): what is still missing from the tasks not yet on the board and the decisions.
  const openGaps = useMemo(
    () =>
      findGaps([
        ...view
          .filter((i) => !i.onBoard)
          .map((i): GapInput => ({ id: i.key, kind: 'action', title: i.title, owner: i.owner, due: i.due, confidence: i.confidence })),
        ...result.decisions.map((d): GapInput => ({ id: 'd' + d.start, kind: 'decision', title: d.text, owner: null, due: null, confidence: 1 })),
      ]),
    [view, result.decisions],
  );

  // Decision drift (F-3) needs the decisions of earlier notes. Notes never extracted (fresh seed,
  // imports) are read once in the background, one at a time, so the chip can appear.
  const hasDecisions = result.decisions.length > 0;
  useEffect(() => {
    if (!hasDecisions) return undefined;
    let cancelled = false;
    const tried = new Set<string>();
    void (async () => {
      try {
        for (let i = 0; i < MAX_BACKFILL; i++) {
          const s = getState();
          const me = s.notes.find((n) => n.id === note.id);
          const past = s.notes.find(
            (n) =>
              n.id !== note.id &&
              n.body.trim() !== '' &&
              (!me || n.createdAt <= me.createdAt) &&
              (n.extraction === null || n.extraction.bodyHash !== bodyHash(n.body)) &&
              !tried.has(n.id),
          );
          if (!past || cancelled) return;
          tried.add(past.id);
          const body = past.body;
          const r = await extract(body, { roster: s.members, meetingDate: todayIso(new Date(past.createdAt)) });
          if (cancelled) return;
          const current = getState().notes.find((n) => n.id === past.id);
          if (current && current.body === body) saveExtraction(past.id, toExtraction(r, body));
        }
      } catch {
        // Best-effort: without earlier decisions there is simply no drift chip.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [hasDecisions, note.id]);

  // Decision drift (F-3): does a decision here change one from an earlier meeting?
  const drift = useMemo(() => {
    const past: DriftNote[] = [];
    for (const n of notes) {
      if (n.id === note.id || !n.extraction) continue;
      past.push({ noteId: n.id, title: n.title, date: localDay(n.createdAt), decisions: n.extraction.decisions });
    }
    const date = localDay(note.createdAt);
    return result.decisions.map((d) => driftAgainst(d.text, date, note.id, past));
  }, [notes, note.id, note.createdAt, result.decisions]);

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

  const [revealedBatch, setRevealedBatch] = useState<typeof batch | null>(null);
  const onRevealDoneRef = useRef(onRevealDone);
  useEffect(() => {
    onRevealDoneRef.current = onRevealDone;
  });
  useEffect(() => {
    if (!batch.active) return undefined;
    const last = lengths.length - 1;
    if (last < 0) return undefined;
    return batch.onItemDone((i) => {
      if (i !== last) return;
      setRevealedBatch(batch);
      onRevealDoneRef.current?.();
    });
  }, [batch, lengths]);
  // Open questions wait for the typing reveal to finish (or show at once when there is none).
  const revealOver = !batch.active || revealedBatch === batch || lengths.length === 0;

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
  }

  function toggleAll() {
    const include = !allIncluded;
    setItems((prev) => prev.map((it) => (it.onBoard ? it : { ...it, include })));
  }

  // Stateful button, adapted from https://ui.aceternity.com/components/stateful-button:
  // idle, "Adding…" only past 150 ms, Check + "Added" for 900 ms, then idle again. The added cards
  // glow and settle as "On board", and a toast offers the board.
  function add() {
    if (phase === 'adding' || phase === 'added') return;
    const chosen = selectedForAdd(view, note.id, getState().tasks); // re-check against the store at add time
    if (chosen.length === 0) return;
    const slow = setTimeout(() => setPhase('adding'), ADDING_LABEL_AFTER_MS);
    // Blocker chains (F-2): read cue language in each source sentence before adding, so a task that
    // waits on another is stored without its "once ..." clause; the Blocked-by chip carries it.
    const tempKey = (i: number) => '\u0000new:' + i;
    const targets = getState()
      .tasks.filter((t) => t.status !== 'done')
      .map((t) => ({ id: t.id, title: t.title }));
    const found = detectDependencies(
      chosen.map((c, i) => ({ key: tempKey(i), title: c.title.trim(), text: note.body.slice(c.start, c.end) })),
      targets,
    );
    const blockedNew = new Set(found.map((l) => l.blocked));
    const titles = chosen.map((c, i) => (blockedNew.has(tempKey(i)) ? stripBlockerClause(c.title.trim()) : c.title.trim()));
    const created = addTasks(chosen.map((c, i) => ({ title: titles[i], assignee: c.owner, due: c.due, priority: c.priority, sourceNoteId: note.id })));
    const idOf = new Map(created.map((t, i) => [tempKey(i), t.id]));
    const linked = linkDependencies(found.map((l) => ({ blocked: idOf.get(l.blocked) ?? l.blocked, blocker: idOf.get(l.blocker) ?? l.blocker })));
    clearTimeout(slow);
    setPhase('added');
    setOpenKey(null);
    setSent(new Set(chosen.map((c) => c.key)));
    timers.current.push(setTimeout(() => setPhase('idle'), ADDED_HOLD_MS));
    timers.current.push(setTimeout(() => setSent(new Set()), SENT_MS));
    const added = chosen.length === 1 ? '1 task added to the board.' : `${chosen.length} tasks added to the board.`;
    toast({ text: added + (linked > 0 ? ` ${linked} linked as blocked.` : ''), action: { label: 'View board', onClick: onOpenBoard } });
  }

  const today = todayIso();
  const n = selected.length;
  const drifted = drift.filter(Boolean).length;
  const driftHint = drifted > 0 ? `${drifted} changed` : null;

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
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-[16px] font-semibold leading-6 tracking-[-0.01em] text-ink">{resultsHeader(view.length, result.decisions.length)}</h2>
            <p className="text-[12px] leading-4 tabular-nums text-muted">in {Math.round(result.stats.ms)} ms, on this device</p>
          </div>
          {view.length > 0 && (
            <Button variant="ghost" size="sm" onClick={toggleAll} disabled={addable.length === 0} className="-mr-2 shrink-0 max-md:h-11">
              {allIncluded ? 'Select none' : 'Select all'}
            </Button>
          )}
        </div>

        {view.length === 0 ? (
          <EmptyState
            compact
            icon={ListChecks}
            heading="No tasks found in this note"
            body="Tasks usually name a person and an action, like “Tomas will fix the import bug by Monday.”"
          />
        ) : (
          <ul className="mt-4 flex flex-col">
            {view.map((item, i) => (
              <motion.li
                key={item.key}
                className="border-b border-line py-1"
                initial={batch.active ? { opacity: 0, transform: 'translateY(6px)' } : false}
                animate={{ opacity: 1, transform: 'translateY(0px)' }}
                transition={{ duration: 0.2, ease: EASE_OUT, delay: Math.min(i, 12) * 0.06 }}
              >
                <ReviewCard
                  item={item}
                  index={i}
                  members={members}
                  batch={batch}
                  today={today}
                  prior={prior[i]}
                  sent={sent.has(item.key)}
                  open={openKey === item.key}
                  onToggle={() => setOpenKey((k) => (k === item.key ? null : item.key))}
                  onChange={(p) => patch(i, p)}
                />
              </motion.li>
            ))}
          </ul>
        )}

        {/* The secondary lists wait as one line each until they are wanted. */}
        <div className="mt-6">
          {result.decisions.length > 0 && (
            <FoldRow label="Decisions" count={result.decisions.length} storageKey="deskmind:review-decisions" hint={driftHint}>
              <ul className="flex flex-col gap-1">
                {result.decisions.map((d, j) => (
                  <li key={`${d.start}:${d.end}`}>
                    <button
                      type="button"
                      onClick={() => onSelectDecision(d)}
                      className="press -mx-2 w-[calc(100%+16px)] rounded-lg px-2 py-1.5 text-left text-[14px] leading-5 text-ink hover:bg-ink/5"
                    >
                      <TypeText batch={batch} index={view.length + j} text={d.text} />
                    </button>
                    {drift[j] && <DriftChip then={drift[j].then} />}
                  </li>
                ))}
              </ul>
            </FoldRow>
          )}
          {revealOver && openGaps.length > 0 && (
            <FoldRow label="Open questions" count={openGaps.length} storageKey="deskmind:review-questions">
              <GapCoach gaps={openGaps} heading="Open questions" copyable bare />
            </FoldRow>
          )}
        </div>
        <div className="pb-4" />
      </div>

      {view.length > 0 && (
        <div
          data-toast-avoid
          className="pointer-events-none sticky -bottom-4 -mx-4 -mb-4 bg-linear-to-t from-bg from-30% to-transparent px-4 pb-4 pt-8 max-md:pb-[calc(16px+env(safe-area-inset-bottom))]"
        >
            <Button variant="accent" size="lg" onClick={add} disabled={phase === 'idle' && n === 0} className={cn('w-full', phase === 'idle' && 'pointer-events-auto')}>
              {phase === 'added' ? (
                <motion.span initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.15 }} className="inline-flex items-center gap-2">
                  <Check size={14} weight="bold" aria-hidden />
                  Added
                </motion.span>
              ) : phase === 'adding' ? (
                'Adding…'
              ) : addable.length === 0 ? (
                'All on board'
              ) : n === 0 ? (
                'Add tasks'
              ) : (
                `Add ${plural(n, 'task', 'tasks')}`
              )}
            </Button>
        </div>
      )}
    </div>
  );
}

function DriftChip({ then }: { then: { noteId: string; date: string; text: string; start: number } }) {
  const href = noteHref(then.noteId, then.start);
  return (
    <a
      href={href}
      title={then.text}
      onClick={(e) => {
        if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        navigate(href);
      }}
      className="press mb-1 inline-flex items-center gap-1 text-[12px] leading-4 text-accent-text hover:underline"
    >
      <ArrowsClockwise size={12} aria-hidden />
      {then.date === todayIso() ? "Changes today's decision" : `Changes the ${formatDay(then.date)} decision`}
    </a>
  );
}
