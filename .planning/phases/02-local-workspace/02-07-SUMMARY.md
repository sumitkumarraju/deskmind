---
phase: 02-local-workspace
plan: 07
subsystem: board
tags: [board, accessibility, drag-and-drop, pointer-events, drawer, autosave]
requires: ["02-01", "02-02", "02-03"]
provides:
  - "Keyboard-operable board with assertive live announcements (WS-06, UI-06)"
  - "Pointer and touch drag hook useBoardDrag"
  - "TaskDrawer task detail editor with autosave and delete-undo"
  - "AssigneeFilter chips persisted per tab session"
  - "mergeVisible helper for reordering a filtered column"
affects: [src/app/BoardView.tsx, src/components/TaskCard.tsx, src/components/ui/Spotlight.tsx]
tech-stack:
  added: []
  patterns:
    - "Drag overlay is a cloned DOM node moved by one rAF loop; React state changes only on start, end, or target column/index change"
    - "Snapshot midpoints at drag start (content-relative to the list) so the placeholder never oscillates"
    - "Live region text written through textContent (identical text cleared first so it is announced again)"
key-files:
  created:
    - src/app/AssigneeFilter.tsx
    - src/app/BoardColumn.tsx
    - src/app/useBoardDrag.ts
    - src/app/TaskDrawer.tsx
  modified:
    - src/app/BoardView.tsx
    - src/components/TaskCard.tsx
    - src/components/ui/Spotlight.tsx
    - src/lib/board.ts
    - src/lib/board.test.ts
decisions:
  - "Board: pointer drag keeps the origin card at 0.4 and shows the dashed placeholder only when the target differs from the origin slot"
  - "Board: filtered reorders merge back with mergeVisible (hidden tasks keep their slots)"
  - "Task drawer: status changes apply at once (card moves to top of new column); other fields debounce 400 ms"
metrics:
  duration: 45min
  completed: 2026-12-18
  tasks: 3
  files: 9
---

# Phase 2 Plan 07: Board Rebuild Summary

The board now works fully from the keyboard: Space picks a card up, arrow keys move it, Space or Enter drops it and Esc cancels. Each step is read out in an assertive live region using the UI-SPEC wording. Cards also drag by mouse or by touch long-press, with a z-70 overlay driven by rAF, a dashed placeholder, a highlighted target column and auto-scroll. The board has assignee filter chips that last for the tab session, and a task drawer that autosaves and offers delete with undo. HTML5 drag and drop is gone.

## What was built

- **Task 1** (`6f969e8`): keyboard board, filter, columns and cards.
  - `TaskCard`:
    - Avatar colours come from `light-dark()`, and the initial is now 12/500 (it was 11/600).
    - New optional `today` and `status` props give `Today`/`Tomorrow` labels, the overdue state (`text-danger` plus sr-only `Overdue`) and done styling.
    - The high-priority flag uses `text-accent-text`. The due chip is now `rounded-lg px-2 py-1`.
    - Landing and HeroDemo compile unchanged.
  - `AssigneeFilter`:
    - Chips: `All`, one per member (avatar, name and mono count; owners not on the roster get chips too) and `Unassigned`.
    - Each chip uses `aria-pressed`. Chips are 32px tall, or 44px on coarse pointers.
    - Below 768px the chips sit in one horizontally scrolling row with snap.
  - `BoardColumn`:
    - Header shows the count as `{visible}` or `{visible} of {total}`. Each column has its own empty-state copy.
    - Card wrapper: `role="button"`, `aria-roledescription="Draggable task"`, `aria-describedby="board-instructions"`, wrapped in Spotlight.
    - A lifted card gets a static 2px `--focus` outline, `scale-[1.02]` and `shadow-popover`.
    - During a keyboard lift, `layout={false}` and exit animations are off.
  - `BoardView`:
    - Keeps the `BoardView()` signature. The `h1` "Board" (`tabIndex=-1`) is visible on mobile and `sr-only` from md up.
    - The focus model uses a Map of card elements and `keyFocus`. A `useLayoutEffect` refocuses the lifted card after it remounts in another column.
    - Delete moves focus to the next card, then the previous one, then the column, and shows an Undo toast plus an announcement.
    - The filter is saved in `sessionStorage['deskmind:board-filter']`. It is validated as an array of at most 50 strings, each at most 100 characters.
    - Mobile uses a `Segmented` control (`layoutId="board-col"`) with counts. Left/Right across columns switches the visible segment.
    - Empty states: the empty board, and a filter with no matches.
  - `board.ts`: added `mergeVisible` with a test.
- **Task 2** (`f0baea5`): `useBoardDrag`.
  - Mouse drags start after 4px. Touch drags start after a 250ms hold with less than 8px of movement, then vibrate.
  - Uses `setPointerCapture` plus window listeners. Extra pointers are ignored.
  - While a touch drag is active, a non-passive `touchmove` handler stops the page scrolling and the browser cancelling the pointer. The long-press context menu is suppressed.
  - The overlay is a `cloneNode(true)` copy with ARIA, id and tabindex removed and `inert` set. It has `zIndex = '70'` and `--shadow-pop`, and is scaled 1.03 and rotated 1.5deg. Scale and rotation are dropped under reduced motion.
  - One rAF loop runs only while dragging. It writes the transform, hit-tests columns by x (with an 8px gutter allowance) and mobile segments, works out the slot with `dropIndex` over midpoints taken at drag start, and auto-scrolls within 48px of the scroller edge.
  - On drop, the overlay settles into the placeholder over 200ms with ease-in-out before `onDrop`. Esc and pointercancel settle it back to the origin.
  - `wasDrag()` stops the click that ends a drag from opening the drawer.
  - BoardView gets `draggingId` (the origin card shows at 0.4), `dropTarget`, `placeholderAt` and `instantId` (the moved card skips its enter/exit animation once). On drop it calls `reorderColumn` through `mergeVisible` and announces `pointerDrop`.
