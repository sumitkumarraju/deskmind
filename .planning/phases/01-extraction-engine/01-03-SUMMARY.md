---
phase: 01-extraction-engine
plan: 03
subsystem: engine-data
tags: [labelling, eval, gold, transcripts, dates]
requires: []
provides:
  - data/LABELING.md (labels, D-19 tie-breaks, owner rules, date table, clause/dedupe conventions, schemas, eval matching rule, integrity)
  - scripts/gold.test.ts (gold schema + span validator, corpus coverage)
  - data/eval/ (8 held-out transcripts + 8 gold files)
affects: [01-04 data rows, 01-02 dates/people conventions, 01-07 eval harness]
tech-stack:
  added: []
  patterns: [gold spans as exact unique substrings, alsoAt for restated actions]
key-files:
  created:
    - data/LABELING.md
    - scripts/gold.test.ts
    - data/eval/01-zoom-standup.transcript.vtt
    - data/eval/01-zoom-standup.gold.json
    - data/eval/02-teams-planning.vtt
    - data/eval/02-teams-planning.gold.json
    - data/eval/03-design-review.srt
    - data/eval/03-design-review.gold.json
    - data/eval/04-zoom-live-captions.txt
    - data/eval/04-zoom-live-captions.gold.json
    - data/eval/05-teams-docx.txt
    - data/eval/05-teams-docx.gold.json
    - data/eval/06-meet-export.txt
    - data/eval/06-meet-export.gold.json
    - data/eval/07-asr-lowercase.txt
    - data/eval/07-asr-lowercase.gold.json
    - data/eval/08-notes-unlabelled.txt
    - data/eval/08-notes-unlabelled.gold.json
  modified: []
decisions:
  - "Repeated actions: gold duePhrase must appear in the first-occurrence text; eval transcripts say the date at the first mention"
  - "Gold file id must equal the gold file name stem (validator enforces)"
  - "Same-line action pairs are counted by raw transcript line (each cue body is a single line)"
metrics:
  duration: ~35 min
  completed: 2026-12-18
---

# Phase 1 Plan 03: Labelling Guide and Gold Eval Transcripts Summary

Wrote the labelling guide (`data/LABELING.md`), a gold validator (`scripts/gold.test.ts`), and 8 held-out meeting transcripts in 7 formats with gold annotations. All gold due dates come from the guide's date table. Totals: 77 actions, 23 decisions, 34 questions, 11 repeated actions with `alsoAt`, 2 ASR-style lowercase transcripts.

## Tasks

| Task | Name | Commit | Files |
|------|------|--------|-------|
| 1 | LABELING.md and gold validator | f31237b | data/LABELING.md, scripts/gold.test.ts |
| 2 | Eval transcripts 01-04 with gold | a972782 | data/eval/01..04 (+ .gold.json) |
| 3 | Eval transcripts 05-08 with gold | 5c8d42a | data/eval/05..08 (+ .gold.json) |

## Corpus

| File | Format | ASR | Meeting date | Actions | Decisions | Questions |
|------|--------|-----|--------------|---------|-----------|-----------|
| 01-zoom-standup.transcript.vtt | vtt (Zoom) | no | 2026-12-16 Wed | 9 | 3 | 4 |
| 02-teams-planning.vtt | vtt (Teams `<v>`, GUID ids, 3 missing `</v>`, NOTE) | no | 2027-01-04 Mon | 11 | 4 | 5 |
| 03-design-review.srt | srt (`Name:`, `[Name]`, `- `) | no | 2026-12-18 Fri | 8 | 3 | 4 |
| 04-zoom-live-captions.txt | zoom-live | yes | 2026-12-31 Thu | 8 | 2 | 4 |
| 05-teams-docx.txt | name-timestamp (Otter footer) | no | 2027-01-12 Tue | 9 | 3 | 4 |
| 06-meet-export.txt | meet | no | 2027-01-29 Fri | 10 | 3 | 4 |
| 07-asr-lowercase.txt | timestamp-name, two speakers | yes | 2027-02-24 Wed | 9 | 2 | 5 |
| 08-notes-unlabelled.txt | plain notes | no | 2026-11-30 Mon | 13 | 3 | 4 |

Each transcript has between 481 and 696 words. Every phenomenon the plan requires is present: the "Will will" name/modal collision and a "Will you" question, nickname "Alex", misspelled "Lenna" and "eric", accented "Chloé", "@grace", "@isabel" and "@marco" mentions, the lowercase verb "jack up", a Zoom unknown speaker line `1: `, generic "you", past-tense and hypothetical negatives, the unsupported "end of the sprint" (due null), first-person lines in unlabelled notes (owner null), and all the required date phrases.

## Verification

- `node --test scripts/gold.test.ts`: 2/2 pass (`gold files are valid`, `corpus coverage`)
- `tsc -p tsconfig.scripts.json`: no errors in scripts/gold.test.ts
- Every grep in the acceptance criteria was checked: header and cue counts, no `[.?!]` in 04, no `[A-Z.?!]` in 07, Otter footer, `Attendees:` line, `Action:`/`TODO:`/`@marco`, and the key gold dates (2027-01-15, 2026-12-25, 2027-01-04, 2027-02-02, 2027-03-06, 2026-12-04)

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] 08-notes-unlabelled.txt was under the 450-word minimum**
- **Found during:** Task 3
- **Fix:** Added a "Customer support" section, mostly info lines plus one more action ("Marco to add the invoice layout change to the help centre FAQ"). The file is now 481 words with 13 actions.
- **Commit:** 5c8d42a

**2. [Clarification] Dedupe convention wording**
- LABELING.md section 6 now says the gold `duePhrase` must appear in the first-occurrence `text`. This matches the validator rule that `duePhrase` must be in `text`. Transcripts were written so that dates are said at the first mention.

Beyond the plan's checks, the validator also requires that the gold `id` matches the file name and that a present `alsoAt` is not empty.

Total deviations: 2 (1 blocking fix, 1 clarification). Impact: none on the schema or on downstream plans.

## Known Stubs

None.

## Self-Check: PASSED
- All 18 created files exist; commits f31237b, a972782, 5c8d42a are present in git log.
