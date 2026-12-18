---
phase: 01-extraction-engine
plan: 05
subsystem: engine
tags: [classifier, feature-hashing, adagrad, softmax, calibration, quantization, evaluation]
requires:
  - "01-01: types.ts (SENTENCE_KINDS, Locale), lexicon.ts"
  - "01-02: people.ts findNames, dates.ts findAllDues"
  - "01-04: data/train.jsonl, data/dev.jsonl, scripts/gen-data.ts Row type"
provides:
  - "src/engine/features.ts: FEATURE_VERSION, FeatureContext, FeatureInput, prepareInput, featureStrings, featurize"
  - "src/engine/model.ts: WeightsFile, Prediction, Classifier, createClassifier, softmaxInPlace, undelta"
  - "src/engine/classifier.ts: getClassifier() over the statically imported bundled weights"
  - "src/engine/hash.ts hash32, rng.ts mulberry32/shuffleInPlace, b64.ts encode/decode Int8/Uint32"
  - "src/engine/weights/classifier.v1.json (67 KB, 6,216 sparse int8 rows)"
  - "scripts/lib/rows.ts: readJsonl, buildRoster, rowInput, TRAIN_MEETING_DATE"
  - "scripts/lib/metrics.ts: confusion, prf, macroF1, accuracy, ece, STOPWORDS, tokenize, tokenF1, formatTable"
  - "scripts/train.ts (npm run train), scripts/eval.ts (npm run eval; exports devSection, DevResult, parseArgs, loadClassifier, printDev, printTargets, Target)"
affects: [01-06 extract.ts, 01-07 eval transcripts section]
tech-stack:
  added: []
  patterns:
    - "Signed feature hashing (FNV-1a + fmix32) into 2^18 buckets, values scaled by 1/sqrt(n)"
    - "Name and date spans masked to <name>/<date> before n-grams"
    - "AdaGrad + lazy L2 on touched rows, inverse-frequency class weights, early stop on dev macro-F1"
    - "Per-class int8 quantization, delta-encoded sparse rows, base64 strings in JSON"
    - "All reported metrics and the temperature come from the weights file reloaded from disk"
key-files:
  created:
    - src/engine/hash.ts
    - src/engine/rng.ts
    - src/engine/b64.ts
    - src/engine/features.ts
    - src/engine/features.test.ts
    - src/engine/model.ts
    - src/engine/model.test.ts
    - src/engine/classifier.ts
    - src/engine/weights/classifier.v1.json
    - scripts/lib/rows.ts
    - scripts/lib/metrics.ts
    - scripts/metrics.test.ts
    - scripts/train.ts
    - scripts/train.test.ts
    - scripts/eval.ts
  modified:
    - src/engine/lexicon.ts
decisions:
  - "Hyperparameters lr 1.0, L2 1e-4 (plan start point lr 0.2, L2 1e-5). lr 0.2 pinned the fitted temperature at the 0.5 grid floor (under-confident model); lr 1.0 gives T = 0.75 inside the grid and best epoch 2. All 8 lr/L2 combos tried gave dev action F1 0.937 to 0.956, so the choice is about calibration, not the target"
  - "Temperature is fitted from log-probabilities of the reloaded quantized model at T = 1 (softmax(log p / T) equals softmax(z / T)), so it reflects the shipped int8 weights"
  - "c:imper skips a leading vocative <name> and 'please' before checking the action-verb lexicon ('Priya, send ...')"
  - "c:urgent and c:past read the unmasked tokens, since date masking would hide 'today'/'yesterday'"
  - "Ambiguous present/past forms (read, set, put, shut) were left out of IRREGULAR_PAST because they are also imperatives; the -ed rule after a pronoun/name covers regular verbs"
  - "--limit N trims both train and dev to the first N rows (keeps the determinism test fast)"
metrics:
  duration: "~25 min"
  completed: 2026-12-18
  tasks: 3
  files: 16
---

