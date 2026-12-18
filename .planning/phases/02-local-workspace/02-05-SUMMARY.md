---
phase: 02-local-workspace
plan: 05
subsystem: ui-shell
tags: [routing, command-palette, bm25, decisions, responsive, keyboard, lazy-loading]
requires: ["02-01", "02-02", "02-03", "02-04"]
provides:
  - "src/lib/search/live.ts: useSearch, ensureIndex, searchIndex, parseDecisionDocId (lazy index, incremental sync by object identity)"
  - "src/app/CommandPalette.tsx: Cmd/Ctrl+K palette hosted by Workspace"
  - "src/app/DecisionsView.tsx: decisions across notes with backlog extraction"
  - "src/app/Workspace.tsx: routed responsive shell, global keys, banners, reset confirm"
  - "src/app/WorkspaceSkeleton.tsx: route-aware Suspense fallback"
affects: [02-06, 02-07, 02-08]
tech-stack:
  added: []
  patterns:
    - "Search index synced lazily at query time: a no-op unless getState() identity changed; per-record upsert only when the source object identity changed"
    - "Backlog loops re-read the store each step so saving a result does not restart the effect"
    - "Palette body mounts only while open, so query/active state resets on every open"
key-files:
  created:
    - src/lib/search/live.ts
    - src/lib/search/live.test.ts
    - src/app/CommandPalette.tsx
    - src/app/DecisionsView.tsx
    - src/app/WorkspaceSkeleton.tsx
  modified:
    - src/app/Workspace.tsx
    - src/main.tsx
    - src/components/ui/Dialog.tsx
key-decisions:
  - "Decision search docs keyed decision:<noteId>:<start>; a note's decisions are re-indexed only when its extraction object changes"
  - "Palette decision rows show a 60-char highlighted snippet of the decision as the title and the note title as meta (no second line)"
  - "nav-pill layoutId is used only in the desktop sidebar; the tablet rail and mobile tabs use static active styles so two mounted pills never share a layoutId"
  - "Route-change focus is skipped for the /app -> most-recent-note redirect on tablet/desktop"
metrics:
  duration: "~35 min"
  completed: "2026-12-18"
  tasks: 3
  files: 8
---

# Phase 2 Plan 05: Shell, Command Palette and Decisions View Summary

A routed, responsive workspace shell (sidebar, icon rail, mobile top and tab bars) with global shortcuts, toasts, storage banners and a reset confirm dialog. Cmd/Ctrl+K opens a palette that searches our own incremental BM25 index. A Decisions view lists decisions from every note and jumps to the span.

## What was built

- **Task 1** (`c6f1ec4`): `live.ts` builds the index on first `ensure()` inside `setTimeout(0)` and measures build time. After that it applies incremental upsert/remove whenever a note, task or extraction object changes. A test covers lazy build, edits, decisions and deletes.
  - `CommandPalette` shows Recent and Actions when the query is empty. With a query it shows Notes, Tasks and Decisions (max 5 each). Hits are `<mark>` nodes.
  - Keyboard: arrows wrap, Home/End, Tab and Shift+Tab move between groups, Enter opens, Cmd/Ctrl+Enter on a task opens its source note, and Esc clears the query first, then closes.
  - The rotating placeholder pauses when the input has text or loses focus, and is static under reduced motion. A slow first build shows 3 skeleton rows.
- **Task 2** (`f374b49`): `DecisionsView` extracts notes that have no current extraction, one at a time. It cancels on unmount and saves results with `saveExtraction(toExtraction(...))`.
  - A skeleton appears after 150 ms and stays at least 300 ms. If the engine fails, ErrorState offers `Restart engine`.
  - Groups are sticky and newest first. Search highlights matches. Rows are `<a href>` links to `/app/notes/<id>?d=<start>` with the `Jump to note` caption. Empty and no-match states are included.
