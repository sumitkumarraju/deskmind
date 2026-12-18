---
phase: 02-local-workspace
plan: 08
subsystem: recording
tags: [whisper, recording, state-machine, lazy-loading, bundle-budget, readme]
requires:
  - phase: 02-04
    provides: "src/speech/client.ts and audio.ts (recorder, worker client, silence checks)"
  - phase: 02-05
    provides: "Workspace shell, ui.ts bus (recordOpen, requestImport, requestAutoExtract)"
  - phase: 02-06
    provides: "NotesView auto-extract and import request handling"
provides:
  - "src/app/recordMachine.ts: pure record flow reducer, needsDiscardConfirm, stepsFor"
  - "src/app/RecordDialog.tsx: record UI (D-03) with level meter, StepList, every error state, discard confirm"
  - "src/app/Workspace.tsx: lazy RecordDialog mount on ui.recordOpen"
  - "src/app/lazy-boundary.test.ts: static lazy-boundary check"
  - "README.md: Workspace (local) and Speech-to-text sections"
affects: [03-landing-experience, 05-ship]
tech-stack:
  added: []
  patterns:
    - "Async UI flows modelled as a pure reducer (tested in node) plus a thin effectful component"
    - "Recording meter and timer written from one rAF loop into refs; a 1 s interval enforces the 30:00 cap even when rAF is paused"
    - "PCM kept in a ref only for retries; a copy is transferred to the worker each attempt"
key-files:
  created:
    - src/app/recordMachine.ts
    - src/app/recordMachine.test.ts
    - src/app/RecordDialog.tsx
    - src/app/lazy-boundary.test.ts
    - .planning/phases/02-local-workspace/deferred-items.md
  modified:
    - src/app/Workspace.tsx
    - README.md
key-decisions:
  - "Stop moves the dialog to the step list right away (duration from the recorder's elapsed time); decode and silence checks run behind it"
  - "Retry after a download or transcription error dispatches 'stop' from a retryable error (new reducer transition) and reuses the kept PCM"
  - "Try again / Record again for denied, no-mic and silent reset and immediately ask for the microphone again"
  - "Closing marks the dialog dead first, so late mic grants, decodes or transcripts cannot act on it; the recorder is discarded on unmount"
patterns-established:
  - "Lazy feature dialogs: default export, lazy() in Workspace, rendered only while their ui.ts flag is set, guarded by a static boundary test"
requirements-completed: [WS-09, UI-06]
duration: 45min
completed: 2026-12-18
---

# Phase 2 Plan 08: Record Meeting Flow Summary

You can now record a meeting in the browser. A pure state machine drives the RecordDialog: level meter, real model download and transcription steps, six designed error states and a discard confirm. Whisper tiny.en transcribes on the device, and the transcript becomes a new note that is extracted straight away. The dialog loads lazily, and the initial `/app` JS is 155.0 KB gzip.

## Performance

- **Duration:** about 45 min
- **Completed:** 2026-12-18
- **Tasks:** 3
- **Files:** 7, including deferred-items.md

## Accomplishments

- **`recordMachine.ts`** is pure: its only import is `formatDuration`, and it has 20 node tests.
  - Phases: ready, permission, recording, transcribing (download, model ready, windows, creating), error and done.
  - `stepsFor` builds `Speech model` (`{loaded} of {total} MB` or `Ready`), `Transcribing` (`mm:ss of mm:ss` audio time) and `Creating note`.
- **`RecordDialog.tsx`** follows the UI-SPEC Record section:
  - Ready, permission and recording states. Recording has the 24-bar meter, the glow, the mono timer, the 28:00 warning and an auto-stop at 30:00.
  - The model downloads in the background during recording. One status line shows it.
  - After recording come the step list and the Pitfall 4 owner hint.
  - Six error states.
  - `Discard this recording?` confirm (`Keep recording` / `Keep transcribing`).
  - Under reduced motion the meter is a single bar whose opacity follows the level.
  - Success creates `Recording {d MMM}, {HH:mm}`, runs `requestAutoExtract`, navigates to the note, drops the audio, shows the toast `Transcript ready. Audio was not saved.` and closes after 150 ms.
- **Workspace** mounts it with `lazy(() => import('./RecordDialog.tsx'))`, only while `ui.recordOpen` is set. `lazy-boundary.test.ts` checks that nothing else in app, components, lib or main references `speech/client` or imports RecordDialog statically.
- **README** has new sections `## Workspace (local)` and `### Speech-to-text`. They cover Whisper's limited role, the download from huggingface.co, why the Web Speech API is not used, and a link to the notices file.

## Task Commits

1. **Task 1: Record flow state machine (TDD)**
   - `19df0e8` test (RED)
   - `d1428de` feat (GREEN)
2. **Task 2: RecordDialog, lazy mount, lazy-boundary test**
   - `575ab9b` feat
   - `e23e1d4` fix: steps stay checked while the dialog closes, found in the smoke test
3. **Task 3: README and phase verification**
   - `3778d75` docs

## Verification

