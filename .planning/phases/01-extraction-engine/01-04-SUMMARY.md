---
phase: 01-extraction-engine
plan: 04
subsystem: data
tags: [dataset, labelling, template-generator, train-dev-split, leakage, license]
requires: [data/LABELING.md (Plan 03)]
provides:
  - data/train.jsonl (1,991 rows) and data/dev.jsonl (540 rows, 348 hand-written)
  - data/hand/*.jsonl (697 hand-written rows, 8 genres, 61 scenario groups)
  - scripts/gen-data.ts (exports normalize, evalSentenceKeys, readHand, serialize, build, mulberry32, shuffle, Row, LABELS, NAMES, DUES)
  - data/LICENSE.md (MIT, Deskmind authors)
affects: [scripts/train.ts (Plan 05), scripts/eval.ts (Plan 05/06)]
tech-stack:
  added: []
  patterns: [mulberry32 seeded PRNG + Fisher-Yates, whole-group split, normalized-text leakage key, import.meta.main guard]
key-files:
  created:
    - data/LICENSE.md
    - data/hand/standups.jsonl
    - data/hand/planning.jsonl
    - data/hand/reviews.jsonl
    - data/hand/sales-support.jsonl
    - data/hand/incidents-ops.jsonl
    - data/hand/people-hiring.jsonl
    - data/hand/notes-asr.jsonl
    - data/hand/hard-negatives.jsonl
    - scripts/gen-data.ts
    - scripts/data.test.ts
    - data/train.jsonl
    - data/dev.jsonl
  modified: []
decisions:
  - "gen-data drops any train/dev row whose normalized text equals a sentence in data/eval/ transcripts (eval wins). It currently drops 2 bare hand acknowledgements ('Sure.', 'Sounds good.')"
  - "Held-out dev templates chosen by seeded shuffle with one per label first (t05, t15, t18, t34, t45, t53), each capped so hand rows stay >= 60% of dev; surplus rows from held-out templates are discarded, never put in train"
  - "Normalization key: names from the generator list -> <NAME>, diacritics stripped, lowercase, digits -> 0, punctuation (incl. apostrophes) removed"
  - "Hedged team suggestions with a concrete task ('We should probably autoscale the workers') are action (owner null); 'could maybe' / 'might ... if' stay info (LABELING rule 7)"
metrics:
  duration: ~45min
  completed: 2026-12-18
  tasks: 3
  files: 13
---

# Phase 1 Plan 04: Labelled Sentence Dataset Summary

2,531 labelled sentences (697 hand-written across 8 meeting genres, plus 52 seeded templates) with an MIT license. A deterministic whole-group train/dev split keeps dev 64% hand-written, with zero group, normalized-text or eval-sentence overlap.

## What was built

- **data/LICENSE.md**: every sentence was written by the Deskmind authors. Released under MIT with "Copyright (c) 2026 Deskmind authors". Explains the `hand:` and `gen:` source prefixes and notes that AMI (CC BY 4.0) was considered but not used.
- **data/hand/** (697 rows, 61 scenarios of 8 to 15 rows, 44 distinct speakers):
  - Batch A, 334 rows: standups 87, planning 85, reviews 81, sales-support 81.
  - Batch B, 363 rows: incidents-ops 92, people-hiring 87, notes-asr 97 (65 rows all lowercase with no `.?!`), hard-negatives 87.
  - Labels: action 192, decision 52, question 105, info 348. The set includes 74 rows with um/uh/yeah, 25+ `prev` acceptances, the full due-phrase set, @mentions, `Action:`/`TODO:`/`AI:` notes, Will/May/Mark/Grace name-vs-modal pairs, and diacritics (José, Chloé, Zoë, Lucía).
  - Every rule from data/LABELING.md is followed, which Plan 03 had already committed before labelling.
- **scripts/gen-data.ts** (464 lines):
  - mulberry32 with SEED 42 and Fisher-Yates shuffle.
  - Slot lists: 74 names, 90+ objects, 65 verb pairs (base and past), 30 due phrases covered by LABELING.md, plus fillers, urgency words, teams, customers, options and features.
  - 52 templates: 23 action, 8 decision, 8 question, 13 info hard-negative.
  - Style transforms: filler prefix 20%, ASR lowercase without punctuation 15% (plus 4 ASR-only templates), tag question on 6% of actions.
  - Split: hand scenario groups go to dev until they reach max(300, half of hand rows). Then 6 whole templates covering all 4 labels are held out and capped.
  - Dedupe: rows are deduped on normalized text with hand rows winning, and eval transcript sentences are excluded.
- **Output**:
  - train: 1,991 rows (hand 347).
  - dev: 540 rows (hand 348, 64.4%).
  - Overall shares: action 35.3%, info 34.4%, question 15.3%, decision 15.0%.
- **scripts/data.test.ts** (11 tests, all passing, type-clean under tsconfig.scripts.json):
  - sha256 determinism across two runs
  - size, hand count, dev hand share
  - row well-formedness (due appears in text; owner only on actions)
  - group disjointness, normalized overlap and in-file duplicates
  - eval-sentence overlap
  - normalize unit cases
  - label balance, at least 40 templates, and held-out label coverage

## Verification

- `node scripts/gen-data.ts && node --test scripts/data.test.ts`: 11 out of 11 pass.
- Running the generator twice produces identical sha256 hashes for both files.
- `npx tsc -b` exits 0.
- Acceptance greps:
  - 2,531 total rows, 695 hand, 348 hand in dev
  - 52 distinct `gen:t*` groups
  - LICENSE contains MIT, "Deskmind authors" and `hand:`

## Deviations from Plan

1. **[Rule 2 - Correctness] Eval-overlap guard added to the generator** (Task 3, commit c5a6040). D-22 requires that no sentence appear in more than one of train, dev and eval. Plan 03's eval transcripts landed during execution, and two bare acknowledgements ("Sure.", "Sounds good.") matched eval sentences. `build()` now seeds its dedupe set with normalized eval sentences, which drops those 2 hand rows from the output (they stay in data/hand). A test covers this.
2. **TDD order**: the generator was written before the test file in the same task rather than as a separate RED commit. The plan's file list puts both in one task, so they were committed together. One test expectation was wrong ("1/12" normalizes to "000", not "00") and was fixed before the commit.
3. **Hand-row authoring**: rows were authored in a compact `label | text | s= | o= | d= | p=` format in a session scratch file and converted to compact JSON with fixed key order. The converter is not part of the repo; the committed .jsonl files are the source of truth. It checked that every action has an owner, every due phrase appears in its text, and every scenario has 8 to 15 rows.

package.json already had `"gen-data": "node scripts/gen-data.ts"` (from Plan 01), so nothing was needed there.

## Known Stubs

None.

## Self-Check: PASSED

- All 13 key files exist.
- Commits e5eab41, 8b93252 and c5a6040 are present in git log.