# Phase 1 Plan 05: Own Sentence Classifier Summary

A hashed-feature softmax logistic regression trained with our own AdaGrad + lazy L2 loop. `npm run train` writes a deterministic 67 KB int8 weights file with a calibrated temperature. `npm run eval` reloads that file and reports dev action F1 0.9425, against a 0.85 target.

## What was built

- **Utilities (Task 1):**
  - `hash32` uses FNV-1a with an fmix32 avalanche.
  - `mulberry32` and `shuffleInPlace` provide seeded randomness.
  - The base64 Int8/Uint32 codecs build the binary string in 8 KB chunks and write Uint32 values little-endian through DataView.
- **Featurizer (Task 1):**
  - `prepareInput` runs `findNames` and `findAllDues`.
  - `featureStrings` masks name and date spans, then tokenizes and maps ASR forms (`ill` becomes `i'll`, and so on).
  - It emits, in a fixed order:
    - bias, unigrams, bigrams with `<s>`/`</s>`, and `f:first=` (leading fillers skipped)
    - 17 cue flags: modal, commit, request, i, we, lets, you, imper, qmark, wh, decide, urgent, past, roster, date, spk, noterm
    - a length bucket
    - `p:qmark`, `p:request`, `p:wh` and `p:first=` from the previous sentence
  - `featurize` hashes the strings into 2^18 signed buckets, sums collisions, sorts the indices and scales values by 1/sqrt(n).
  - A snapshot test freezes the index list for a fixed sentence.
- **Model (Task 2):**
  - `createClassifier` validates featureVersion, classes, dim, bias/scale lengths, temperature, the weight array length and bucket range, and throws on any mismatch (T-01-14).
  - It decodes the delta-encoded rows into a bucket-to-row Map.
  - Each logit is the bias plus the dequantized dot product, divided by T, then passed through a stable softmax.
  - `classifier.ts` imports the JSON statically (`with { type: 'json' }`) and builds a lazy singleton.
- **Training (Task 2):**
  - Every row is featurized once.
  - Class weights are N/(K*N_c).
  - Training shuffles each epoch with a seed and runs AdaGrad (eps 1e-8). Lazy L2 applies to touched rows only; the bias has no L2.
  - Early stopping uses patience 3 on dev macro-F1.
  - The best weights are quantized to per-class int8 and only non-zero rows are shipped.
  - The script writes the file, reloads it, fits T by grid search (0.5 to 5.0, step 0.05) on dev NLL, writes again, reloads, computes the metrics and writes the final file.
  - The output has no timestamps, and floats are rounded to 6 decimals.
  - It prints the curve, a collision check (6,323 strings into 6,238 buckets), the shipped rows, the file size and per-class P/R/F1.
- **Evaluation (Task 3):**
  - `eval.ts` loads weights only via `JSON.parse(readFileSync(...))` followed by `createClassifier`.
  - It prints:
    - per-class P/R/F1/support
    - macro-F1 and accuracy
    - ECE at T=1 and at the calibrated T
    - the confusion matrix
    - the top 20 highest-confidence errors
    - a TARGETS block
  - It sets `process.exitCode = 1` when a target is missed.
  - The `main()` guard is `import.meta.url === pathToFileURL(process.argv[1]).href`, so Plan 07 can import `devSection` and extend `main`.

## Final dev results (from the reloaded `src/engine/weights/classifier.v1.json`)

| class    | precision | recall | F1     | support |
|----------|-----------|--------|--------|---------|
| action   | 0.9348    | 0.9503 | 0.9425 | 181     |
| decision | 0.8393    | 0.9038 | 0.8704 | 52      |
| question | 0.9432    | 0.9651 | 0.9540 | 86      |
| info     | 0.9528    | 0.9140 | 0.9330 | 221     |

- Macro-F1 is 0.9250 and accuracy is 0.9333.
- ECE (10 bins) drops from 0.0488 at T=1 to 0.0272 at the fitted T=0.75.
- TARGETS shows `dev action F1 >= 0.85 : PASS (0.9425)`.

