---
phase: 02-local-workspace
plan: 02
subsystem: data
tags: [persistence, localStorage, migration, autosave, undo, routing, history-api, ui-bus]
requires: []
provides:
  - "src/lib/persist.ts: schema v2 (deskmind:v, deskmind:meta, deskmind:note:<id>), migrateV1, sanitizeState, quota-safe writes"
  - "src/lib/autosave.ts: createDebouncer (per-key, flush, cancel)"
  - "src/lib/store.ts: v2-backed facade with useSaveStatus, getState, saveExtraction, reorderColumn, restoreDeleted, flushSaves, dismissStorageIssue"
  - "src/lib/routes.ts + router.ts: typed /app routes, navigate, useRoute, useLocationKey, lastNavigationWasPop"
  - "src/lib/ui.ts: palette/record flags, consume-once import and auto-extract requests"
affects: [02-03, 02-04, 02-05, 02-06, 02-07, 02-08]
tech-stack:
  added: []
  patterns:
    - "Storage injected as KV so persistence is node-tested with a Map-backed fake"
    - "Untrusted JSON rebuilt field by field via an own-property getter that refuses __proto__/constructor/prototype"
    - "Version marker written last so a partial write never looks like a complete v2 store"
    - "Separate useSyncExternalStore stores for workspace state and save status (stable snapshots)"
key-files:
  created:
    - tsconfig.tests.json
    - src/lib/persist.ts
    - src/lib/persist.test.ts
    - src/lib/__fixtures__/workspace-v1.json
    - src/lib/autosave.ts
    - src/lib/autosave.test.ts
    - src/lib/routes.ts
    - src/lib/routes.test.ts
    - src/lib/router.ts
    - src/lib/ui.ts
    - src/lib/ui.test.ts
  modified:
    - tsconfig.json
    - src/lib/store.ts
key-decisions:
  - "After a failed migration the store runs memory-only (no writes at all) so the v1 blob is never overwritten; Reset sample workspace is the explicit way out and clears every deskmind: key"
  - "An unknown deskmind:v value (future schema) or corrupt v2 meta is reported as migration-failed rather than overwritten"
  - "One debouncer handles both note keys ('note:<id>') and 'meta'; structural changes write meta immediately and cancel a pending meta write"
  - "ui.ts imports react directly; node can import react's named exports, so no react-free split module was needed"
  - "ui.ts also exports getUi/subscribeUi (non-hook access for tests and event handlers)"
metrics:
  duration: "~25 min"
  completed: "2026-12-18"
  tasks: 3
  files: 13
---

# Phase 2 Plan 02: Local Data Layer Summary

Schema v2 localStorage persistence with per-note keys, a tested v1 migration, field-by-field validation and quota-safe writes. A 400 ms per-note autosave flushes on pagehide and tab hide. Deletes can be undone for 6 s. Also included: a dependency-free History API router with typed routes, and a small UI command bus for Wave 2.

## What was built

- **Task 1** (`e2c97a8` RED, `3a84732` GREEN): `persist.ts` and 17 tests.
  - Every value is validated and length-capped (ids 100, titles 200, bodies 1,000,000, members 50 x 40, decisions 500 x 2000).
  - Records are rebuilt as fresh objects.
  - `writeAll` writes the notes, then meta, then `deskmind:v` last.
  - `loadState` removes v1 only after `writeAll` returns `ok`. A corrupt v1 returns `migration-failed` and v1 is kept.
  - `isQuotaError` covers QuotaExceededError, NS_ERROR_DOM_QUOTA_REACHED and codes 22 and 1014.
  - Also added `tsconfig.tests.json`, which brings lib tests into `tsc -b`, and the v1 fixture.
- **Task 2** (`93e761f` RED, `4589473` GREEN): `autosave.ts` (5 tests) and the rewritten `store.ts`.
  - Same export names as before. `addTasks` accepts `NewTask` with optional `notes` and returns the created tasks. `deleteNote` and `deleteTask` return the removed record.
  - The save-status store reports `saving`/`saved`/`error` and `quota`/`blocked`/`migration-failed`.
  - A `storage` event from another tab reloads state unless local saves are pending.
  - A note's key is deleted only when its undo window ends or a newer delete replaces it.
  - The prototype views compile with no changes (`git diff src/app/` is empty).
- **Task 3** (`42fe59c` RED, `9fd755e` GREEN): `routes.ts` (9 tests), `router.ts` and `ui.ts` (3 tests).
  - `d` must be a non-negative integer.
  - Ids are decoded, at most 100 characters and contain no `/`. Malformed percent-encoding goes to not-found.
  - `q` is capped at 200 characters.

## Verification

- `npm test`: 289/289 pass
- `npx tsc -b`: exit 0 (now includes tsconfig.tests.json)
- `npx vite build`: success
- `npm run lint`: exit 0. No new warnings in the new files.
- Smoke run of `store.ts` under node with fake `window`/`localStorage`, script in the scratchpad and not committed:
  - v1 migrated and the v1 key removed.
  - The body was not written before flush and was written after `pagehide`.
  - Delete kept the note key; undo restored the note and a second undo returned false.
  - `reorderColumn` set status and position 1.
  - A quota throw did not crash.
- Dev server on :5180 serves the new modules (HTTP 200 for store/persist/router/ui). No UI change in this plan, so no visual check.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Test expectation for the position fallback**
- **Found during:** Task 1 GREEN
- **Issue:** My test expected position 2 for a task at raw index 2. The spec says index+1, which is 3.
- **Fix:** Corrected the test assertion. The implementation follows the spec.
- **Commit:** 3a84732

**2. [Rule 2 - Correctness] Additional safety beyond the plan**
- Tasks and notes with duplicate ids are dropped.
- Record arrays are capped at 10,000 entries.
- Task notes are capped at 20,000 characters.
- Decision confidence is clamped to 0..1.
- A `deskmind:note:<id>` value whose `id` does not match is ignored.
- `updateNote` does nothing when there is no change, so the indicator does not flicker.
- Commits: 3a84732, 4589473

**3. [Rule 2 - Data safety] Memory-only mode after migration failure**
- **Issue:** The plan only said "do not write" at init. Later edits would still have written v2 note keys while v1 stayed in place, and those edits would have been lost silently on the next load.
- **Fix:** All writes are disabled while the issue is `migration-failed`, and the indicator shows `error`. `resetWorkspace()` turns writes back on after clearing all deskmind: keys.
- **Commit:** 4589473

## Known Stubs

None.

## Threat Flags

None. T-02-05 to T-02-08 are mitigated as planned, with tests for prototype keys, length caps, the quota result and keeping v1 on a failed write or corrupt data. There are no new network endpoints.

## Self-Check: PASSED
