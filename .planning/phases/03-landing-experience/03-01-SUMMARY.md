---
phase: 03-landing-experience
plan: 01
subsystem: engine, lib
tags: [live-capture, commitment-memory, tdd, pure-functions]
requires: [src/engine/normalize.ts, src/engine/hash.ts, src/lib/review.ts, src/lib/persist.ts]
provides: [src/engine/incremental.ts, src/lib/commitments.ts]
affects: [03-03 live capture UI, 03-04 commitment memory UI]
tech-stack:
  added: []
  patterns: [pure state reducers, greedy grouping, sentence-boundary commit window]
key-files:
  created: [src/engine/incremental.ts, src/engine/incremental.test.ts, src/lib/commitments.ts, src/lib/commitments.test.ts]
  modified: []
decisions:
  - "finalizeLive outputs items in full-pass order (actions then decisions), keeping live ids and seq for matched keys"
  - "priorMentions takes an optional 4th arg `today` (used only when the note is not found) to stay deterministic in tests"
  - "openPromisesByPerson displays the latest-created spelling of each assignee"
metrics:
  duration: ~20min
  completed: 2026-12-19
  tasks: 2
  files: 4
---

# Phase 3 Plan 01: Live Capture Engine and Commitment Memory Summary

Two pure, node-tested algorithms with no new dependencies. The incremental live extraction state re-extracts only the uncommitted transcript tail, keeps ids stable, and caps the tail at 1,500 chars. Commitment memory threads link the same owner's similar tasks across meetings and flag them as repeated, slipped or done.

## What was built

- `src/engine/incremental.ts`: `createLive`, `liveKey`, `appendSlice`, `mergeLive`, `finalizeLive`. `committed` advances to the last sentence boundary before the final sentence, so a sentence split across Whisper slices is re-segmented whole. Items are never removed during live merges. Each new item gets a monotonic `seq` so the UI can animate only new cards. Imports only normalize/hash/types, so the main thread can load it without the classifier.
- `src/lib/commitments.ts`: `similarTitles` (Jaccard >= 0.5 or 80% containment), `buildThreads`, `threadForTask`, `priorMentions`, `openPromisesByPerson`. Thread ids are deterministic (`'c' + hash32(owner|firstTaskId)`).

## Tests

- incremental: 11 tests. They cover the split-sentence case and full equivalence: the real `extractMeeting` runs over 3 slices cut mid-sentence, and after finalize the titles equal those of one full extraction, with no duplicate keys.
- commitments: 9 tests. They cover repeated, slipped twice, done, unowned tasks never threading, same-note tasks never threading, null-note tasks threading only across days, deterministic ids, `priorMentions` returning null for a first mention, and sorting.
- Full suite: 412/412 pass. `tsc -b`, `vite build` and `lint` (no new warnings) pass.

## Commits

- 43bed74 test(03-01): add failing tests for incremental live extraction
- 488d309 feat(03-01): implement incremental live extraction state
- fcd0a8f test(03-01): add failing tests for commitment memory threads
- 79b2c69 feat(03-01): implement commitment memory threads

## Deviations from Plan

The plan was followed as written, with two small API additions, both recorded under decisions: the optional `today` argument on `priorMentions` and the full-pass ordering in `finalizeLive`.

## Self-Check: PASSED
