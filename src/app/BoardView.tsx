import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Path, Plus, UsersThree } from '@phosphor-icons/react';
import { AddTaskForm } from './AddTaskForm.tsx';
import { AssigneeFilter } from './AssigneeFilter.tsx';
import { BoardColumn } from './BoardColumn.tsx';
import { GettingStarted } from './GettingStarted.tsx';
import { TaskDrawer } from './TaskDrawer.tsx';
import { UpNextCard } from './UpNextCard.tsx';
import { useBoardDrag, type DragActive, type DragDrop } from './useBoardDrag.ts';
import { Button } from '../components/ui/Button.tsx';
import { EmptyState } from '../components/ui/EmptyState.tsx';
import { Segmented } from '../components/ui/Segmented.tsx';
import { todayIso } from '../engine/dates.ts';
import {
  announce,
  COL_LABEL,
  COLS,
  filterTasks,
  keyFocus,
  keyMove,
  locate,
  mergeVisible,
  moveTo,
  toColumns,
  UNASSIGNED,
  type ArrowKey,
  type Col,
  type Columns,
  type Loc,
} from '../lib/board.ts';
import { criticalPath } from '../lib/dependencies.ts';
import { modLabel } from '../lib/platform.ts';
import { navigate, useRoute } from '../lib/router.ts';
import { deleteTask, getState, reorderColumn, restoreDeleted, useWorkspace } from '../lib/store.ts';
import { toast } from '../lib/toast.ts';

const FILTER_KEY = 'deskmind:board-filter';
const MAX_FILTER = 50;

/** T-02-29: only an array of at most 50 short strings is accepted; anything else is ignored. */
function readFilter(): Set<string> {
  try {
    const raw = window.sessionStorage.getItem(FILTER_KEY);
    if (!raw) return new Set();
    const v: unknown = JSON.parse(raw);
    if (!Array.isArray(v) || v.length > MAX_FILTER || !v.every((x) => typeof x === 'string' && x.length <= 100)) return new Set();
    return new Set(v as string[]);
  } catch {
    return new Set();
  }
}

function writeFilter(s: Set<string>): void {
  try {
    if (s.size) window.sessionStorage.setItem(FILTER_KEY, JSON.stringify([...s]));
    else window.sessionStorage.removeItem(FILTER_KEY);
  } catch {
    // Storage blocked: the filter lasts until the view unmounts.
  }
}

const ARROWS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

type Lift = { id: string; origin: Loc; preview: Columns };
type PendingFocus = { kind: 'card'; id: string } | { kind: 'col'; col: Col } | null;