- **Task 3** (`b16c47f`):
  - `main.tsx` lazy-loads Landing and Workspace. `WorkspaceSkeleton` matches the route: board, decisions or notes.
  - `Workspace` handles routing. `/app` goes to the most recent note when the screen is at least 768 px wide, and unknown paths go back to `/app`. A route change sets the React 19 `<title>`, focuses the view's `h1[tabindex=-1]` and resets scroll except on back/forward.
  - The view fades in over 150 ms with opacity only.
  - Global keys: mod+K, `/`, mod+Z (only while an Undo toast shows) and Alt+N.
  - Storage banner covers quota, blocked and migration-failed. The reset Dialog's initial focus is on `Keep my workspace`. `window.confirm` is gone.

## Verification

- `npm test`: 368/368 pass, including the 2 new live-index tests.
- `npx tsc -b`: exit 0.
- `npx vite build`: success. Workspace is now its own chunk (26.4 KB gzip) and Landing is another (13.5 KB gzip).
- `node --test scripts/bundle-budget.test.ts`: 135.8 KB gzip across 3 files, against a 250 KB limit, with no speech runtime.
- `npm run lint`: exit 0. There are no warnings in the new or changed files. The 6 existing `people.ts` warnings and the 2 TypeText/Dropzone warnings were already there.
- All acceptance greps pass: `createIndex(`/`upsert`/`remove(`, `aria-activedescendant`, `role="listbox"`, placeholder copy, Aceternity URL, `No results for “`, `groupDecisions(`, `saveExtraction(`, `toExtraction(`, `?d=`, `lazy(` x2, `MotionConfig reducedMotion="user"`, `layoutId="nav-pill"`, `safe-area-inset-bottom`, banner and reset copy.
- Not found, as required: `confirm(` in Workspace.tsx and `dangerouslySetInnerHTML` in src/app.
- Dev server on :5180 is owned by the orchestrator and was not restarted. `/app`, `/app/board` and `/app/decisions` return 200, and the new modules are served with 200.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Palette full-screen sheet under 768 px needed a Dialog change**
- **Found during:** Task 1
- **Issue:** `Dialog` has no className prop, and its `palette` size was always a centred 640 px panel.
- **Fix:** Added `max-md:` classes to the palette size (no margin, 100dvh, full width, no radius). The other sizes are unchanged.
- **Files modified:** src/components/ui/Dialog.tsx
- **Commit:** c6f1ec4

**2. [Rule 2 - Correctness] Backlog loop guard**
- DecisionsView remembers each `noteId:bodyHash` it tried. If a result cannot be saved (for example, the note was deleted or edited during extraction), the loop moves on instead of spinning.
- **Commit:** f374b49

**3. [Rule 2 - Test] Added `src/lib/search/live.test.ts`**
- The plan only named the existing search tests. The new test covers lazy build and incremental updates through the real store.
- The file takes about 6 s because the undo timer from `deleteNote` keeps node alive. Files run in parallel, so the suite stays quick.

**4. [Lint] main.tsx entry warnings**
- `only-export-components` fired on the local `lazy()` constants in the entry file. Silenced with two `oxlint-disable-next-line` comments that explain why.

## Notes for later plans / browser check

- NotesView and BoardView are still the prototypes. They do not read `useRoute()` yet and have no `h1[tabindex=-1]`, so route-change focus does nothing on those views until plans 06 and 07 land.
  - Today NotesView still opens `notes[0]`, not the note in the URL.
  - Import and Record palette actions set `ui.ts` flags that plans 06 and 08 consume.
- Closing the palette by picking a result sends focus back to whatever had it before the palette opened, usually the sidebar Search button. This comes from Dialog's focus restore after the 0 ms close animation, and it runs after the route-change h1 focus.

## Known Stubs

None in this plan's files. The palette's Import file and Record meeting actions depend on consumers in plans 06 and 08. This is intended and covered by the ui.ts bus contract.

## Threat Flags

None. T-02-21: highlights are React `<mark>` nodes and there is no `dangerouslySetInnerHTML`. T-02-22: routes go through `parseRoute`/`formatRoute`, and unknown paths redirect to /app. T-02-23: extraction runs one note at a time with a cancel flag, and the engine client's 15 s timeout still applies. T-02-24: the index lives in memory only.

## Self-Check: PASSED
