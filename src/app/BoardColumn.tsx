import { AnimatePresence, motion } from 'motion/react';
import { useMemo, type KeyboardEvent, type PointerEvent, type Ref } from 'react';
import { TaskCard } from '../components/TaskCard.tsx';
import { Spotlight } from '../components/ui/Spotlight.tsx';
import { cn } from '../lib/cn.ts';
import { COL_LABEL, type Col } from '../lib/board.ts';
import { buildThreads } from '../lib/commitments.ts';
import { formatDue, historyLabel, isOverdue, type TaskHistory } from '../lib/format.ts';
import { useWorkspace, type Task } from '../lib/store.ts';

const EMPTY_COPY: Record<Col, string> = {
  todo: 'Nothing to do. Add a task, or pull some from a note.',
  doing: 'Drag a task here when work starts.',
  done: 'Finished tasks land here.',
};

const EASE_IN_OUT = [0.77, 0, 0.175, 1] as const;

type Props = {
  col: Col;
  ids: string[];
  tasksById: Map<string, Task>;
  /** Unfiltered count for this column (shown as `{visible} of {total}` while filtered). */
  total: number;
  filtered: boolean;
  today: string;
  /** Card picked up with the keyboard (D-07). */
  liftedId: string | null;
  /** Card being dragged with a pointer (shown at 0.4 in its origin slot). */
  draggingId: string | null;
  /** Card whose next mount/unmount must not animate (it was just moved). */
  instantId: string | null;
  dropTarget: boolean;
  /** Hidden below 768px when another column segment is selected. */
  hiddenOnMobile: boolean;
  registerCard(id: string, el: HTMLElement): () => void;
  onCardKeyDown(e: KeyboardEvent<HTMLElement>, id: string): void;
  onCardPointerDown(e: PointerEvent<HTMLElement>, id: string): void;
  onCardClick(id: string): void;
  onCardBlur(id: string): void;
  sectionRef: Ref<HTMLElement>;
  listRef: Ref<HTMLUListElement>;
  placeholderAt: number | null;
  placeholderHeight: number;
  /** Task ids on the critical path while the board toggle is on (SIG-04), else null. */
  criticalIds: ReadonlySet<string> | null;
};

