---
phase: 02-local-workspace
plan: 03
subsystem: workspace-logic
tags: [normalize, review, dedupe, import, board, keyboard-dnd, decisions, search, bm25]
requires: []
provides:
  - "src/engine/normalize.ts: TITLE_STOP, foldChar, fold, stem, words (zero imports, shared by engine and app)"
  - "src/lib/review.ts: normalizeTitle, taskKey, buildReviewItems, selectedForAdd, toExtraction, bodyHash, LOW_CONFIDENCE"
  - "src/lib/format.ts: wordCount, plural, resultsHeader, formatListDate, formatDue, isOverdue, formatDuration"
  - "src/lib/importFile.ts: checkFile, prepareBody, titleFromFile, importMessage, formatBytes, limits"
  - "src/lib/decisions.ts: groupDecisions, resolveSpan, countDecisions"
  - "src/lib/board.ts: toColumns, locate, moveTo, keyMove, keyFocus, dropIndex, filterTasks, announce"
  - "src/lib/search/tokenize.ts + index.ts: offset-preserving tokenizer, incremental BM25 index, highlight, snippet"
affects: [02-04, 02-05, 02-06, 02-07, 02-08]
tech-stack:
  added: []
  patterns:
    - "Pure, node-tested logic modules; .tsx views stay thin"
    - "Main-thread modules import only engine/normalize, hash and types (never extract/classifier/model/features)"
    - "Per-character folding so search offsets always index the original string"
    - "Board reducers return the same object on a no-op so React can skip renders"
key-files:
  created:
    - src/engine/normalize.ts
    - src/engine/normalize.test.ts
    - src/lib/review.ts
    - src/lib/review.test.ts
    - src/lib/format.ts
    - src/lib/format.test.ts
    - src/lib/importFile.ts
    - src/lib/importFile.test.ts
    - src/lib/decisions.ts
    - src/lib/decisions.test.ts
    - src/lib/board.ts
    - src/lib/board.test.ts
    - src/lib/search/tokenize.ts
    - src/lib/search/tokenize.test.ts
    - src/lib/search/index.ts
    - src/lib/search/index.test.ts
  modified:
    - src/engine/extract.ts
key-decisions:
  - "A fully typed last query token also matches its stemmed form at weight 1.0 (typing 'pricing' finds the indexed stem 'pric'); other vocabulary terms that start with the prefix get 0.7"
  - "Combining marks in decomposed input continue the current token, so 'Cafe' + U+0301 maps to one token with the original span"
  - "keyFocus Up/Down clamp at the column edges (focus stays); Left/Right at the outer columns return the same Loc; null only when the target column is empty"
  - "resolveSpan also falls back to text search when saved offsets are out of range, even if the hashes match"
metrics:
  duration: "~15 min"
  completed: "2026-12-18"
  tasks: 3
  files: 17
---

# Phase 2 Plan 03: Pure Workspace Logic Summary

All the logic the Wave 2 views need, as pure modules with node tests:
- shared title normalization taken out of the engine
- review dedupe with a low-confidence flag below 0.6
- import validation using the exact UI-SPEC copy
- decisions grouping and span resolution
- a keyboard and pointer board model with live-region strings
- our own incremental BM25 search with prefix matching and offset-correct highlights

## What was built

- **Task 1** (`7ef4ab2` RED, `4dcfcb6` GREEN normalize, `9917d31` RED, `47ee91c` GREEN):
  - `normalize.ts` has zero imports. `extract.ts` now imports `stem` and `TITLE_STOP` from it, with no other changes. Engine tests are unchanged (223 pass).
  - Eval output is identical to the pre-change run, apart from timing: e2e action F1 0.8916, dev 0.9209.
  - `review.ts` (6 tests) and `format.ts` (8 tests) added.
- **Task 2** (`de205ae` RED, `67bc77b` GREEN):
  - `importFile.ts` (9 tests), `decisions.ts` (5 tests) and `board.ts` (13 tests).
  - The board tests freeze their inputs to prove the functions never mutate them.
- **Task 3** (`b177e95` RED, `ad66505` GREEN):
  - `tokenize.ts` (4 tests) and `index.ts` (10 tests).
  - Perf: 2,000 docs of 300 words build in about 360 ms; a query takes about 0.5 ms.

## Verification

- `npm test`: 349/349 pass. `npm run test:tz`: 0 failures in both time zones.
- `npx tsc -b`: exit 0.
- `npx vite build`: success.
- `npm run lint`: exit 0. There are no warnings in `src/lib`.
- `npm run eval`: identical apart from timing (e2e action F1 0.8916). `data/eval/REPORT.md` was restored byte for byte to the user's uncommitted version afterwards.
- Acceptance greps:
  - `normalize.ts` has 0 imports.
  - `DEDUPE_STOP` and the private `stem` are gone from extract.ts.
  - Nothing in `src/lib/` imports extract, classifier, model or features.
  - No `document.` or `window.` in board, importFile or decisions.
  - No whole-string NFKD in tokenize.ts.
  - `package.json` is unchanged.

## Deviations from Plan

### Notes

**1. Eval baseline differs from the plan text.** The plan quotes e2e action F1 0.9068. The run before this plan's changes reported 0.8916 (dev 0.9209), and after the refactor it is identical. The acceptance intent, unchanged numbers, is met. The 0.9068 figure is probably from an earlier dataset or report.

### Auto-fixed Issues

**1. [Rule 1 - Test bug] Perf test vocabulary**
- **Found during:** Task 3 GREEN
- **Issue:** The first perf test used a vocabulary of `term0..termN`, so the prefix `ter` matched every posting in the index. That query took 56 ms, which is not realistic.
- **Fix:** The test now uses random-letter words, so prefixes spread like real text. The query takes about 0.5 ms. The worst case remains: a 2-letter prefix shared by every word would scan every posting. This is acceptable at localStorage scale.
- **Commit:** ad66505

**2. [Rule 1 - Test bug] Review test titles**
- **Issue:** My draft relied on `bugs` stemming to `bug`. The engine stem leaves words of 4 characters or fewer alone.
- **Fix:** Switched the test to `designs`/`design`. Behaviour follows the shared engine stem.
- **Commit:** 47ee91c

## Known Stubs

None.

## Threat Flags

None. T-02-10 to T-02-13 are mitigated as planned:
- The size and extension checks are pure and run before any read.
- highlight and snippet return plain data.
- The tokenizer is linear and builds no RegExp from user input.
- The engine refactor is guarded by the unchanged tests and eval.

## Self-Check: PASSED
