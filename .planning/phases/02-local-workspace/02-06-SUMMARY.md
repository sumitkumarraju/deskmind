---
phase: 02-local-workspace
plan: 06
subsystem: ui-notes
tags: [notes, autosave, import, drag-and-drop, extraction, review, confidence, dedupe, typing, decisions]
requires: ["02-01", "02-02", "02-03", "02-05"]
provides:
  - "src/app/NotesView.tsx: routed notes screen (list | editor | review), CRUD with Undo, import, extraction flow"
  - "src/app/NoteList.tsx: sorted note list with meta, counts and header actions"
  - "src/app/noteNav.ts: sortNotes, noteHref, focusNoteItem"
  - "src/app/ReviewPanel.tsx: review step with typing reveal, dedupe, add-to-board, decisions"
  - "src/app/ReviewCard.tsx: editable extracted task card with confidence flag"
  - "src/components/HighlightEditor.tsx: placeholder, animateMarks, stale, selectSpan, textareaRef (backwards compatible)"
affects: [02-07, 02-08]
tech-stack:
  added: []
  patterns:
    - "Route-driven state resets adjusted during render (seen-value pattern), no effect round-trip"
    - "Module-level result cache per note for the tab session; restored results are marked revealed so they never retype"
    - "One grid for all breakpoints: editor and review share a cell below 1024px and toggle with max-lg:hidden, so one ReviewPanel instance survives tab switches"
key-files:
  created:
    - src/app/NoteList.tsx
    - src/app/noteNav.ts
    - src/app/ReviewPanel.tsx
    - src/app/ReviewCard.tsx
  modified:
    - src/app/NotesView.tsx
    - src/components/HighlightEditor.tsx
key-decisions:
  - "Full extraction results are cached per note in memory for the session; after a reload, an unchanged note rebuilds them silently (about 6 ms), and a changed note shows the idle panel plus the 'Note changed since extraction' line (only the summary is persisted)"
  - "On mobile the review panel's own sticky footer is the 'Add N tasks' action bar (no registerAdd callback); the NotesView bar shows 'Extract tasks' otherwise"
  - "Route focus target is an sr-only h1[tabindex=-1] with the note title; the list heading is the h1 only on /app"
  - "?q= jump selects the first case-insensitive hit of the first query word, skipped if lowercasing changes the body length"
metrics:
  duration: "~40 min"
  completed: "2026-12-18"
  tasks: 3
  files: 6
---

# Phase 2 Plan 06: Notes, Extraction and Review Summary

The notes screen is now production quality. It is routed by `/app/notes/:id` and has an autosave indicator, Undo on delete, and import by picker, drop or palette request. Extraction shows skeleton and error states, and results restore when you come back to a note. The review step lets you edit each task, flags confidence below 60%, skips tasks already on the board, types results in once and lists the note's decisions, which jump to their span in the editor.

## What was built

- **Task 1** (`c715cfd`): NoteList, CRUD and import.
  - `NoteList` sorts by `updatedAt` desc and shows `{date} · {N} words`. ListChecks and Scales counts appear once a note is extracted. Arrow Up/Down moves between items, and items are `<a href>` links.
  - `NotesView` reads `useRoute()`. It has the desktop three-column grid, the tablet Note | Review switcher and the mobile detail screen. That screen has a back button, save indicator, overflow menu, 16px title and a sticky action bar that hides while the on-screen keyboard is open.
  - New note focuses and selects the title. Delete goes to the next note, shows the `Deleted “…”` toast with Undo, and moves focus to the next list item.
  - Import (D-02) uses a hidden picker, a Dropzone over the whole view (Esc cancels) and `consumeImportRequest()` on mount and whenever `importPending` changes. `checkFile` runs before `file.text()`. The UI-SPEC toasts cover type, size, empty, read and too-many. The last imported note opens with `requestAutoExtract`.
  - Empty and not-found states use the spec copy. Record buttons call `openRecord()`.
- **Task 2** (`fb5c779`): editor and extraction flow.
  - `HighlightEditor` uses Editor typography (16/28, 72ch). It adds optional `placeholder`, `animateMarks` (motion marks staggered 60 ms), `stale`, `selectSpan` and `textareaRef`. `selectSpan` focuses the textarea, calls `setSelectionRange`, scrolls the mark into view and flashes an accent mark for 900 ms on a separate mirror layer. Decision marks use `--line-strong`. `HeroDemo.tsx` is unchanged.
  - The per-note `ExState` has a request counter. Results call `saveExtraction(toExtraction(...))`, and the reveal key is `noteId:bodyHash`. An unchanged note rebuilds its results silently and marks them revealed. Edits keep results visible but stale.
  - `?d=` uses `resolveSpan` and `?q=` selects the first hit. The skeleton appears after 150 ms and is held at least 300 ms. The engine and per-note error states are separate. The idle panel says `Tasks appear here` with the kbd hint.