export function BoardColumn(p: Props) {
  const { col, ids, tasksById, liftedId, draggingId, instantId } = p;
  const keyboardLift = liftedId !== null;
  const count = p.filtered ? `${ids.length} of ${p.total}` : `${ids.length}`;
  const headingId = `board-col-${col}`;

  // Commitment memory (S-04): tasks that belong to a thread show a small history indicator.
  const { tasks, notes } = useWorkspace();
  const history = useMemo(() => {
    const out = new Map<string, TaskHistory>();
    for (const th of buildThreads(tasks, notes, p.today)) {
      const h: TaskHistory = { mentions: th.mentions.length, slipCount: th.slipCount, status: th.status };
      for (const id of th.taskIds) out.set(id, h);
    }
    return out;
  }, [tasks, notes, p.today]);

  // Blocker chains (SIG-04): resolve against all tasks, so blockers hidden by the filter still show.
  const allById = useMemo(() => new Map(tasks.map((t) => [t.id, t])), [tasks]);
  function blockersOf(task: Task) {
    const out: { title: string; overdue: boolean }[] = [];
    for (const bid of task.blockedBy) {
      const b = allById.get(bid);
      if (!b || b.status === 'done' || bid === task.id) continue;
      out.push({ title: b.title, overdue: isOverdue(b.due, p.today, false) });
    }
    return out;
  }

  // The placeholder index counts cards other than the dragged one.
  const rows: Array<{ kind: 'card'; id: string } | { kind: 'placeholder' }> = [];
  let seen = 0;
  for (const id of ids) {
    if (p.placeholderAt === seen && id !== draggingId) rows.push({ kind: 'placeholder' });
    rows.push({ kind: 'card', id });
    if (id !== draggingId) seen++;
  }
  if (p.placeholderAt !== null && p.placeholderAt >= seen) rows.push({ kind: 'placeholder' });

  const layoutTransition = { duration: 0.2, ease: EASE_IN_OUT };

  return (
    <section
      ref={p.sectionRef}
      aria-labelledby={headingId}
      tabIndex={-1}
      data-col={col}
      className={cn(
        'flex min-h-48 min-w-0 flex-col rounded-2xl border p-3 outline-none transition-colors duration-150 md:min-h-64',
        p.dropTarget ? 'border-accent bg-accent-soft' : 'border-transparent bg-sunken/60',
        p.hiddenOnMobile && 'max-md:hidden',
      )}
    >
      <header className="mb-3 flex items-baseline gap-2 px-1 pt-0.5">
        <h2 id={headingId} className="text-[14px] font-medium leading-5 text-ink">
          {COL_LABEL[col]}
        </h2>
        <span className="font-mono text-[12px] leading-4 tabular-nums text-muted">
          {count}
          <span className="sr-only"> {ids.length === 1 ? 'task' : 'tasks'}</span>
        </span>
      </header>
      <ul ref={p.listRef} className="flex flex-col gap-2">
        <AnimatePresence initial={false}>
          {rows.map((row) => {
            if (row.kind === 'placeholder') {
              return (
                <motion.li
                  key="__placeholder"
                  layout="position"
                  aria-hidden
                  data-drop-placeholder=""
                  initial={false}
                  transition={layoutTransition}
                  style={{ height: p.placeholderHeight }}
                  className="shrink-0 rounded-xl border border-dashed border-line-strong"
                />
              );
            }
            const id = row.id;
            const task = tasksById.get(id);
            if (!task) return null;
            const lifted = liftedId === id;
            const instant = instantId === id;
            const hist = history.get(id);
            const blockers = blockersOf(task);
            const locked = task.status === 'todo' && blockers.length > 0;
            const critical = p.criticalIds?.has(id) ?? false;
            const label = [
              task.title,
              task.assignee ?? 'Unassigned',
              task.due && `${isOverdue(task.due, p.today, task.status === 'done') ? 'Overdue' : 'Due'} ${formatDue(task.due, p.today)}`,
              task.priority === 'high' && 'High priority',
              hist && historyLabel(hist),
              blockers.length > 0 && `Blocked by ${blockers.map((b) => b.title).join(', ')}`,
              blockers.some((b) => b.overdue) && 'Blocker overdue',
              critical && 'On the critical path',
            ]
              .filter(Boolean)
              .join('. ');
            return (
              <motion.li
                key={id}
                layout={keyboardLift ? false : 'position'}
                initial={instant ? false : { opacity: 0, transform: 'translateY(6px)' }}
                animate={{ opacity: draggingId === id ? 0.4 : 1, transform: 'translateY(0px)' }}
                exit={instant || keyboardLift ? undefined : { opacity: 0, transform: 'scale(0.97)', transition: { duration: 0.15 } }}
                transition={{ ...layoutTransition, opacity: { duration: 0.15 } }}
                className="relative"
              >
                <Spotlight
                  ref={(el: HTMLDivElement | null) => (el ? p.registerCard(id, el) : undefined)}
                  role="button"
                  tabIndex={0}
                  aria-roledescription="Draggable task"
                  aria-describedby="board-instructions"
                  aria-label={label}
                  data-task-id={id}
                  disabled={keyboardLift || draggingId !== null}
                  onKeyDown={(e) => p.onCardKeyDown(e, id)}
                  onPointerDown={(e) => p.onCardPointerDown(e, id)}
                  onClick={() => p.onCardClick(id)}
                  onBlur={() => p.onCardBlur(id)}
                  style={{ touchAction: 'manipulation', WebkitTouchCallout: 'none' }}
                  className={cn(
                    'cursor-grab select-none rounded-xl',
                    lifted && 'scale-[1.02] shadow-popover outline-2 outline-offset-2 outline-[var(--focus)] [outline-style:solid]',
                  )}
                >
                  <TaskCard quiet title={task.title} assignee={task.assignee} due={task.due} priority={task.priority} today={p.today} status={task.status} history={hist} blockers={blockers} locked={locked} critical={critical} />
                </Spotlight>
              </motion.li>
            );
          })}
        </AnimatePresence>
      </ul>
      {ids.length === 0 && p.placeholderAt === null && (
        <p className="grid flex-1 place-items-center px-4 py-8 text-center text-[13px] leading-5 text-muted">
          {EMPTY_COPY[col]}
        </p>
      )}
    </section>
  );
}
