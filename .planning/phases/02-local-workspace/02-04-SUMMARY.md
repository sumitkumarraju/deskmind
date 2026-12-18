---
phase: 02-local-workspace
plan: 04
subsystem: speech
tags: [whisper, transformers.js, onnxruntime-web, web-worker, recording, bundle-budget]
requires: []
provides:
  - "src/speech/whisper.worker.ts: the only importer of @huggingface/transformers; whisper-tiny.en q8 WASM at pinned revision, self-hosted ORT wasm"
  - "src/speech/client.ts: recordingSupported, startRecording, preloadModel, transcribe, cancelTranscription, isModelCached, RecordError"
  - "src/speech/audio.ts: rms, windowCount, isSilent, suspiciousTranscript, smoothLevel, recordingNoteTitle, limits"
  - "src/speech/protocol.ts: ToWorker/FromWorker, isToWorker, MAX_SAMPLES"
  - "scripts/bundle-budget.test.ts: D-19 check against dist/.vite/manifest.json"
affects: [02-05, 02-08]
tech-stack:
  added: ["@huggingface/transformers 4.3.2 (exact pin; onnxruntime-web transitive)"]
  patterns:
    - "Speech runtime isolated in a lazily created module worker; boundary enforced by a static test"
    - "ORT wasm/mjs imported via ?url and assigned to env.backends.onnx.wasm.wasmPaths (no CDN request)"
    - "Memoized pipeline promise resets to null on rejection so retry re-downloads"
key-files:
  created:
    - src/speech/boundary.test.ts
    - src/speech/audio.ts
    - src/speech/audio.test.ts
    - src/speech/protocol.ts
    - src/speech/whisper.worker.ts
    - src/speech/client.ts
    - scripts/bundle-budget.test.ts
    - THIRD_PARTY_NOTICES.md
  modified:
    - src/engine/no-network.test.ts
    - package.json
    - package-lock.json
    - vite.config.ts
key-decisions:
  - "The worker posts 'loaded' whenever a load completes, including one triggered by a transcribe request, so transcribe callers get onLoaded too"
  - "Transcription load failures reject with 'download: ...', other failures with 'transcribe: ...'; cancel rejects with 'cancelled', hang with 'timeout'"
  - "peakRms is sampled on every 1 s MediaRecorder chunk as well as in level(), so silence detection works even if the UI never reads the meter"
  - "Resampling renders at most MAX_RECORD_SEC of audio, so the PCM sent to the worker always passes isToWorker"
metrics:
  duration: "~20 min"
  completed: "2026-12-18"
  tasks: 3
  files: 12
---

# Phase 2 Plan 04: On-device Speech-to-Text Module Summary

On-device Whisper tiny.en (q8, WASM, pinned revision) is isolated in its own worker. A main-thread recorder resamples to 16 kHz in memory and transfers the audio to it. One exact-pinned dependency was added behind a narrowed no-ML test, a static speech boundary test and a D-19 bundle-budget test.

## What was built

- **Task 1** (`4a9a9f6`):
  - `no-network.test.ts` now allowlists `@huggingface/transformers`, pinned to exactly `4.3.2`. A comment points to the worker. `onnxruntime` is still forbidden as a direct dependency.
  - New `boundary.test.ts` checks:
    - only `src/speech` may mention the ML runtime, and only the worker may import it
    - no Web Speech API anywhere in `src`
    - no fetch, XHR, sendBeacon, WebSocket, localStorage or indexedDB in `src/speech`
    - the worker keeps its pinned revision, `return_timestamps` and `wasmPaths`
    - the engine never imports speech code
  - Installed `@huggingface/transformers@4.3.2` and added `THIRD_PARTY_NOTICES.md`.
- **Task 2** (`32a9a45` RED, `7444021` GREEN):
  - Pure `audio.ts` and `protocol.ts`, covered by 10 tests.
  - `whisper.worker.ts` with the exact settings from the plan.
  - `vite.config.ts` gains `build.manifest` and `worker.format: 'es'`.
- **Task 3** (`f9626a0`):
  - `client.ts` provides the recorder, the resampler and the lazy worker client. The pcm buffer is transferred, not copied. Only one transcription can run at a time, and the timeout is `max(120 s, 4 x duration)`.
  - `scripts/bundle-budget.test.ts` added.

## Verification

- `npm test`: 366/366 pass.
- `npx tsc -b`, `npx vite build` and `npm run lint` all exit 0. Lint shows no new warnings.
- Bundle budget: **130.2 KB gzip** across 1 entry file (limit 250 KB). It contains no onnxruntime, transformers or whisper code. With the manifest absent, the test reports as skipped, not failed.
- I also built the worker standalone into the scratchpad. `onnxruntime-web/ort-wasm-simd-threaded.asyncify.{wasm,mjs}?url` resolves through the package exports map, so the documented `dist/` path fallback was not needed. The build emitted the 26.9 MB wasm, the mjs loader and a 551 KB worker chunk. The worker chunk still contains the library's default jsdelivr URL as a string, but it is overridden at runtime by `wasmPaths`.
- Acceptance greps all match: pin, no direct onnxruntime, allowlist comment, `webkitSpeechRecognition` in the boundary test, the revision in NOTICES, the worker settings, `asr = null`, `manifest: true`, and the client's `new URL`, `OfflineAudioContext`, `getTracks` and `[pcm.buffer]`. client.ts contains no transformers import.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] WhisperTextStreamer tokenizer type**
- **Found during:** Task 2.
- **Issue:** The ASR pipeline's `tokenizer` is typed as `PreTrainedTokenizer`, but the streamer expects `WhisperTokenizer`. That type is not exported from the package root, so `tsc` failed.
- **Fix:** Added a local alias, `ConstructorParameters<typeof WhisperTextStreamer>[0]`, and cast to it.
- **Commit:** `7444021`.

**2. [Rule 2 - Correctness] onLoaded for transcribe callers**
- **Issue:** As specified, the worker only posted `loaded` for explicit `load` requests. A transcription that triggered the model load could never fire `onLoaded`.
- **Fix:** The worker now also posts `loaded` after loading inside `transcribe`. The client forwards it to the current job.
- **Commit:** `f9626a0`.

## Known Stubs

None. The whisper worker is not reachable from the app entry until plan 08 imports `src/speech/client.ts`. That is expected and is the reason it does not appear in `dist` yet.

## Threat Flags

None beyond the plan's threat model. T-02-14 to T-02-20 are mitigated as specified. The boundary and dependency tests enforce T-02-14, T-02-15, T-02-16 and T-02-17. `isToWorker` covers T-02-18. `MAX_RECORD_SEC`, the resample cap and the worker timeout cover T-02-19. `isSilent` and `suspiciousTranscript` cover T-02-20.

## Self-Check: PASSED
