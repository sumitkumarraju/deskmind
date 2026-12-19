// Pure board model (D-07): columns, keyboard focus and moves, pointer drop index,
// assignee filter and live-region announcement strings. No DOM access.

export type Col = 'todo' | 'doing' | 'done';
export const COLS: readonly Col[] = ['todo', 'doing', 'done'];
export const COL_LABEL: Record<Col, string> = { todo: 'To do', doing: 'Doing', done: 'Done' };
export type Columns = Record<Col, string[]>;
export type Loc = { col: Col; index: number };
export type ArrowKey = 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight';

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

export function toColumns(tasks: readonly { id: string; status: Col; position: number }[]): Columns {
  const sorted = [...tasks].sort((a, b) => a.position - b.position || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const cols: Columns = { todo: [], doing: [], done: [] };
  for (const t of sorted) if (cols[t.status]) cols[t.status].push(t.id);
  return cols;
}

export function locate(cols: Columns, id: string): Loc | null {
  for (const col of COLS) {
    const index = cols[col].indexOf(id);
    if (index >= 0) return { col, index };
  }
  return null;
}

export function moveTo(cols: Columns, id: string, to: Loc): Columns {
  const next: Columns = { todo: cols.todo.filter((x) => x !== id), doing: cols.doing.filter((x) => x !== id), done: cols.done.filter((x) => x !== id) };
  const target = next[to.col];
  target.splice(clamp(to.index, 0, target.length), 0, id);
  return next;
}

function adjacent(col: Col, key: 'ArrowLeft' | 'ArrowRight'): Col | null {
  const i = COLS.indexOf(col) + (key === 'ArrowLeft' ? -1 : 1);
  return i >= 0 && i < COLS.length ? COLS[i] : null;
}

/** Move a picked-up card. Returns the same object when the move is a no-op. */
export function keyMove(cols: Columns, id: string, key: ArrowKey): Columns {
  const at = locate(cols, id);
  if (!at) return cols;
  if (key === 'ArrowUp' || key === 'ArrowDown') {
    const index = at.index + (key === 'ArrowUp' ? -1 : 1);
    if (index < 0 || index >= cols[at.col].length) return cols;
    return moveTo(cols, id, { col: at.col, index });
  }
  const col = adjacent(at.col, key);
  if (!col) return cols;
  return moveTo(cols, id, { col, index: clamp(at.index, 0, cols[col].length) });
}

/** Focus navigation between cards. Null when the target column is empty. */
export function keyFocus(cols: Columns, from: Loc, key: ArrowKey | 'Home' | 'End'): Loc | null {
  const len = cols[from.col].length;
  switch (key) {
    case 'ArrowUp':
    case 'ArrowDown': {
      if (!len) return null;
      return { col: from.col, index: clamp(from.index + (key === 'ArrowUp' ? -1 : 1), 0, len - 1) };
    }
    case 'Home':
      return len ? { col: from.col, index: 0 } : null;
    case 'End':
      return len ? { col: from.col, index: len - 1 } : null;
    case 'ArrowLeft':
    case 'ArrowRight': {
      const col = adjacent(from.col, key);
      if (!col) return from;
      const n = cols[col].length;
      return n ? { col, index: Math.min(from.index, n - 1) } : null;
    }
  }
}

/** Insertion index for a pointer at y given card midpoints (top to bottom). */
export function dropIndex(midpoints: readonly number[], y: number): number {
  let n = 0;
  for (const m of midpoints) if (m < y) n++;
  return n;
}

export const UNASSIGNED = '__unassigned';

/**
 * The one board count: every card on the board, all three columns. The sidebar "Board" badge and
 * the "All" filter chip both read it, so they always match the columns (they used to disagree:
 * open tasks vs all tasks).
 */
export function boardCount(tasks: readonly unknown[]): number {
  return tasks.length;
}

export function filterTasks<T extends { assignee: string | null }>(tasks: readonly T[], selected: ReadonlySet<string>): T[] {
  if (!selected.size) return [...tasks];
  return tasks.filter((t) => selected.has(t.assignee ?? UNASSIGNED));
}

// i is 1-based in every announcement.
export const announce = {
  pickUp: (title: string, col: Col, i: number, n: number) =>
    `Picked up ${title}. ${COL_LABEL[col]}, position ${i} of ${n}. Use arrow keys to move, Space to drop, Escape to cancel.`,
  move: (col: Col, i: number, n: number) => `${COL_LABEL[col]}, position ${i} of ${n}.`,
  drop: (title: string, col: Col, i: number, n: number) => `Dropped ${title} in ${COL_LABEL[col]}, position ${i} of ${n}.`,
  cancel: (title: string, col: Col, i: number) => `Move cancelled. ${title} is back in ${COL_LABEL[col]}, position ${i}.`,
  pointerDrop: (title: string, col: Col) => `Moved ${title} to ${COL_LABEL[col]}.`,
  deleted: (title: string, mod: string) => `Deleted ${title}. Press ${mod} Z to undo.`,
};

/**
 * Full column order after a reorder done on a filtered view. Hidden ids keep their
 * slots; visible slots are refilled in `visibleOrder` order; extra visible ids (a card
 * that came from another column) go after the last slot.
 */
export function mergeVisible(full: readonly string[], visibleOrder: readonly string[], isVisible: (id: string) => boolean): string[] {
  const out: string[] = [];
  let v = 0;
  for (const id of full) {
    if (!isVisible(id)) out.push(id);
    else if (v < visibleOrder.length) out.push(visibleOrder[v++]);
  }
  while (v < visibleOrder.length) out.push(visibleOrder[v++]);
  return out;
}