- `npm test`: 392/392 pass.
- `npx tsc -b`, `npx vite build` and `npm run lint` exit 0. Lint shows only the existing warnings in people.ts, TypeText and Dropzone.
- Bundle budget: **155.0 KB gzip across 3 files** (limit 250 KB). It contains no speech runtime. `dist/assets` has the separate chunks `RecordDialog-*.js` (10.2 KB gzip) and `whisper.worker-*.js`.
- Greps:
  - `dangerouslySetInnerHTML`: no hits.
  - Spacing: one hit, `src/components/Logo.tsx:3` `text-[15px]`. That file is landing code no Phase 2 plan changed.
  - `grep -rn "SpeechRecognition" src`: hits only `AutomaticSpeechRecognitionPipeline` (the transformers.js type in `whisper.worker.ts`, from plan 04) and the boundary test's deny list. No Web Speech API is used.
- Dev server: the orchestrator's server was already up, so it was not restarted. It is PID **64865** (`vite --port 5180 --strictPort`). `/app`, `/app/board`, `/app/decisions` and `/app/notes/missing` all return **200**.
- **Headless Chrome smoke test** (scratchpad script using raw CDP against :5180, fresh profile, `say` + `afconvert` 16 kHz WAV as the fake mic):
  - The full UI flow works: Record meeting → Start recording → 17 s recording with a live meter (bars scaled 0.4 to 1.0) → model download shown in real MB (`16 of 44 MB` up to `44 of 44 MB`) → Transcribing → the dialog closes.
  - The result is a note titled `Recording 18 Dec, 21:36` with the transcript "Ok team, quick sink, Priya will send the launch checklist to the design team by Friday. Marcus needs to fix the login but before the release. We decided to move the demo to next Tuesday. Sam, please book the meeting room for the retro..."
  - The toast `Transcript ready. Audio was not saved.` appeared, and auto-extract found **3 tasks and 1 decision**.
  - It took 26 to 32 s from the Record press, including the 17 s of recording and the first model download.
  - Hosts requested: only `127.0.0.1:5180`, `huggingface.co` and `us.aws.cdn.hf.co`. No jsdelivr and no other host.
  - The silent path was hit as well: with Chrome's out-of-process audio service, the fake mic delivers zeros, and the dialog showed `No speech detected` as designed. Smoke runs need `--disable-features=AudioServiceOutOfProcess,AudioServiceSandbox`.
- **Safari:** pending a manual check during the orchestrator's browser pass (RESEARCH Open Question 4).
- `data/eval/REPORT.md` is untouched and still shows only the user's existing change. `git remote -v` is empty. Nothing was pushed.

## Decisions Made

See `key-decisions` in the frontmatter.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] No retry transition in the reducer contract**
- **Found during:** Task 2.
- **Issue:** `Retry download` and `Try again` must go back to transcribing with the kept audio, but the contract had no path from error to transcribing.
- **Fix:** `stop` is now also accepted from an error with `canRetryTranscription`. Added a test.
- **Commit:** `575ab9b`.

**2. [Rule 1 - Bug] Empty step list during the close animation**
- **Found during:** the smoke test.
- **Issue:** For the 150 ms the dialog takes to close, it showed only the heading and hint, because `stepsFor` returned nothing in the done state.
- **Fix:** `stepsFor` now returns three done steps in the done state. Added a test.
- **Commit:** `e23e1d4`.

**3. [Rule 2 - Correctness] Late async results after close**
- **Issue:** A mic grant, decode or transcript could arrive during the 150 ms close and start a new worker job.
- **Fix:** `finish()` marks the dialog dead first. A late grant discards its recorder, and the other results are ignored.
- **Commit:** `575ab9b`.

**4. [Rule 2 - Correctness] 30:00 cap in background tabs**
- **Issue:** requestAnimationFrame pauses in background tabs, so the rAF loop alone could not enforce the cap.
- **Fix:** A 1 s interval also enforces it (T-02-37).
- **Commit:** `575ab9b`.

**5. README placement**
- The README was still the Vite template. The new sections sit under a `# Deskmind` intro, and the template text is kept below as "Development notes".

## Issues Encountered

- **Model URLs:** transformers.js also sends size and cache-probe requests under `resolve/main/...`. Hugging Face redirects these to the pinned commit, and the weights themselves load from the pinned `resolve/794207.../` path. This is logged in `deferred-items.md` for a follow-up on plan 04's revision pinning.
- **Model size:** the live download reports 44 MB in total across all files, while the copy says 41 MB (`MODEL_MB`). The steps show the real bytes, as planned.

## Known Stubs

None.

## Threat Flags

None. No new surface beyond the plan's threat model. Mitigations:
- T-02-33: the pcm ref is dropped on every exit path, and the recorder is discarded on unmount.
- T-02-34: no Web Speech API.
- T-02-35: `isSilent` runs before transcription and `suspiciousTranscript` after it.
- T-02-36: transcripts are stored with `createNote` as plain text.
- T-02-37: 30:00 cap via the interval, plus the client timeout.

## Self-Check: PASSED