- **Task 3** (`3cb3509`): `TaskDrawer` and deep links.
  - Fields: Title (autosizing, Heading 20/500; an empty title reverts and shows `A task needs a title.`), Status, Owner, Due (formatted value plus a clear button), Priority, Notes (capped at 20,000 characters) and `From {note}`.
  - The footer has `Delete task` (danger-ghost) and a `SaveIndicator`, which shows `Saving…` while the debounce is pending.
  - Edits accumulate and are saved with `updateTask` after 400ms. They are flushed on close, on unmount and before following the source link.
  - Changing the status calls `reorderColumn(status, [id, ...rest])`, which moves the card to the top of the new column.
  - BoardView opens the drawer from `route.taskId`. An unknown id does a replace-navigate to `/app/board` (T-02-30). On close, focus returns to the card that opened the drawer.

## Verification

- `npm test`: 369/369 pass (1 new board test).
- `npx tsc -b`: exit 0. `npx vite build`: success. Workspace chunk is 44.6 KB gzip.
- `node --test scripts/bundle-budget.test.ts`: 154.6 KB gzip, under the 250 KB limit.
- `npm run lint`: 0 errors, no new warnings. The people.ts, TypeText and Dropzone warnings were already there.
- All acceptance greps for the 3 tasks match. `aria-grabbed`, `aria-dropeffect` and `draggable` do not appear. `git diff src/landing/` is empty.
- Dev server on :5180 belongs to the orchestrator and was not restarted. `/app/board?task=x` returns 200.
- Headless Chrome smoke run over CDP against :5180, with a fresh profile and the script in the scratchpad (not committed):
  - Keyboard pick-up, move and drop announced `Picked up … To do, position 1 of 1. …`, then `Doing, position 1 of 2.`, then `Dropped … in Doing, position 1 of 2.` Focus stayed on the moved card.
  - Enter opened the drawer at `?task=<id>`. Esc closed it and focus went back to the card.
  - A mouse drag from Doing to Done showed the overlay (z 70), the placeholder and the Done highlight. The drop persisted, announced `Moved … to Done.` and did not open the drawer.
  - The Delete key gave the Undo toast and announced `Deleted … Press ⌘ Z to undo.` Focus moved to the next card.
  - Typing in drawer Notes showed `Saving…`, then `Saved`, and the text was written to `deskmind:meta`. A status change to Done moved the card.
  - The filter chip set sessionStorage and survived a reload. A malformed stored filter was ignored.
  - At 375px only one column showed, segments read `To do 1 | Doing 0 | Done 2`, the page did not scroll horizontally and the h1 was visible.
  - In dark mode the avatar background was `oklch(0.36 0.06 h)`.
  - `/app/board?task=nope` replaced the URL with `/app/board`.
  - No console errors or exceptions.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Correctness] `mergeVisible` in board.ts with a test**
- **Found during:** Task 1
- **Issue:** The plan describes the merge for filtered reorders but puts it inside BoardView. It is logic that is easy to get wrong, so it needs a test.
- **Fix:** A pure `mergeVisible(full, visibleOrder, isVisible)` in `src/lib/board.ts`, with 5 cases in `board.test.ts`.
- **Commit:** 6f969e8

**2. [Rule 3 - Blocking] Spotlight needed a `ref` prop**
- **Issue:** Cards register their element for focus management, but Spotlight's Props type had no `ref`.
- **Fix:** Added `ref?: Ref<HTMLDivElement>` to the Spotlight Props type. React 19 passes it through `...rest` to the div.
- **Commit:** 6f969e8

**3. [Contract extension] useBoardDrag options and return value**
- **Change:** `onActiveChange` also receives `index`, `origin` and `height`, which the placeholder position and height need.
- **Additions:** optional `segmentEls` and `onSegmentHold` for the mobile segment drop targets, and a `remeasure()` return value used after a segment switch mid-drag.
- **Compatibility:** The required contract fields are unchanged.
- **Commit:** f0baea5

### Design choices within the spec

- **Placeholder and faded origin card:** the plan asks for both a faded origin card (0.4) and a dashed placeholder at the origin slot. Showing both at the origin would draw two slots. So the faded card marks the origin, and the dashed placeholder appears only when the target slot is somewhere else.
- **Drawer status change is immediate:** it is not debounced, because it reorders the board through `reorderColumn`.
- **TaskCard Avatar:** the orchestrator asked for `text-[11px] font-semibold` to become `text-[12px] font-medium`. Done.

## Known Stubs

None.

## Threat Flags

None. Mitigations are in place:
- T-02-29: filter JSON is parsed inside try/catch and must be an array of at most 50 strings, each at most 100 characters.
- T-02-30: an unknown `?task=` does a replace-navigate.
- T-02-31: the overlay is a clone of React DOM, and the live region is set through `textContent`. There is no `dangerouslySetInnerHTML`.
- T-02-32: there is a single rAF loop, and only while a drag is active. It stops on settle and on unmount.

## Notes for the browser check

- On desktop, Tab to a card, then press Space, ArrowRight and Space. The card should jump with no animation. Press Enter to open the drawer and Esc to close it. Focus should return to the card.
- Drag a card by mouse into another column. You should see the overlay tilt, the dashed slot and the accent column, then a 200ms settle.
- At 375px with touch emulation, a long-press of 250ms starts the drag. Holding over a segment for 400ms switches the column.
- The sample workspace has only 3 tasks, so the Todo column can empty quickly. The empty column copy is `Nothing to do. Add tasks from a note.`

## Self-Check: PASSED
