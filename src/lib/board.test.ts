import { test } from 'node:test';
import assert from 'node:assert/strict';
import { announce, boardCount, COL_LABEL, COLS, dropIndex, filterTasks, keyFocus, keyMove, locate, moveTo, toColumns, UNASSIGNED, type Columns } from './board.ts';
import { sampleState } from './sample.ts';

function frozen(c: Columns): Columns {
  return Object.freeze({ todo: Object.freeze([...c.todo]), doing: Object.freeze([...c.doing]), done: Object.freeze([...c.done]) }) as Columns;
}

const base = (): Columns => frozen({ todo: ['a', 'b', 'c', 'd'], doing: ['e'], done: [] });

test('constants', () => {
  assert.deepEqual([...COLS], ['todo', 'doing', 'done']);
  assert.deepEqual(COL_LABEL, { todo: 'To do', doing: 'Doing', done: 'Done' });
});

test('toColumns sorts by position then id', () => {
  const cols = toColumns([
    { id: 'z', status: 'todo', position: 2 },
    { id: 'y', status: 'todo', position: 1 },
    { id: 'x', status: 'todo', position: 1 },
    { id: 'w', status: 'done', position: 0 },
  ]);
  assert.deepEqual(cols, { todo: ['x', 'y', 'z'], doing: [], done: ['w'] });
});

test('locate', () => {
  assert.deepEqual(locate(base(), 'c'), { col: 'todo', index: 2 });
  assert.equal(locate(base(), 'nope'), null);
});

test('moveTo removes first, inserts at clamped index and never mutates', () => {
  const c = base();
  assert.deepEqual(moveTo(c, 'a', { col: 'todo', index: 2 }).todo, ['b', 'c', 'a', 'd']);
  assert.deepEqual(moveTo(c, 'a', { col: 'done', index: 9 }).done, ['a']);
  assert.deepEqual(c.todo, ['a', 'b', 'c', 'd']);
});

test('keyMove ArrowDown at the last index is a no-op', () => {
  const c = base();
  assert.deepEqual(keyMove(c, 'd', 'ArrowDown'), c);
  assert.deepEqual(keyMove(c, 'b', 'ArrowDown').todo, ['a', 'c', 'b', 'd']);
});

test('keyMove ArrowUp from index 0 is a no-op', () => {
  const c = base();
  assert.deepEqual(keyMove(c, 'a', 'ArrowUp'), c);
  assert.deepEqual(keyMove(c, 'c', 'ArrowUp').todo, ['a', 'c', 'b', 'd']);
});

test('keyMove ArrowRight clamps the index to the target length', () => {
  const next = keyMove(base(), 'd', 'ArrowRight');
  assert.deepEqual(next.doing, ['e', 'd']);
  assert.deepEqual(next.todo, ['a', 'b', 'c']);
});

test('keyMove ArrowLeft from todo and ArrowRight from done are no-ops', () => {
  const c = base();
  assert.deepEqual(keyMove(c, 'a', 'ArrowLeft'), c);
  const d = frozen({ todo: [], doing: [], done: ['q'] });
  assert.deepEqual(keyMove(d, 'q', 'ArrowRight'), d);
  assert.deepEqual(keyMove(d, 'q', 'ArrowLeft'), { todo: [], doing: ['q'], done: [] });
});

test('keyFocus Left/Right go to the same index or the last card', () => {
  const c = base();
  assert.deepEqual(keyFocus(c, { col: 'todo', index: 2 }, 'ArrowRight'), { col: 'doing', index: 0 });
  assert.deepEqual(keyFocus(c, { col: 'doing', index: 0 }, 'ArrowLeft'), { col: 'todo', index: 0 });
  assert.equal(keyFocus(c, { col: 'doing', index: 0 }, 'ArrowRight'), null);
});

test('keyFocus Up/Down/Home/End within a column', () => {
  const c = base();
  assert.deepEqual(keyFocus(c, { col: 'todo', index: 1 }, 'ArrowDown'), { col: 'todo', index: 2 });
  assert.deepEqual(keyFocus(c, { col: 'todo', index: 3 }, 'ArrowDown'), { col: 'todo', index: 3 });
  assert.deepEqual(keyFocus(c, { col: 'todo', index: 0 }, 'ArrowUp'), { col: 'todo', index: 0 });
  assert.deepEqual(keyFocus(c, { col: 'todo', index: 2 }, 'Home'), { col: 'todo', index: 0 });
  assert.deepEqual(keyFocus(c, { col: 'todo', index: 1 }, 'End'), { col: 'todo', index: 3 });
});

test('dropIndex counts midpoints above the pointer', () => {
  assert.equal(dropIndex([10, 30, 50], 35), 2);
  assert.equal(dropIndex([10, 30, 50], 0), 0);
  assert.equal(dropIndex([], 100), 0);
});

test('filterTasks', () => {
  const tasks = [{ id: 1, assignee: 'Priya' }, { id: 2, assignee: null }, { id: 3, assignee: 'Tomas' }];
  assert.equal(filterTasks(tasks, new Set()).length, 3);
  assert.deepEqual(filterTasks(tasks, new Set(['Priya', UNASSIGNED])).map((t) => t.id), [1, 2]);
});

test('announcements', () => {
  assert.equal(announce.pickUp('Fix bug', 'todo', 2, 5), 'Picked up Fix bug. To do, position 2 of 5. Use arrow keys to move, Space to drop, Escape to cancel.');
  assert.equal(announce.move('doing', 1, 3), 'Doing, position 1 of 3.');
  assert.equal(announce.drop('Fix bug', 'done', 4, 4), 'Dropped Fix bug in Done, position 4 of 4.');
  assert.equal(announce.cancel('Fix bug', 'todo', 2), 'Move cancelled. Fix bug is back in To do, position 2.');
  assert.equal(announce.pointerDrop('Fix bug', 'doing'), 'Moved Fix bug to Doing.');
  assert.equal(announce.deleted('Fix bug', '⌘'), 'Deleted Fix bug. Press ⌘ Z to undo.');
});

test('mergeVisible keeps hidden ids in place', async () => {
  const { mergeVisible } = await import('./board.ts');
  const vis = (s: string) => (id: string) => s.includes(id);
  // No filter: the visible order is the result.
  assert.deepEqual(mergeVisible(['a', 'b', 'c'], ['c', 'a', 'b'], () => true), ['c', 'a', 'b']);
  // a and c visible, b hidden: swapping a and c keeps b in the middle.
  assert.deepEqual(mergeVisible(['a', 'b', 'c'], ['c', 'a'], vis('ac')), ['c', 'b', 'a']);
  // A visible card left the column: its slot disappears.
  assert.deepEqual(mergeVisible(['a', 'b', 'c'], ['c'], vis('ac')), ['c', 'b']);
  // A card arrived from another column at the top of the visible list.
  assert.deepEqual(mergeVisible(['a', 'b', 'c'], ['x', 'a', 'c'], vis('acx')), ['x', 'b', 'a', 'c']);
  // Empty column.
  assert.deepEqual(mergeVisible([], ['x'], () => true), ['x']);
});

test('boardCount is every card on the board, so the sidebar badge matches the All chip and the columns', () => {
  let n = 0;
  const { tasks } = sampleState('2026-12-19', () => `id-${++n}`);
  const cols = toColumns(tasks);
  assert.equal(boardCount(tasks), cols.todo.length + cols.doing.length + cols.done.length);
  assert.equal(boardCount(tasks), filterTasks(tasks, new Set()).length);
  assert.ok(tasks.some((t) => t.status === 'done'), 'the seed has a done card, which the old open-only badge left out');
});