- **Task 3** (`29e4e70`): review panel and cards.
  - `ReviewCard` has an include checkbox and a title that types in and then becomes a real input. An empty title reverts and shows `A task needs a title.`
    - Confidence shows as mono % plus a 24x3 bar, accent below 0.6, with sr-only text.
    - Low confidence (below 0.6) gives a dashed border, the `Check this` chip and `aria-describedby`.
    - Owner uses the Combobox. The due chip opens the native picker and shows the `from “…”` caption. Priority is a Segmented control.
    - Excluded cards fade to 50%. On-board cards show 60% and the `On board` chip.
  - `ReviewPanel` builds items with `buildReviewItems` and resets them when a new result arrives.
    - On-board status is re-derived from live store tasks.
    - One `useTypeBatch` covers actions and then decisions. Any pointer or key input calls `finishAll`. The radial wash runs once, and a live announcement is made once.
    - It shows the results header plus `in N ms`, the zero-tasks state, and the decisions list or `No decisions in this note.`.
    - The sticky footer has `Select all`/`Select none` and the stateful `Add N tasks` button. It goes to Added for 900 ms, then shows `N tasks added to To do` with `Open board`. `selectedForAdd` runs again against `getState().tasks` at add time.

## Verification

- `npm test`: 368/368 pass
- `npx tsc -b`: exit 0
- `npx vite build`: success
- `npm run lint`: 0 errors. No new warnings; the existing people.ts, Dropzone and TypeText warnings remain.
- `node --test scripts/bundle-budget.test.ts`: 146.0 KB gzip, under the 250 KB limit
- `git diff src/landing/HeroDemo.tsx`: empty. `grep -rn dangerouslySetInnerHTML src/app src/components`: empty. No em/en dashes in the changed files.
- All acceptance greps for the 3 tasks match. `checkFile(` is on line 197 and `.text()` is on line 204. There are no `confirm(` or `importRequest` hits.
- Dev server on :5180 is owned by the orchestrator and was not restarted. `/app/notes/x` serves the root div, and the new modules return 200. No browser automation was available to this executor, so the visual check is still to be done.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Narrowing on `checkFile`/`prepareBody` results**
- **Found during:** Task 1
- **Issue:** `!check.ok` did not narrow the union under this tsconfig.
- **Fix:** Used `check.ok === false`.
- **Commit:** c715cfd

**2. [Rule 1 - Lint/correctness] set-state-in-effect in ReviewCard**
- **Found during:** Task 3
- **Fix:** "Typing" is derived from the batch during render. A tick state re-renders the card from the batch's `onItemDone` callback, or from a microtask if the item finished before the effect subscribed.
- **Commit:** 29e4e70

### Design adjustments

- **Mobile Add action:** the plan's `registerAdd` callback was not needed. On the Review tab with results, ReviewPanel's sticky footer (44px button, safe-area padding) is the mobile action bar, and NotesView hides its own bar there. This avoids pushing child state up through an effect.
- **Stale results after reload:** only the extraction summary is persisted, so if the note changed after extraction we can't show the earlier full results after a reload. The panel shows the idle state with `Note changed since extraction. Extract again to refresh.` In the same session, the in-memory cache shows the previous results as stale, as specified.
- **Helpers file:** `src/app/noteNav.ts` (not in the plan's file list) holds `sortNotes`/`noteHref`/`focusNoteItem`. This keeps the `.tsx` files component-only, so there are no new only-export-components warnings.

## Notes for the browser check

- On `/app/notes/:id`, Cmd/Ctrl+Enter in the editor or title extracts. Results type in once, and switching notes and coming back does not retype.
- Drag a .txt/.vtt onto the notes view to see the overlay. The new note opens and auto-extracts.
- On `/app/decisions`, click a row. It should open the note, select and flash the span, and focus the editor. The flash runs one frame after the shell's h1 focus.
- Below 1024px, the Note | Review switcher moves to Review after extraction. At 375px, `/app` shows the list full width, and a note shows the detail screen with back button and sticky bar.
- Record buttons call `openRecord()`. The dialog itself arrives in plan 08, so for now nothing visible happens.

## Known Stubs

None that block the goal. The Record meeting buttons depend on the plan 08 dialog, which is intended under the ui.ts bus contract.

## Self-Check: PASSED
