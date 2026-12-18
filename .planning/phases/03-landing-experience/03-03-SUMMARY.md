---
phase: 03-landing-experience
plan: 03
subsystem: app, speech
tags: [live-capture, commitment-memory, record-dialog, board, decisions]
requires: [src/engine/incremental.ts, src/lib/commitments.ts, src/speech/client.ts]
provides: [src/app/LiveCapture.tsx, src/app/CommitmentsPanel.tsx, Recorder.snapshot]
affects: [record dialog, review step, board cards, decisions view]
tech-stack:
  added: []
  patterns: [single-flight live loop guarded by a busy ref, hold back the open sentence before merging]
key-files:
  created: [src/app/LiveCapture.tsx, src/app/CommitmentsPanel.tsx]
  modified: [src/speech/client.ts, src/app/RecordDialog.tsx, src/components/TaskCard.tsx, src/app/ReviewPanel.tsx, src/app/ReviewCard.tsx, src/app/BoardColumn.tsx, src/app/DecisionsView.tsx, src/lib/format.ts]
decisions:
  - "Live merge holds back items from the window's final sentence; they land on the next slice (about 8 s later) so cut-off fragments never become cards"
  - "historyLabel and TaskHistory live in lib/format.ts so TaskCard (also used on the landing) does not pull commitments/review code into the landing chunk"
  - "Calendar days (YYYY-MM-DD) use the new formatDay; formatListDate parses as UTC and shows a time for today"
metrics:
  duration: ~40min
  completed: 2026-12-19
  tasks: 3
  files: 10
---

# Phase 3 Plan 03: Live Capture and Commitment Memory UI Summary

Tasks and decisions now type into the record dialog while people are still talking, using the on-device Whisper worker every 8 s. Repeated and slipped promises show up in review, on board cards and in a new Commitments panel on the decisions view.

## What was built

- **Recorder.snapshot(fromSample)** in `src/speech/client.ts` decodes a copy of the chunks recorded so far to 16 kHz and returns only the new samples. It keeps audio in memory only.
- **Live loop in RecordDialog:** an 8 s interval runs snapshot, then transcribe (skipped under 3 s of new audio), then appendSlice, then `extract(window)` in the engine worker, then mergeLive. A busy ref allows one job at a time, and errors are swallowed. `stop()` waits for the in-flight live job before the final transcription, so it never hits `busy`. The interval is cleared on stop, discard and unmount.
- **LiveCapture.tsx:** a pure view with no speech imports. It has an `aria-live` "Live tasks" list where actions render as TaskCard and decisions as a Scales row. Each item types in once and is keyed by its stable id. The list has a max height, scrolls internally and auto-scrolls to the newest item. The empty state has a pulse dot that stays still under reduced motion.
- **Review chip:** "Mentioned before · {day}", "Slipped once" or "Slipped {n} times" (accent tone), from `priorMentions`. The full sentence goes in `title` and in the card's aria-describedby.
- **Board indicator:** a TaskCard `history` prop shows a ClockCounterClockwise icon with "x{mentions}", in accent tone when slipped, with an aria-label. The same sentence is appended to the draggable card's aria-label. BoardColumn builds threads once with useMemo.
- **CommitmentsPanel:** person chips (Avatar, open count, slipped count) and up to 5 threads, open and most-slipped first. Each thread row opens the latest mention's source note. It has an empty state and renders above the decision groups, also when there are no decisions.

## Verification

- `npm test` 412/412 pass. `npx tsc -b`, `npm run lint` (no new warnings) and `npx vite build` pass. The bundle budget test passes: index 70.5 KB gzip, Workspace 53.7 KB gzip.
- No Web Speech API usage. The lazy-boundary and speech boundary tests pass.
- Headless Chrome with a WAV fake mic and a cached model, against the dev server on 5180, over a 40 s recording. The first live card (Priya, Fri 25 Dec) appeared at about 10 s. Marcus, Sam and the decision followed before Stop. Stop produced the full transcript note with the normal review (4 tasks, 4 decisions). With a fresh profile the model was not ready within 40 s. The list then shows "Live tasks start once the speech model is ready." and the final pass still works.

## Commits

- f362b5f feat(03-03): live capture of tasks and decisions while recording
- b322e58 feat(03-03): commitment chips in review and history indicator on board cards
- bfacf89 feat(03-03): Commitments panel on the decisions view
- 4a67ff0 fix(03-03): hold back the open sentence in live capture

## Deviations from Plan

1. **[Rule 1 - Bug] Live fragments from cut audio (4a67ff0).** The smoke test showed a bare "Fix" card, because the slice was cut mid-sentence and mergeLive never removes items. Fix: merge only items that end before the window's final sentence, strip Whisper's cut-point ellipses, and join a lowercase continuation by dropping the previous slice's trailing terminator. That terminator is always uncommitted, so this is safe. The cost is that the first item can arrive one tick later.
2. **[Rule 1 - Bug] Day formatting.** `formatListDate("YYYY-MM-DD")` parses as UTC, so it shows a clock time for today and can be off by one day. Added `formatDay` in lib/format.ts and used it for the chip and the panel instead of formatListDate.
3. **[Rule 3] TaskCard `titleNode` prop.** It lets live cards type their title (added in Task 1, although TaskCard was listed under Task 2).
4. **[Rule 3] historyLabel/TaskHistory in lib/format.ts, not commitments.ts.** This keeps the landing chunk free of the commitments and review code.

## Known limitations

- Each live snapshot re-decodes the whole recording so far. This is bounded by the 30 min cap and the busy guard, but on very long recordings ticks become less frequent.
- Live cards are best-effort. A sentence Whisper splits with a capitalized continuation can still read oddly, for example "Fix The login...". The Stop pass is authoritative.

## Self-Check: PASSED
