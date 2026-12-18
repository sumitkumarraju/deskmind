---
phase: 02-local-workspace
plan: 01
subsystem: ui
tags: [design-system, tailwind-v4, tokens, dialog, toast, motion, aceternity, a11y]
requires: []
provides:
  - "Design tokens: --accent-text, --line-strong, --danger, --danger-fill, --danger-soft, --scrim, --focus, --shadow-pop (theme: shadow-popover), --ease-drawer"
  - "src/components/ui/* primitive kit (17 components) used by every Wave 2 view"
  - "src/lib/cn.ts, platform.ts, toast.ts, typing.ts"
affects: [02-02, 02-03, 02-04, 02-05, 02-06, 02-07, 02-08]
tech-stack:
  added: []
  patterns:
    - "Overlays on native <dialog>.showModal() for focus trap; focus restored to the stored trigger on close"
    - "Exit animations via Element.animate(); closing state derived during render (no setState in effects)"
    - "Per-frame work (typing, sheet drag, spotlight) writes to DOM through refs inside rAF; no React state per frame"
    - "Pure stores (toast) consumed with useSyncExternalStore"
key-files:
  created:
    - src/lib/cn.ts
    - src/lib/platform.ts
    - src/lib/toast.ts
    - src/lib/toast.test.ts
    - src/lib/typing.ts
    - src/lib/typing.test.ts
    - src/components/ui/Button.tsx
    - src/components/ui/IconButton.tsx
    - src/components/ui/Kbd.tsx
    - src/components/ui/Checkbox.tsx
    - src/components/ui/Skeleton.tsx
    - src/components/ui/EmptyState.tsx
    - src/components/ui/ErrorState.tsx
    - src/components/ui/SaveIndicator.tsx
    - src/components/ui/Toast.tsx
    - src/components/ui/Dialog.tsx
    - src/components/ui/Drawer.tsx
    - src/components/ui/Combobox.tsx
    - src/components/ui/Segmented.tsx
    - src/components/ui/TypeText.tsx
    - src/components/ui/Spotlight.tsx
    - src/components/ui/Dropzone.tsx
    - src/components/ui/StepList.tsx
  modified:
    - src/index.css
key-decisions:
  - "Pop shadow mapped in @theme as --shadow-popover (utility shadow-popover) to avoid colliding with the raw --shadow-pop variable"
  - "pulse-bar keyframes kept: still used by src/landing/Landing.tsx"
  - "Dialog/Drawer always finish close via an Animation onfinish (duration 0 under reduced motion) so state updates happen in callbacks; reopening mid-exit cancels the exit"
  - "Drawer sheet drag starts from any element with data-sheet-handle (built-in handle included) so later plans can make headers draggable"
  - "ErrorState icon prop is optional (defaults to WarningCircle); otherwise same props as EmptyState"
  - "Combobox reuses Avatar from src/components/TaskCard.tsx so there is one avatar implementation"
metrics:
  duration: "~30 min"
  completed: "2026-12-18"
  tasks: 3
  files: 24
---

# Phase 2 Plan 01: Design System and UI Primitive Kit Summary

New oklch tokens in both themes (accent-text, line-strong, danger, scrim, focus, pop shadow, drawer ease) and 17 hand-built primitives in `src/components/ui/`. The overlays use native `<dialog>` with focus restore. A pausable toast store and the D-15 rAF typing reveal (pure schedule, node-tested) are included. Aceternity Tabs, Animated Modal, Card Spotlight, File Upload, Multi Step Loader and Typewriter patterns were re-authored with source citations.

## What was built