export function BoardView() {
  const { tasks, members, notes } = useWorkspace();
  const route = useRoute();
  const taskId = route.view === 'board' ? route.taskId : null;
  const today = todayIso();

  const [selected, setSelected] = useState<Set<string>>(readFilter);
  const [lift, setLift] = useState<Lift | null>(null);
  const [mobileCol, setMobileCol] = useState<Col>('todo');
  const [showCritical, setShowCritical] = useState(false);
  const [adding, setAdding] = useState(false);
  const addButton = useRef<HTMLButtonElement>(null);

  const cards = useRef(new Map<string, HTMLElement>());
  const sections = useRef<Record<Col, HTMLElement | null>>({ todo: null, doing: null, done: null });
  const lists = useRef<Record<Col, HTMLUListElement | null>>({ todo: null, doing: null, done: null });
  const live = useRef<HTMLDivElement>(null);
  const pendingFocus = useRef<PendingFocus>(null);
  const segments = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<DragActive | null>(null);
  const [instantId, setInstantId] = useState<string | null>(null);

  const tasksById = useMemo(() => new Map(tasks.map((t) => [t.id, t])), [tasks]);
  const allCols = useMemo(() => toColumns(tasks), [tasks]);
  const visibleTasks = useMemo(() => filterTasks(tasks, selected), [tasks, selected]);
  const visibleIds = useMemo(() => new Set(visibleTasks.map((t) => t.id)), [visibleTasks]);
  const cols = useMemo(() => toColumns(visibleTasks), [visibleTasks]);
  const shown = lift ? lift.preview : cols;
  // SIG-04: longest open blocker chain, computed only while the toggle is on (T-03.1-10).
  const pathIds = useMemo(() => (showCritical ? criticalPath(tasks) : []), [showCritical, tasks]);
  const criticalIds = useMemo(() => (showCritical ? new Set(pathIds) : null), [showCritical, pathIds]);
  const openTaskObj = taskId ? (tasksById.get(taskId) ?? null) : null;
  const opener = useRef<string | null>(null);

  // T-02-30: ?task= is user-controlled. Unknown ids (deleted, mistyped) fall back to the board.
  useEffect(() => {
    if (taskId && !tasksById.has(taskId)) navigate('/app/board', { replace: true });
  }, [taskId, tasksById]);

  // Drawer closed: return focus to the card that opened it (the Drawer also restores its trigger).
  const prevTaskId = useRef(taskId);
  useEffect(() => {
    const was = prevTaskId.current;
    prevTaskId.current = taskId;
    if (!was || taskId) return;
    const id = opener.current ?? was;
    opener.current = null;
    const t = window.setTimeout(() => cards.current.get(id)?.focus({ preventScroll: true }), 220);
    return () => window.clearTimeout(t);
  }, [taskId]);
  const filtered = selected.size > 0;

  const say = useCallback((msg: string) => {
    const el = live.current;
    if (!el) return;
    // T-02-31: textContent only. Identical text is cleared first so it is announced again.
    if (el.textContent === msg) {
      el.textContent = '';
      window.setTimeout(() => {
        el.textContent = msg;
      }, 50);
    } else el.textContent = msg;
  }, []);

  const registerCard = useCallback((id: string, el: HTMLElement) => {
    cards.current.set(id, el);
    return () => {
      if (cards.current.get(id) === el) cards.current.delete(id);
    };
  }, []);

  // The lifted card keeps its React key; when it changes column it remounts, so refocus it.
  useLayoutEffect(() => {
    if (!lift) return;
    const el = cards.current.get(lift.id);
    if (el && document.activeElement !== el) el.focus();
  }, [lift]);
  // Deferred focus (after delete, or after a mobile segment switch made the target visible).
  useLayoutEffect(() => {
    const p = pendingFocus.current;
    if (!p) return;
    pendingFocus.current = null;
    if (p.kind === 'card') cards.current.get(p.id)?.focus();
    else sections.current[p.col]?.focus();
  });

  function updateFilter(next: Set<string>) {
    setSelected(next);
    writeFilter(next);
  }

  function focusLoc(at: Loc | null, fallbackCol: Col) {
    const col = at ? at.col : fallbackCol;
    setMobileCol(col);
    const id = at ? cols[at.col][at.index] : undefined;
    const el = id ? cards.current.get(id) : undefined;
    // Below 768px the target column may be hidden until the segment switches.
    if (el && el.offsetParent !== null) el.focus();
    else pendingFocus.current = id ? { kind: 'card', id } : { kind: 'col', col };
  }

  /** Persist column orders computed on the visible (possibly filtered) ids. */
  function commitCols(next: Columns, changed: Col[]) {
    const full = toColumns(getState().tasks);
    for (const col of new Set(changed)) {
      reorderColumn(col, mergeVisible(full[col], next[col], (id) => visibleIds.has(id)));
    }
  }

  function openTask(id: string) {
    opener.current = id;
    navigate('/app/board?task=' + encodeURIComponent(id));
  }

  function onPointerDrop({ id, to }: DragDrop) {
    const task = tasksById.get(id);
    const from = locate(cols, id);
    if (!task || !from) return;
    setMobileCol(to.col);
    if (from.col === to.col && from.index === to.index) return;
    setInstantId(id);
    commitCols(moveTo(cols, id, to), [from.col, to.col]);
    say(announce.pointerDrop(task.title, to.col));
  }

  const dnd = useBoardDrag({
    columnEls: () => lists.current,
    onDrop: onPointerDrop,
    onActiveChange: setDrag,
    // Below 768px the column segments are drop targets (hold 400 ms to switch, drop to append).
    segmentEls: () => {
      const radios = segments.current?.offsetParent ? segments.current.querySelectorAll<HTMLElement>('[role="radio"]') : null;
      return radios ? Array.from(radios).map((el, i) => ({ col: COLS[i], el })) : [];
    },
    onSegmentHold: setMobileCol,
    disabled: lift !== null,
  });
  const { remeasure } = dnd;

  // A segment switch mid-drag shows another column: measure its cards again.
  useLayoutEffect(() => {
    remeasure();
  }, [mobileCol, remeasure]);

  // The moved card skips its enter/exit animation once, then animates normally again.
  useEffect(() => {
    if (!instantId) return;
    const t = window.setTimeout(() => setInstantId(null), 300);
    return () => window.clearTimeout(t);
  }, [instantId]);

  function onCardClick(id: string) {
    if (dnd.wasDrag()) return;
    openTask(id);
  }

  function removeTask(id: string) {
    const at = locate(cols, id);
    const t = deleteTask(id);
    if (!t) return;
    if (at) {
      const rest = cols[at.col].filter((x) => x !== id);
      const nextId = rest[at.index] ?? rest[at.index - 1];
      pendingFocus.current = nextId ? { kind: 'card', id: nextId } : { kind: 'col', col: at.col };
    }
    toast({ text: 'Deleted “' + t.title + '”', action: { label: 'Undo', onClick: restoreDeleted } });
    say(announce.deleted(t.title, modLabel() === '⌘' ? '⌘' : 'Control'));
  }

  function cancelLift() {
    if (!lift) return;
    const task = tasksById.get(lift.id);
    setLift(null);
    setMobileCol(lift.origin.col);
    if (task) say(announce.cancel(task.title, lift.origin.col, lift.origin.index + 1));
  }

  function onCardKeyDown(e: KeyboardEvent<HTMLElement>, id: string) {
    if (e.altKey || e.metaKey || e.ctrlKey) return;
    const key = e.key;
    const task = tasksById.get(id);
    if (!task) return;

    if (lift && lift.id === id) {
      if (ARROWS.has(key)) {
        e.preventDefault();
        const next = keyMove(lift.preview, id, key as ArrowKey);
        if (next === lift.preview) return;
        const at = locate(next, id);
        if (!at) return;
        setLift({ ...lift, preview: next });
        setMobileCol(at.col);
        say(announce.move(at.col, at.index + 1, next[at.col].length));
      } else if (key === ' ' || key === 'Enter') {
        e.preventDefault();
        const at = locate(lift.preview, id);
        if (!at) return;
        commitCols(lift.preview, [lift.origin.col, at.col]);
        setLift(null);
        say(announce.drop(task.title, at.col, at.index + 1, lift.preview[at.col].length));
      } else if (key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        cancelLift();
      } else if (key === 'Tab') {
        cancelLift();
      }
      return;
    }

    const from = locate(cols, id);
    if (!from) return;
    if (ARROWS.has(key) || key === 'Home' || key === 'End') {
      e.preventDefault();
      const to = keyFocus(cols, from, key as ArrowKey | 'Home' | 'End');
      if (to && to.col === from.col && to.index === from.index) return;
      const side = key === 'ArrowLeft' ? -1 : key === 'ArrowRight' ? 1 : 0;
      focusLoc(to, COLS[COLS.indexOf(from.col) + side] ?? from.col);
    } else if (key === 'Enter') {
      e.preventDefault();
      openTask(id);
    } else if (key === ' ') {
      e.preventDefault();
      setLift({ id, origin: from, preview: cols });
      say(announce.pickUp(task.title, from.col, from.index + 1, cols[from.col].length));
    } else if (key === 'Delete' || key === 'Backspace') {
      e.preventDefault();
      removeTask(id);
    }
  }

  function onCardBlur(id: string) {
    if (!lift || lift.id !== id) return;
    // Moving across columns remounts the card; only cancel when focus really left it.
    window.setTimeout(() => {
      const el = cards.current.get(id);
      if (el && document.activeElement !== el) cancelLiftById(id);
    }, 0);
  }

  function cancelLiftById(id: string) {
    setLift((cur) => {
      if (!cur || cur.id !== id) return cur;
      const task = tasksById.get(id);
      if (task) say(announce.cancel(task.title, cur.origin.col, cur.origin.index + 1));
      return null;
    });
  }

  function placeholderFor(col: Col): number | null {
    if (!drag || drag.overCol !== col) return null;
    // Over its own slot, the faded origin card already marks the spot.
    if (drag.origin.col === col && drag.origin.index === drag.index) return null;
    return drag.index;
  }

  const toolbar = (
    <div className="flex shrink-0 flex-col gap-4 px-4 pt-4 md:px-6 md:pt-6 lg:px-8 lg:pt-8">
      <div className="flex items-center justify-between gap-3">
        <h1 tabIndex={-1} className="text-[24px] font-semibold leading-8 tracking-[-0.02em] text-ink outline-none">
          Board
        </h1>
        {tasks.length > 0 && !adding && (
          <Button ref={addButton} icon={<Plus size={14} weight="bold" aria-hidden />} onClick={() => setAdding(true)} className="max-md:h-11">
            Add task
          </Button>
        )}
      </div>
      {tasks.length > 0 && adding && (
        <AddTaskForm
          autoFocus
          onCancel={() => {
            setAdding(false);
            window.requestAnimationFrame(() => addButton.current?.focus());
          }}
        />
      )}
      {tasks.length > 0 && (
        <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
          <AssigneeFilter members={members} tasks={tasks} selected={selected} onChange={updateFilter} />
          <div className="flex shrink-0 items-center gap-3">
            {showCritical && pathIds.length === 0 && <span className="text-[12px] leading-4 text-muted">No blocked tasks yet.</span>}
            <Button
              variant={showCritical ? 'ink' : 'ghost'}
              size="sm"
              aria-pressed={showCritical}
              onClick={() => setShowCritical((v) => !v)}
              icon={<Path size={16} weight="bold" aria-hidden />}
              className="max-md:-my-3 max-md:-ml-3.5 [@media(pointer:coarse)]:h-11"
            >
              Critical path
            </Button>
          </div>
        </div>
      )}
      <UpNextCard tasks={tasks} notes={notes} />
    </div>
  );
  const drawer = <TaskDrawer task={openTaskObj} members={members} notes={notes} onClose={() => navigate('/app/board')} />;
  const liveRegion = <div ref={live} aria-live="assertive" aria-atomic="true" className="sr-only" />;

  if (tasks.length === 0) {
    return (
      <div className="flex min-h-0 flex-1 flex-col overflow-auto">
        {toolbar}
        {liveRegion}
        {drawer}
        <GettingStarted />
      </div>
    );
  }

  if (filtered && visibleTasks.length === 0) {
    const names = [...selected].map((s) => (s === UNASSIGNED ? 'Unassigned' : s)).join(', ');
    return (
      <div className="flex min-h-0 flex-1 flex-col overflow-auto">
        {toolbar}
        {liveRegion}
        {drawer}
        <EmptyState
          icon={UsersThree}
          heading={`No tasks for ${names}`}
          body="Try another teammate or clear the filter."
          actions={
            <Button variant="secondary" onClick={() => updateFilter(new Set())}>
              Clear filter
            </Button>
          }
        />
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-auto">
      {toolbar}
      {drawer}
      <p id="board-instructions" className="sr-only">
        Press Space to pick up, Enter to open.
      </p>
      {liveRegion}
      <div ref={segments} className="shrink-0 px-4 pt-3 md:hidden">
        <Segmented<Col>
          label="Column"
          layoutId="board-col"
          value={mobileCol}
          onChange={setMobileCol}
          options={COLS.map((c) => ({ value: c, label: COL_LABEL[c], count: shown[c].length }))}
          className="flex w-full"
        />
      </div>
      <div className="grid flex-1 grid-cols-1 content-start gap-4 p-4 pb-6 md:grid-cols-3 md:px-6 md:pt-6 lg:gap-5 lg:px-8 lg:pb-8">
        {COLS.map((col) => (
          <BoardColumn
            key={col}
            col={col}
            ids={shown[col]}
            tasksById={tasksById}
            total={allCols[col].length}
            filtered={filtered}
            today={today}
            liftedId={lift?.id ?? null}
            draggingId={dnd.draggingId}
            instantId={instantId}
            dropTarget={drag?.overCol === col}
            hiddenOnMobile={col !== mobileCol}
            registerCard={registerCard}
            onCardKeyDown={onCardKeyDown}
            onCardPointerDown={dnd.onPointerDown}
            onCardClick={onCardClick}
            onCardBlur={onCardBlur}
            sectionRef={(el) => {
              sections.current[col] = el;
            }}
            listRef={(el) => {
              lists.current[col] = el;
            }}
            placeholderAt={placeholderFor(col)}
            placeholderHeight={drag?.height ?? 0}
            criticalIds={criticalIds}
          />
        ))}
      </div>
    </div>
  );
}
