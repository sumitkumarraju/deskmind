---
phase: 01-extraction-engine
plan: 01
subsystem: engine
tags: [typescript, node-test, parsing, webvtt, srt, segmentation]
requires: []
provides:
  - "src/engine/types.ts: Turn, OffsetRun, TranscriptFormat, Sentence, Action, Decision, Question, MeetingResult, ExtractOptions, MAX_INPUT_CHARS"
  - "src/engine/lexicon.ts: ABBREVIATIONS, MODALS, COMMIT/REQUEST/DECISION/URGENCY cues, FILLERS, ACTION_VERBS (291), pronouns, WH_WORDS, SPEAKER_DENY"
  - "src/engine/ingest.ts: detectFormat, ingest, toRaw, parseTimestamp, isSpeakerLabel"
  - "src/engine/segment.ts: splitSentences, splitClauses, Span"
  - "npm scripts: test (quoted nested globs), test:tz, gen-data, train, eval, bench"
  - "tsconfig.scripts.json type-checks scripts/ and engine tests"
affects: [01-02, 01-03, 01-04, 01-05, 01-06]
tech-stack:
  added: []
  patterns:
    - "Node-native TS (type stripping): string unions, explicit ./x.ts imports, no enums"
    - "Piece/run offset mapping: every copied char of turn.text maps to its raw index; joiners and decoded entities have no run and clamp"
    - "Per-line, length-capped, anchored regexes; character scans instead of whole-document regex"
key-files:
  created:
    - tsconfig.scripts.json
    - src/engine/types.ts
    - src/engine/lexicon.ts
    - src/engine/lexicon.test.ts
    - src/engine/ingest.ts
    - src/engine/ingest.test.ts
    - src/engine/segment.ts
    - src/engine/segment.test.ts
  modified:
    - package.json
    - tsconfig.json
    - tsconfig.app.json
decisions:
  - "`[hh:mm:ss] Name: text` is zoom-live (wall clock) when the first stamp is 3-part and >= 1 hour, otherwise timestamp-name"
  - "`Name:` labels need a capitalised (or @) first char; `<v Name>` voice tags accept any case (ASR lowercase names)"
  - "Zoom numeric speaker prefix `1: ` is stripped from the text and the speaker is null"
  - "Decoded VTT entities get no offset run (toRaw clamps), so every run-covered char round-trips exactly"
  - "Clause split requires the left side to be a clause (modal or leading action verb) in both cases (a) and (b); this keeps 'Priya and Tomas will review' intact"
  - "`no.` is protected only when followed by a digit ('No. 5'), so 'I said no. Then' still splits"
metrics:
  duration: "~9 min"
  completed: 2026-12-18
  tasks: 3
  files: 11
---

# Phase 01 Plan 01: Engine foundation (tooling, types, ingest, segment) Summary

The parsing layer: Node-native TS test/type-check tooling, shared engine contracts, a 291-verb lexicon, a transcript ingester that turns 8 transcript formats into merged speaker turns with exact raw-offset runs, and a sentence/clause segmenter whose spans can be highlighted directly in the editor.

## What was built

