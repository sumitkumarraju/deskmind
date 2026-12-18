# Phase 1: Extraction Engine - Context

**Gathered:** 2026-12-18
**Status:** Ready for planning
**Source:** Orchestrator, from user decisions in conversation (YOLO mode)

<domain>
## Phase Boundary

Deliver the core algorithm: a TypeScript engine, written and trained by us with no ML or NLP libraries, that turns any meeting transcript into speaker turns, classified sentences (action, decision, question, info), and tasks with owner, due date, priority and confidence. Includes the dataset, training command, evaluation command and a Web Worker wrapper. UI changes in this phase are limited to wiring the existing NotesView/HeroDemo to the new engine API so nothing breaks; the redesign is Phase 2 and 3.

</domain>

<decisions>
## Implementation Decisions

### Ownership (locked)
- D-01: No ML/NLP dependencies (no TensorFlow, ONNX, compromise, chrono, natural, wink, transformers). Everything in `src/engine/` is our own TypeScript. Dev tooling (node:test) is fine.
- D-02: Training and evaluation run with `node` using native TypeScript type stripping (Node 26), as `npm run train` and `npm run eval`. Deterministic with a fixed seed.

### Pipeline (locked shape, internals at Claude's discretion)
- D-03 `src/engine/ingest.ts`: detect and parse WebVTT (incl. `<v Name>` voice tags), SRT, Zoom/Teams/Meet plain exports (`[00:01:02] Name: text`, `Name  00:01:02` header line followed by text, `Name: text`), and unlabelled plain text. Output `Turn[] { speaker: string | null, text, startSec: number | null, offset }` where `offset` maps back to the original input for highlighting. Merge consecutive cues by the same speaker.
- D-04 `src/engine/segment.ts`: sentence splitter that handles abbreviations (Mr., Dr., e.g., i.e., etc., vs.), decimals, times (3.30, 10:30), URLs, emails, ellipses, bullets and numbered lists. Clause splitter that splits one sentence into multiple action candidates on coordination when each side has its own agent or verb ("Priya will send the deck and Tomas will fix the crash"; "I'll draft it and also book the room").
- D-05 `src/engine/dates.ts`: own date parser, relative to `meetingDate`. Must handle: today, tonight, EOD, tomorrow, day after tomorrow, weekday names with this/next, next week, end of week, end of month, end of quarter, "in N days/weeks", "within N days", "by the 5th", "Jan 5", "5 Jan", "January 5th", "1/5" and "5/1" (locale option, default en-US month/day), ISO dates, "Q1". Returns `{ iso, phraseStart, phraseEnd, confidence }`.
- D-06 `src/engine/people.ts`: roster matching with normalization (case, possessive 's, @mentions, diacritics), Jaro-Winkler or Damerau-Levenshtein similarity with a threshold, first-name and nickname handling. Pronoun resolution: I/I'll/I'm/me/let me/my → current speaker; "you"/"can you" → person addressed by name in the same sentence, else the speaker of the previous turn if two-party, else null; "we"/"let's" → null owner (team).
- D-07 `src/engine/features.ts` + `src/engine/model.ts`: sentence classifier = multinomial logistic regression (softmax) over hashed sparse features (feature hashing, 2^18 buckets or smaller), trained with our own SGD/AdaGrad + L2 in `scripts/train.ts`. Features: lowercased unigrams and bigrams, first-token identity, modal/commitment cues, first-person, imperative-at-start, question mark, wh-word start, contains-roster-name, contains-date, decision cue lexicon, sentence length bucket, speaker-present flag. Weights saved to `src/engine/weights/classifier.v1.json` (target under 1 MB; quantize to int8 or round to 4 decimals if needed). Inference returns per-class probabilities; confidence = max prob.
- D-08 `src/engine/extract.ts`: orchestration `extractMeeting(input, { meetingDate, roster, locale }) => MeetingResult` with `turns`, `sentences[] { text, kind, confidence, turnIndex, start, end }`, `actions[] { title, owner, ownerSource ('explicit'|'pronoun'|'mention'|null), due, duePhrase, priority, confidence, start, end, turnIndex }`, `decisions[]`, `questions[]`, `stats { ms, words }`. Title generation: strip owner prefix, modal, filler ("I think", "maybe", "so", "okay"), date phrase, trailing punctuation; capitalize; keep imperative verb first where possible.
- D-09 Dedupe: merge actions within one meeting whose normalized token sets have Jaccard >= 0.6 and same or null owner; keep earliest, union owner/due.
- D-10 Priority: high on urgency cues (urgent, asap, blocker, blocking, critical, top priority, today, EOD) or due within 1 day; medium when a due date exists; else low.
- D-11 `src/engine/worker.ts` + `src/engine/client.ts`: Web Worker running `extractMeeting`; client exposes `extract(input, opts): Promise<MeetingResult>` with request ids; weights imported statically so Vite bundles them into the worker chunk. Keep a synchronous path for tests.
- D-12 Replace `src/lib/extract.ts` usage in `src/app/NotesView.tsx` and `src/landing/HeroDemo.tsx` with the new client API; delete `src/lib/extract.ts` and its test once replaced. Existing UI must still build and work.

### Data (locked)
- D-13 `data/train.jsonl` and `data/dev.jsonl`: `{ "text", "label": "action|decision|question|info", "speaker"?, "owner"?, "due"?, "source" }`. At least 2,000 labelled sentences total, written by us or from permissive sources with license recorded in `data/LICENSE.md` and per-row `source`.
- D-14 Generator `scripts/gen-data.ts` may produce part of the training set from templates (varied names, verbs, objects, date phrases, hedges, disfluencies, speaker styles), but at least 600 sentences must be hand-written realistic meeting language, not template output.
- D-15 `data/eval/` holds at least 8 realistic full transcripts in mixed formats (vtt, srt, Zoom plain, Teams plain, unlabelled notes) with gold annotations in `data/eval/*.gold.json` (actions with owner and due, decisions, questions). These are NEVER used for training. `npm run eval` reports per-class precision/recall/F1 on dev sentences and end-to-end action precision/recall/F1 plus owner accuracy and due-date accuracy on the eval transcripts.
- D-16 Target: sentence-level action F1 >= 0.85 on dev, end-to-end action F1 >= 0.80 on eval transcripts, owner accuracy >= 0.85, due accuracy >= 0.85. Print these numbers; write them to `data/eval/REPORT.md`.

### Performance and privacy (locked)
- D-17 2,000-word transcript extracts in under 200 ms in Node and in the worker (add a benchmark test with a generated 2,000-word transcript asserting < 200 ms).
- D-18 Engine makes zero network requests; weights are bundled.

### Resolved after research (locked)
- D-19: Mixed sentences like "We agreed Priya will send the deck" get ONE label; action wins over decision. Write all tie-break rules in `data/LABELING.md` before creating any data.
- D-20: `startSec` for wall-clock timestamp formats (Zoom live captions) is measured from the first timestamp in the file.
- D-21: At least 2 of the 8 eval transcripts are unpunctuated or all lowercase, to mimic speech-to-text output.
- D-22: Split train/dev by whole template (no template appears in both); dev is mostly hand-written; a test asserts no sentence text appears in more than one of train, dev, eval.
- D-23: All date math uses UTC year/month/day integers, never `new Date('YYYY-MM-DD')` in local time. Tests run under `TZ=America/Los_Angeles` and `TZ=Asia/Kolkata`.
- D-24: Quote the test glob in package.json (`node --test "src/**/*.test.ts" "scripts/**/*.test.ts"`) and add a tsconfig that type-checks `scripts/`.
- D-25: Report metrics only from the saved, reloaded weights file. `data/eval/REPORT.md` states honestly that published meeting action-item F1 on real corpora is about 0.3 to 0.45 and our numbers are on our own labelling scheme, leading with end-to-end eval transcript results.
- D-26: Split actions must have non-overlapping highlight spans (HighlightEditor drops overlaps).

### Claude's Discretion
- Exact feature set tuning, learning rate, epochs, hashing size.
- Internal module boundaries beyond the files named above.
- Whether owner/due spans use rules only or a second small tagger, as long as accuracy targets are met.

</decisions>

<canonical_refs>
## Canonical References

- `.planning/PROJECT.md` — core value, constraints (privacy, performance, no ML libs)
- `.planning/REQUIREMENTS.md` — ENG-01..ENG-10
- `src/lib/extract.ts` and `src/lib/extract.test.ts` — current rule-based extractor; reuse its due-phrase and owner ideas, then remove
- `src/app/NotesView.tsx`, `src/landing/HeroDemo.tsx`, `src/components/HighlightEditor.tsx` — current consumers of the extraction API
- `src/lib/store.ts` — `Task` shape (title, assignee, due, priority, sourceNoteId) that actions must map onto
- `package.json` — scripts; `npm test` runs `node --test src/**/*.test.ts`

</canonical_refs>

<specifics>
## Specific Ideas

- The user wants a from-scratch core comparable to their earlier ClipperCreek tool. The README later will showcase: pipeline diagram, dataset size, training curve or final loss, and the eval table.
- Confidence must be visible in UI (later phases), so it must be calibrated enough to be meaningful (softmax probabilities, not raw scores).

</specifics>

<deferred>
## Deferred Ideas

- Local LLM summaries and Ask (v2)
- Speech-to-text (Phase 2, WS-09)
- Landing typing demo redesign (Phase 3)

</deferred>

---

*Phase: 01-extraction-engine*
*Context gathered: 2026-12-18 via orchestrator in YOLO mode*