Training curve: best epoch 2 (dev macro-F1 0.9275 from the float weights), early stop after epoch 5. The shipped file is 67,158 bytes with 6,216 rows. Training takes a few seconds.

Caveat: dev drove early stopping, T and the choice among 8 lr/L2 settings, so it is not fully held out. No features were tuned on dev errors. The 8 eval transcripts (Plan 07) remain the untouched measure.

Remaining dev error themes:
- bare acknowledgements ("yeah agreed", "okay makes sense") predicted as decision
- short commitments without cues ("leave that one with me", "okay doing it")
- predicted information that is really a decision ("it's a hire from me")
- two wh-questions with hypotheticals predicted as info

## Verification

- `node --test src/engine/features.test.ts src/engine/lexicon.test.ts`: 17 pass (features 12)
- `node --test src/engine/model.test.ts scripts/train.test.ts`: 8 pass. Two `--limit 300 --epochs 3` runs give byte-identical sha256.
- `node --test scripts/metrics.test.ts`: 5 pass
- `npm run eval` exits 0
- `npm test` (199 pass, 0 fail), `npx tsc -b` and `npx vite build` all exit 0
- All acceptance greps pass:
  - hash constants are present
  - the exports exist
  - the JSON import is in classifier.ts
  - model.ts has no `.json`
  - train.ts contains readFileSync and createClassifier
  - eval.ts contains devSection, `process.exitCode = 1` and `JSON.parse(readFileSync`
  - no ML library names appear
- `w.metrics.devActionF1` is 0.942466, which is at least 0.85

## Commits

| Task | Commit | Message |
|------|--------|---------|
| 1 RED | d97883b | test(01-05): add failing featurizer, hash, rng and base64 tests |
| 1 GREEN | f243844 | feat(01-05): shared hashed featurizer with name/date masking and context cues |
| 2 | 1e770e5 | feat(01-05): softmax classifier, deterministic AdaGrad training and int8 weights |
| 3 | 5dd3144 | feat(01-05): metrics tests and dev evaluation command from reloaded weights |

## Deviations from Plan

1. **[Rule 3 - Blocking] `scripts/lib/metrics.ts` landed in Task 2 rather than Task 3.** train.ts needs `confusion`/`macroF1`/`prf` for early stopping and the stored metrics, so the full metrics library was committed with Task 2. Task 3 added its tests (`scripts/metrics.test.ts`) and eval.ts as planned.
2. **Hyperparameters changed from the plan's starting point** (lr 0.2/L2 1e-5 to lr 1.0/L2 1e-4). With lr 0.2 the fitted temperature sat on the 0.5 grid boundary, meaning the model was under-confident and the grid could not calibrate it. The plan allows tuning hyperparameters on dev. The target passed with every setting tried.
3. **Task 2 and Task 3 have no separate RED commits.** Their tests were written alongside the implementation, because the shipped-weights tests need a trained file to exist.
4. **Small additions:** eval.ts also exports `parseArgs`, `loadClassifier`, `printDev`, `printTargets` and `Target` for Plan 07. `createClassifier` validates more than featureVersion (classes, lengths, bucket range), per T-01-14. train.ts accepts `--lr`/`--l2` flags for tuning.

No dev or train labels were edited. data/eval/ was not read or used.

## Notes for Plan 06

- Training masks names using a roster built from every train/dev speaker and owner. At inference, names are only masked when the user provides a roster (or findNames matches one). With an empty roster, names stay as raw unigrams such as `u:priya`, which the model has rarely seen. If accuracy on rosterless transcripts suffers, pass the transcript's speaker labels as the roster.
- `getClassifier().predict(prepareInput(text, { speaker, prev, roster, meetingDate }))` is the inference call; `prev` is the previous sentence text.

## Known Stubs

None.

## Threat Flags

None. No network or storage surface was added; the weights are bundled statically.

## Self-Check: PASSED