- **Tooling (Task 1):** `npm test` now uses quoted globs `"src/**/*.test.ts" "scripts/**/*.test.ts"` so nested engine tests run (Pitfall 8). Added `test:tz`, `gen-data`, `train`, `eval`, `bench` scripts (plain `node`, no tsx). `tsconfig.scripts.json` (nodenext, erasableSyntaxOnly) is referenced from `tsconfig.json`, so `tsc -b` type-checks `scripts/**` and engine tests. `resolveJsonModule` was added to tsconfig.app.json.
- **Types and lexicon:** `src/engine/types.ts` exports every contract later plans consume (`MeetingResult`, `Turn`, `OffsetRun`, ...). `src/engine/lexicon.ts` holds the shared word lists; a test enforces lowercase, trimmed, de-duplicated entries and at least 200 action verbs.
- **Ingester (Task 2):** `detectFormat` follows the research detection order (WEBVTT, then SRT comma timing, then dot-timing vtt-like, then share-scoring of line shapes over the first 40 non-empty lines with a 30% floor, then plain). `ingest` handles a BOM, `WEBVTT - title` plus header metadata, NOTE/STYLE/REGION blocks, cue ids (numeric and Teams GUID/n-n), cue settings, hourless timings, inline tags (bounded 200-char scan), entities, CRLF/CR, `<v Name>` with or without `</v>`, `[Name]` and `- ` SRT cues, rolling-caption tail dedup, the Otter footer, Meet title/Attendees lines with bare timestamp markers, and zoom-live wall-clock seconds with midnight wrap. Consecutive same-speaker entries merge. The joiner is `\n` when fewer than 20% of entries end in terminal punctuation (ASR captions), otherwise a space. `toRaw` binary-searches runs and clamps to run ends.
- **Segmenter (Task 3):** `splitSentences` splits per line, strips bullet/number markers from the span, and scans characters. A boundary needs terminal punctuation, optional closers, then end of line or whitespace followed by an uppercase letter, digit or opener. Single dots after abbreviations, initials and dotted acronyms are protected. `splitClauses` splits on `, and (then|also)`, ` and (then|also)`, `, and`, `, then`, ` and`, `; `, ` then`, ` plus` only when the left side is a clause and the right side starts with an agent plus modal or an action verb (multiword verbs matched first). Candidate checks use bounded windows, so long sentences stay linear.

## Verification

- `node --test src/engine/lexicon.test.ts`: 5 pass
- `node --test src/engine/ingest.test.ts`: 26 pass (required >= 18); 200 KB adversarial ingest ~9 ms (< 500)
- `node --test src/engine/segment.test.ts`: 21 pass (required >= 17); 200 KB adversarial split ~30 ms (< 500)
- Together with `src/lib/extract.test.ts`: 57/57 pass
- `npx tsc -p tsconfig.app.json` and `npx tsc -p tsconfig.scripts.json` are clean for this plan's files. A full `npx tsc -b` run during execution showed only `src/engine/people.test.ts` (plan 01-02's RED test, module not written yet) failing.
- `npx vite build` succeeds
- No nested quantifiers in ingest.ts (acceptance grep returns nothing)
- Read-only sanity check against the eval transcripts plan 01-03 is writing: 01 vtt (Zoom), 02 vtt (Teams), 03 srt, 04 zoom-live, 05 name-timestamp, 06 meet, 07 timestamp-name (lowercase ASR speakers). All parse into the expected speakers.

## Commits

| Task | Commit | Message |
|------|--------|---------|
| 1 | d5db45f | chore(01-01): engine tooling, shared types and lexicon |
| 2 RED | 880187a | test(01-01): add failing ingester tests for all transcript shapes |
| 2 GREEN | 2566cf8 | feat(01-01): transcript ingester with format detection and raw offset runs |
| 3 RED | 42a2fe4 | test(01-01): add failing sentence and clause segmenter tests |
| 3 GREEN | bd70fa1 | feat(01-01): sentence and clause segmenter with exact spans |

## Deviations from Plan

Interpretation choices that stay within the plan's rules:

1. **Clause case (a) also requires the left side to be a clause.** Without this, 'Priya and Tomas will review the doc' would split at `and` because 'Tomas will' matches agent + modal. The behavior bullet requires it to stay one clause.
2. **The URL/email/decimal protections are structural.** Dots inside URLs, emails, decimals and times are always followed by a non-space character, so the boundary rule never fires on them. No separate token masking was needed. A URL's trailing sentence dot (`... https://x.com. Next`) therefore still ends the sentence.
3. **ACTION_VERBS has 291 entries.** The plan's own list repeated `draft`, and duplicates of `rewrite` and `compile` were removed after the uniqueness test caught them.

No bugs, blockers or architectural changes came up.

## Known Stubs

None. `MeetingResult`/`Action`/`Decision`/`Question` are type contracts filled by later plans (01-02 to 01-06), as the roadmap intends.

## Threat Flags

None. No network, storage or HTML output was added. Engine outputs are plain strings, and VTT tags are stripped as text (T-01-03).

## Self-Check: PASSED