- **Task 1** (`aa034c3`): tokens + `@theme inline` mappings, `:focus-visible` uses `--focus`, `.spotlight`, `.skeleton`, `.hide-coarse`, reduced-motion CSS. Also `cn`, `platform` (Node-safe), Button (6 variants, 3 sizes, `kbd`), IconButton (CSS tooltip after 500 ms, no `title`), Kbd (`mod` maps to ⌘/Ctrl, `enter` to ↵), Checkbox, Skeleton, EmptyState, ErrorState (`role="alert"`) and SaveIndicator (600 ms hold, announces only "Not saved").
- **Task 2** (`a57e0c1` RED, `5bb0a35` GREEN): `toast.ts` store (max 3, newest first, 4 s/6 s, stable array identity). Also included:
  - `Toaster`: timers pause on hover and while the tab is hidden.
  - `Dialog`: sm/md/palette, bottom sheet under 768 px, scale/opacity enter, Esc and scrim close.
  - `Drawer`: 440 px right drawer or bottom sheet. Swipe-down dismiss when the drag passes 120 px or 0.11 px/ms.
  - `Combobox`: ARIA 1.2 combobox with roster, `Use “text”` and Unassigned options. Names over 40 characters show an error.
  - `Segmented`: radiogroup with a `layoutId` pill that snaps on keyboard input.
- **Task 3** (`ee7caa1` RED, `ace8c3a` GREEN):
  - `typing.ts`: `schedule`, `charsAt` and the revealed set.
  - `TypeText` + `useTypeBatch`: one rAF loop per batch that writes `textContent` through refs. A caret shows while the item types and hides 120 ms after it finishes. Items 13 and later fade in. Includes `finishAll` and `onItemDone`.
  - `Spotlight`: rAF-throttled `--x/--y`, fine pointers only.
  - `Dropzone` + `useFileDrop`: depth counter, only for `Files` drags.
  - `StepList`: progress bar only as wide as the label, 150 ms cross-fade.

## Verification

- `npm test`: 255/255 pass (toast 8 tests, typing 9 tests, plus the existing suite)
- `npx tsc -b`: exit 0
- `npx vite build`: success
- `npm run lint`: 0 errors. 2 new `only-export-components` warnings because `TypeText.tsx` and `Dropzone.tsx` export the hooks the interface contract puts in those files (`useTypeBatch`, `useFileDrop`). The 6 existing `people.ts` warnings are out of scope.
- Registry safety grep (`fetch(`, `XMLHttpRequest`, `sendBeacon`, `process.env`, `eval(`, `new Function`, remote `import(`) over `src/components/ui/`: no matches. `grep -rn dangerouslySetInnerHTML src`: no matches.
- Banned spacing/sizes/weights grep over `src/components/ui/`: no matches. No em/en dashes and no `title=` attributes.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Reopen during exit animation left the dialog closed**
- **Found during:** Task 2
- **Issue:** If `open` went true while the close animation was still running, `el.open` was still true, so `showModal` was skipped and `onfinish` then closed the dialog.
- **Fix:** The running exit animation is kept in a ref and cancelled on reopen (Dialog and Drawer).
- **Commit:** 5bb0a35

**2. [Rule 1 - Lint/correctness] setState inside effects and ref writes during render**
- **Found during:** Tasks 2 and 3
- **Issue:** oxlint flagged `set-state-in-effect` (Dialog/Drawer closing flag) and `refs` (Dropzone latest-callback ref).
- **Fix:** `closing` is now derived during render from the previous `open`, and the close always finishes in an Animation callback. The latest callback ref is updated in `useLayoutEffect`.
- **Commits:** 5bb0a35, ace8c3a

**3. [Rule 3 - Blocking] Spotlight comment matched the "canvas" acceptance grep**
- Reworded the comment. No code change. Commit ace8c3a.

## Known Stubs

None. The primitives are not mounted yet. Wave 2 plans wire them into the views, so the browser check on :5180 belongs to those plans.

## Threat Flags

None. No new network, storage or auth surface. User text goes through React text nodes or `textContent` only (T-02-01). The registry gate is clean (T-02-02). There is one rAF loop per batch and it stops when all items finish or on `finishAll` (T-02-03).

## Self-Check: PASSED
