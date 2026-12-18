# Phase 1: Extraction Engine - Research

**Researched:** 2026-12-18
**Domain:** From-scratch NLP in TypeScript: transcript parsing, sentence segmentation, relative date parsing, fuzzy name matching, hashed-feature softmax classifier, Web Worker bundling
**Confidence:** HIGH for runtime/tooling and the ML math; MEDIUM for vendor transcript formats (vendors publish no format spec); HIGH for literature numbers (read from the papers)

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

#### Ownership (locked)
- D-01: No ML/NLP dependencies (no TensorFlow, ONNX, compromise, chrono, natural, wink, transformers). Everything in `src/engine/` is our own TypeScript. Dev tooling (node:test) is fine.
- D-02: Training and evaluation run with `node` using native TypeScript type stripping (Node 26), as `npm run train` and `npm run eval`. Deterministic with a fixed seed.

#### Pipeline (locked shape, internals at Claude's discretion)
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

#### Data (locked)
- D-13 `data/train.jsonl` and `data/dev.jsonl`: `{ "text", "label": "action|decision|question|info", "speaker"?, "owner"?, "due"?, "source" }`. At least 2,000 labelled sentences total, written by us or from permissive sources with license recorded in `data/LICENSE.md` and per-row `source`.
- D-14 Generator `scripts/gen-data.ts` may produce part of the training set from templates (varied names, verbs, objects, date phrases, hedges, disfluencies, speaker styles), but at least 600 sentences must be hand-written realistic meeting language, not template output.
- D-15 `data/eval/` holds at least 8 realistic full transcripts in mixed formats (vtt, srt, Zoom plain, Teams plain, unlabelled notes) with gold annotations in `data/eval/*.gold.json` (actions with owner and due, decisions, questions). These are NEVER used for training. `npm run eval` reports per-class precision/recall/F1 on dev sentences and end-to-end action precision/recall/F1 plus owner accuracy and due-date accuracy on the eval transcripts.
- D-16 Target: sentence-level action F1 >= 0.85 on dev, end-to-end action F1 >= 0.80 on eval transcripts, owner accuracy >= 0.85, due accuracy >= 0.85. Print these numbers; write them to `data/eval/REPORT.md`.

#### Performance and privacy (locked)
- D-17 2,000-word transcript extracts in under 200 ms in Node and in the worker (add a benchmark test with a generated 2,000-word transcript asserting < 200 ms).
- D-18 Engine makes zero network requests; weights are bundled.

### Claude's Discretion
- Exact feature set tuning, learning rate, epochs, hashing size.
- Internal module boundaries beyond the files named above.
- Whether owner/due spans use rules only or a second small tagger, as long as accuracy targets are met.

### Deferred Ideas (OUT OF SCOPE)
- Local LLM summaries and Ask (v2)
- Speech-to-text (Phase 2, WS-09)
- Landing typing demo redesign (Phase 3)
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| ENG-01 | Parse Zoom/Meet/Teams .vtt/.srt/plain into turns and sentences | "Transcript Formats" catalogue below (8 concrete shapes, detection order, VTT spec edge cases); offset-map pattern; segmenter pitfalls |
| ENG-02 | I'll/let me → speaker; "you" → addressee | Pronoun rules + generic-"you" pitfall (Gupta, Purver & Jurafsky 2007); two-party fallback |
| ENG-03 | Relative due phrases → ISO dates | "Date Conventions" table (one rule per phrase, so gold files and the parser agree); UTC civil-date arithmetic; past-tense guard |
| ENG-04 | Roster matching incl. possessives, @, near-misses | Normalization pipeline, Jaro-Winkler thresholds, "Will/May/Mark" modal-name collision pitfall |
| ENG-05 | Own trained classifier with confidence | Softmax LR + hashing + AdaGrad recipe; temperature scaling for calibration |
| ENG-06 | One command trains and writes versioned weights | `node scripts/train.ts` verified to run on Node 26.7 with JSON import attributes; sparse int8 weights format |
| ENG-07 | >= 2,000 labelled sentences, license documented | Dataset licensing findings (AMI CC BY 4.0, no action labels); recommendation: self-written + templates, optional AMI slice |
| ENG-08 | Eval command, per-class P/R/F1, action F1 >= 0.85 | Eval protocol, group-split to stop template leakage, literature numbers showing why the number must be described as in-distribution |
| ENG-09 | Worker, 2,000 words < 200 ms | Vite 8.4.4 worker + 320 KB JSON bundling verified in a scratch build; perf budget analysis |
| ENG-10 | Two actions in one sentence → two tasks; dedupe | Clause-split rule (verb lexicon + agent check), per-clause spans for HighlightEditor, Jaccard dedupe |
</phase_requirements>

## Project Constraints (from CLAUDE.md)

- Privacy: no meeting content to any AI provider; network tab during extraction shows zero AI requests (D-18).
- Performance: extraction < 200 ms for 2,000 words on a mid-range laptop; no main-thread jank (Web Worker).
- Licensing: training data permissively licensed or written by us; repo MIT.
- Accessibility: not relevant to the engine itself, but the engine must expose `start`/`end` spans the UI highlights.
- GSD workflow: edits go through `/gsd-execute-phase`.
- Global user CLAUDE.md concerns Adobe Express add-ons only; not applicable to this project.

## Summary

Everything the locked plan relies on in the toolchain works on this machine. Node v26.7.0 strips types by default (`process.features.typescript === 'strip'`), runs `.ts` files that import `./x.ts` and `./w.json' with { type: 'json' }`, and rejects `enum` and extensionless imports, which is what you want. Vite 8.4.4 bundled a `new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })` that imports a ~320 KB JSON weights file into one self-contained worker chunk (IIFE format by default). TypeScript 5.9.3 with `moduleResolution: bundler` type-checks the JSON import without needing `resolveJsonModule`. All verified in scratch builds.

The literature gives a realistic baseline. Spoken action-item detection on real meetings is hard. Purver et al. (2007) report flat per-utterance F1 of about 0.24 to 0.35 on ICSI. Morgan et al. (2006) report about 0.3. Annotator kappa is 0.36 to 0.78 depending on the scheme. BERT-class models reach only 0.39 to 0.43 positive F1 on AMI (Liu et al. 2023). Our 0.85 dev target can be reached only because our dev set uses our own labelling rules on mostly single-sentence, explicit commitments. That is an honest in-distribution number, and the README must say so. The end-to-end eval on 8 held-out transcripts is the more credible number. The biggest risks to the targets are (1) template leakage between train and dev, which inflates F1 and then fails on eval, and (2) gold-annotation conventions (what "next Friday" means, whether "Can you send X?" is an action or a question) that differ from what the code does. Both are fixed by writing a short labelling and date-convention guide before any data and making the code and the gold files follow it.

No permissive public dataset has sentence-level action/decision/question labels we can drop in. AMI is CC BY 4.0 (confirmed on the official Edinburgh page, including annotations), but it has no direct action-item labels. Prior work derives them from summary links (101 meetings, 381 action items). Recommendation: write the data ourselves (600+ hand-written, the rest from templates). Optionally add a few hundred AMI utterances we label ourselves, with CC BY 4.0 attribution, to add realistic disfluent "info" negatives.

**Primary recommendation:** Build in this order: conventions doc and gold transcripts first, then the ingest/segment/dates/people rule modules with unit tests, then the dataset and generator, then the classifier and training, then eval and the worker. Train with 2^18 hashed buckets but ship only the touched rows as sparse int8. Compute every reported metric from the saved weights file, not from in-memory floats.

## Standard Stack

### Core
| Tool | Version (verified) | Purpose | Why |
|------|---------|---------|-----|
| Node.js | 26.7.0 [VERIFIED: `node --version`] | Runs `scripts/train.ts`, `scripts/eval.ts`, `scripts/gen-data.ts`, and tests with no build step | Native type stripping is on by default (`process.features.typescript` = `strip`) [VERIFIED: local run] |
| node:test + node:assert/strict | built-in | Unit, benchmark, determinism tests | Already used by `npm test`; zero deps (D-01 allows) |
| TypeScript | 5.9.3 [VERIFIED: `tsc -v`] | Type-check only (`noEmit`) | `erasableSyntaxOnly` already on in both tsconfigs, which matches Node stripping |
| Vite | 8.4.4 [VERIFIED: `vite --version`] | Bundles the worker and its JSON weights | `new URL(..., import.meta.url)` worker pattern verified in a scratch build |

### Supporting (all hand-written, no packages)
| Module | Purpose |
|--------|---------|
| `src/engine/hash.ts` | FNV-1a 32-bit + murmur3 `fmix32` finalizer, sign bit |
| `src/engine/rng.ts` | mulberry32 seeded PRNG + Fisher-Yates shuffle (training determinism) |
| `src/engine/lexicon.ts` | Modal/commitment cues, decision cues, urgency cues, ~300 workplace action verbs, abbreviation list, nickname map, stopwords |
| `src/engine/b64.ts` | Base64 to Int8Array/Uint32Array decode (`atob` exists in Node 26 and workers [VERIFIED: `typeof atob`]) |

### Alternatives Considered (rejected by D-01, listed only so nobody reaches for them)
| Instead of | Could Use | Why not |
|------------|-----------|---------|
| own dates.ts | chrono-node | Forbidden by D-01 |
| own segment.ts | `Intl.Segmenter({granularity:'sentence'})` (built into V8, available [VERIFIED]) | Not a library, but D-04 asks for our own splitter. It also does not handle "e.g." or the transcript bullets we need. Use it only as a test oracle if wanted |
| tsx runner | `node file.ts` | tsx is already a devDependency, but D-02 says native Node. Do not use tsx in npm scripts |

**Installation:** none. No new dependencies.

## Transcript Formats (ENG-01)

Vendors publish no formal export spec. The shapes below come from vendor forums, third-party tool READMEs and the W3C WebVTT spec. Treat them as MEDIUM confidence and make the detector tolerant.

| # | Source | Shape (literal sample) | Confidence |
|---|--------|------------------------|-----------|
| 1 | **Zoom cloud recording `*.transcript.vtt`** | `WEBVTT`<br>blank<br>`1`<br>`00:00:02.450 --> 00:00:06.120`<br>`Priya Patel: Okay, let's get started.` | MEDIUM [ASSUMED layout; Zoom staff confirm the audio-transcript VTT carries the speaker name while the CC VTT does not: devforum.zoom.us/t/95778]. When names are missing, Zoom writes a number instead of the speaker (forum reports), so `^\d+: ` must not become a speaker named "1" |
| 2 | **Microsoft Teams `.vtt`** | `WEBVTT`<br>blank<br>`3b2c...-uuid/15-0`<br>`00:00:03.120 --> 00:00:05.480`<br>`<v Priya Patel>Okay, let's get started.</v>` | MEDIUM [CITED: pypi teams-transcript-formatter, Microsoft Q&A says `<v Speaker Name>` tags exist and are stripped on re-upload]. Cue IDs are GUID/n-n, the closing `</v>` is sometimes missing, and some exports have no `<v>` at all |
| 3 | **Teams `.docx` copied/saved as text (older)** | `0:0:0.0 --> 0:0:1.250`<br>`Jane Doe`<br>`Hi I'm Jane Doe, CEO` | MEDIUM [CITED: github.com/endjin/TeamsTranscript README]. Non-padded timestamps `h:m:s.ms` |
| 4 | **Teams `.docx` text (current) / Otter `.txt`** | `Priya Patel   0:03`<br>`Okay, let's get started.`<br>blank | MEDIUM [CITED: jrosen48 Otter parser: "speaker name and time stamp on one line, text on next"; timestamp `m:ss` or `h:mm:ss`]. Otter appends a branding footer line ("Transcribed by https://otter.ai"). Strip it |
| 5 | **Zoom "Save transcript" (live captions) `.txt`** | `[Priya Patel] 10:02:15`<br>`Okay, let's get started.` or `10:02:15 From Priya Patel : text` (chat-log style) | LOW [ASSUMED]. Wall-clock times, not offsets. Accept both bracket variants: `[Name] hh:mm:ss` and `[hh:mm:ss] Name:` |
| 6 | **Google Meet transcript Doc → File > Download > .txt** | Title line, `Attendees` line(s), then section timestamps on their own lines (`00:00:00`, `00:05:12`) and turns as `Priya Patel: text` | LOW-MEDIUM [CITED: gotranscript blog says square-bracket timestamps and name labels; exact layout not confirmed]. Detector: bare timestamp lines become timestamp markers for the following turns, not speakers |
| 7 | **SRT (any tool)** | `1`<br>`00:00:01,000 --> 00:00:04,000`<br>`Priya: text` or `[Priya] text` or `- text` | HIGH (de facto format). Comma milliseconds |
| 8 | **Plain notes / unlabelled** | Bullets `- `, `* `, `•`, `1.` / `1)`, `Action: ...`, `TODO:`, `@name` | HIGH (current app's own input) |

**WebVTT edge cases from the spec** [CITED: w3.org/TR/webvtt1]: optional UTF-8 BOM. `WEBVTT` may be followed by text on the same line. `NOTE`, `STYLE` and `REGION` blocks must be skipped. Cue settings can trail the timing line (`align:start position:10%`). The hours part is optional (`00:05.000`). Inline tags (`<c.color>`, `<i>`, `<b>`, `<u>`, `<lang>`, timestamp tags `<00:00:01.000>`) must be stripped. Entities `&amp; &lt; &gt; &nbsp; &lrm; &rlm;` must be decoded. CRLF and CR line endings occur. Caption-style VTT (YouTube/Zoom CC) often repeats the previous line in the next cue ("rolling" captions). Merge cues whose text starts with the previous cue's tail.

**Detection order (recommended):** (1) `^\uFEFF?WEBVTT` → VTT. (2) `-->` with a comma-ms timestamp in the first 10 lines → SRT. (3) `-->` with a dot timestamp but no header → VTT-like (Teams docx). (4) Count line patterns over the first 40 non-empty lines: `^\[?\d{1,2}:\d{2}(:\d{2})?\]?\s+[^:]{1,40}:` (timestamp + name colon), `^[^:\d][^:]{0,40}\s{1,}\d{1,2}:\d{2}(:\d{2})?$` (name + timestamp header), `^\[[^\]]{1,40}\]\s+\d{1,2}:\d{2}` (Zoom live), `^[A-Z@][\w .'’-]{0,40}:\s` (Name: text). Pick the pattern with the highest share, needing at least 30%. (5) Else plain text with speaker null.

**Speaker label guard:** a "Name:" prefix is a speaker only if the label is 1 to 4 tokens, 40 chars or fewer, has no sentence-internal verbs, and is not in a deny list (`Action`, `Action item`, `TODO`, `Note`, `Decision`, `Agenda`, `Q`, `A`, `Re`, `FYI`, `Next steps`, `Update`, `Summary`, `Owner`, `Due`, `http`, `https`). It is also rejected if the same label appears only once in a long transcript and looks like a heading. `Speaker 1`/`Speaker A`/`Unknown Speaker` count as speakers but never match a roster entry.

**Offset mapping pattern:** each Turn keeps `offset` (raw index of its first text char). For cleaned or merged text, also keep a parallel `src: Int32Array` (or a list of `{turnStart, rawStart, len}` runs) so that any `[start,end)` inside `turn.text` maps back to raw offsets. `HighlightEditor` slices the raw `value` with `start`/`end`, so every `sentences[]`/`actions[]` span must be in raw-input coordinates. When VTT tags are stripped, a sentence's raw span may cover tag characters. That is fine for highlighting.

## Architecture Patterns

### Recommended Structure
```
src/engine/
  types.ts         # Turn, Sentence, Action, MeetingResult, ExtractOptions
  ingest.ts        # format detection + parsers → Turn[]
  segment.ts       # sentences + clause split (with raw offsets)
  dates.ts         # findDue(text, meetingDate, locale) → {iso, phraseStart, phraseEnd, confidence} | null
  people.ts        # normalizeName, matchRoster, resolveOwner
  lexicon.ts       # all word lists in one place
  hash.ts rng.ts b64.ts
  features.ts      # featurize(sentence, ctx) → {idx: Uint32Array, val: Float32Array}  (shared by train + inference)
  model.ts         # loadWeights(json), predict(features) → Float64Array probs; softmax
  extract.ts       # extractMeeting(): orchestration, titles, dedupe, priority
  worker.ts        # onmessage → extractMeeting → postMessage({id, result | error})
  client.ts        # extract(input, opts): Promise<MeetingResult>; lazy singleton worker; request-id map
  weights/classifier.v1.json
  *.test.ts        # co-located tests
scripts/
  gen-data.ts  train.ts  eval.ts  lib/metrics.ts
data/
  LABELING.md  LICENSE.md  train.jsonl  dev.jsonl
  eval/*.vtt|*.srt|*.txt  eval/*.gold.json  eval/REPORT.md
```

### Pattern 1: One featurizer shared by training and inference
`features.ts` is imported by both `scripts/train.ts` and `model.ts`. Feature strings get namespaces (`u:send`, `b:will_send`, `f:first=can`, `c:modal`, `c:i_will`, `c:imper`, `c:qmark`, `c:wh`, `c:roster`, `c:date`, `c:decide`, `len:3`, `c:spk`, `bias`) and are hashed with a seed. Any drift between train and inference silently ruins accuracy, so add a test that featurizes a fixed sentence and snapshots the index list.

Feature notes for this task:
- Replace roster names with `<NAME>` and date phrases with `<DATE>` before n-grams. This stops the model memorising "Priya", lets templates generalise, and is cheap because people.ts and dates.ts already ran.
- Also add context features from the previous sentence (`p:qmark`, `p:first=can`). Purver 2007 found that preceding-utterance context gives the biggest gains (their Figure 1: flat F1 rises from 0.19 to 0.35 as context grows from 0 to 5 utterances). Answers like "Sure, I'll do it." depend on context [CITED: aclanthology.org/2007.sigdial-1.4].
- Purver 2007 also found that words were the most useful feature, n-grams beyond 1 gave no improvement on their data, and prosody gave nothing [CITED: same]. Unigrams and bigrams plus our cue features are the right size. Do not add trigrams.

### Pattern 2: Softmax LR with AdaGrad + lazy L2 (training loop)
```ts
// Source: standard formulation (Duchi et al. 2011 AdaGrad; Weinberger et al. 2009 hashing)
// W: Float32Array(D*K) row-major by feature bucket; G: Float32Array(D*K) AdaGrad accumulators
for (const epoch of range(E)) {
  shuffle(order, rng);
  for (const i of order) {
    const { idx, val } = X[i]; const y = Y[i]; const cw = classWeight[y];
    // logits
    for (let k = 0; k < K; k++) z[k] = b[k];
    for (let j = 0; j < idx.length; j++) { const o = idx[j] * K; for (let k = 0; k < K; k++) z[k] += W[o + k] * val[j]; }
    softmaxInPlace(z);                        // subtract max first
    for (let k = 0; k < K; k++) g[k] = cw * (z[k] - (k === y ? 1 : 0));
    for (let j = 0; j < idx.length; j++) {
      const o = idx[j] * K;
      for (let k = 0; k < K; k++) {
        const grad = g[k] * val[j] + l2 * W[o + k];    // L2 only on touched rows (lazy)
        G[o + k] += grad * grad;
        W[o + k] -= lr * grad / (Math.sqrt(G[o + k]) + 1e-8);
      }
    }
    // bias: same AdaGrad update, no L2
  }
  logEpoch(epoch, trainLoss, devLoss, devMacroF1);  // keep the curve for README
}
```
- Starting hyperparameters [ASSUMED, tune on dev]: lr 0.1 to 0.5, L2 1e-5 to 1e-4, 10 to 20 epochs, early stop on dev macro-F1 with patience 3. Signed hashing means `val` is +1 or -1 (or 1/sqrt(n) normalized).
- Class weights: `w_c = N / (K * N_c)` (inverse frequency). Without them "decision" (the rarest class) collapses.
- Lazy L2 leaves untouched buckets at exactly 0. Shipping only non-zero rows then becomes natural (see weights format).

### Pattern 3: Numerically stable softmax
```ts
function softmaxInPlace(z: Float64Array) {
  let m = -Infinity; for (const v of z) if (v > m) m = v;
  let s = 0; for (let k = 0; k < z.length; k++) { z[k] = Math.exp(z[k] - m); s += z[k]; }
  for (let k = 0; k < z.length; k++) z[k] /= s;
}
// loss: -Math.log(Math.max(p[y], 1e-12))
```

### Pattern 4: Hashing
```ts
// FNV-1a 32-bit over UTF-16 code units, then murmur3 fmix32 to fix FNV's weak low-bit avalanche.
export function hash32(s: string, seed = 0x811c9dc5): number {
  let h = seed >>> 0;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  return h >>> 0;
}
// bucket = h & (D - 1) (D a power of 2, low bits); sign = (h >>> 31) ? -1 : 1 (high bit, independent of bucket for D <= 2^24)
```
- Signed hashing makes collisions cancel in expectation [CITED: Weinberger et al., "Feature Hashing for Large Scale Multitask Learning", ICML 2009].
- Vocabulary for ~3k sentences is roughly 10k to 30k distinct feature strings [ASSUMED]. At D = 2^18 the collision rate is low. Check it in train.ts (count distinct strings vs distinct buckets) and log it.
- murmur3 full vs FNV+fmix: either is fine at this scale. FNV+fmix is 6 lines and fast in V8 with `Math.imul` [ASSUMED: no benchmark run; both are microseconds per sentence].

### Pattern 5: Weights file format (< 1 MB, fast to parse, cheap for tsc)
Dense 2^18 x 4 floats as JSON would be ~7 MB. Even 2^16 dense would be ~1.8 MB. Ship sparse rows instead:
```json
{ "version": "classifier.v1", "trainedAt": "...", "seed": 42, "dim": 262144, "hashSeed": 2166136261,
  "classes": ["action","decision","question","info"], "temperature": 1.37,
  "bias": [0.12, -1.3, -0.4, 0.9],
  "scale": [0.0123, 0.0101, 0.0098, 0.0110],
  "rows": "<base64 Uint32 delta-encoded sorted bucket ids>",
  "w": "<base64 Int8, rows.length*K, per-class scale>",
  "metrics": { "devMacroF1": 0.0, "devActionF1": 0.0 } }
```
- About 25k rows x (4 bytes idx + 4 bytes int8) ≈ 200 KB raw, ≈ 270 KB base64. That is under the 1 MB budget with room for growth [ASSUMED row count; measure].
- Inference builds a `Map<number,number>` or open-addressed `Int32Array` from bucket to row once at load. Unknown buckets contribute 0.
- Long base64 strings keep the TypeScript JSON-module type tiny (`string`). Huge numeric arrays make tsc infer a giant tuple/array type and slow `tsc -b` [ASSUMED; low risk either way].
- Int8 quantization with a per-class scale (`scale_k = max|W_k| / 127`) costs well under 1 point of F1 typically [ASSUMED]. Make it irrelevant by having eval.ts load the saved file and compute every reported number from it.

### Pattern 6: Calibration (confidence that means something)
Use temperature scaling: one scalar T fitted on dev by minimizing NLL with a grid search over 0.5 to 5.0 in 0.05 steps. Store T in the weights file and apply `softmax(z / T)` at inference [CITED: Guo et al., "On Calibration of Modern Neural Networks", ICML 2017]. Argmax and F1 are unchanged by T, so it cannot hurt the targets. Report ECE (10 bins) before and after in REPORT.md. Class weighting systematically over-predicts rare classes in probability terms, so T (or a per-class bias correction) matters here.

### Pattern 7: Worker + client
```ts
// client.ts
let worker: Worker | null = null; let seq = 0;
const pending = new Map<number, { resolve: (r: MeetingResult) => void; reject: (e: Error) => void }>();
function get() {
  if (!worker) {
    worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => { const { id, result, error } = e.data; const p = pending.get(id); if (!p) return; pending.delete(id); error ? p.reject(new Error(error)) : p.resolve(result); };
    worker.onerror = (e) => { for (const p of pending.values()) p.reject(new Error(e.message)); pending.clear(); worker?.terminate(); worker = null; };
  }
  return worker;
}
export function extract(input: string, opts: ExtractOptions): Promise<MeetingResult> {
  const id = ++seq; return new Promise((resolve, reject) => { pending.set(id, { resolve, reject }); get().postMessage({ id, input, opts }); });
}
// worker.ts
import { extractMeeting } from './extract.ts';
self.onmessage = (e: MessageEvent) => { const { id, input, opts } = e.data; try { self.postMessage({ id, result: extractMeeting(input, opts) }); } catch (err) { self.postMessage({ id, error: String(err) }); } };
```
- Verified: Vite 8.4.4 emits `dist/assets/worker-<hash>.js` with the JSON inlined, IIFE format, from exactly this pattern [VERIFIED: scratch build, 320 KB worker chunk].
- `self.postMessage(x)` type-checks under the app's `DOM` lib because of the `Window.postMessage(message, options?)` overload. No `WebWorker` lib needed. Do not add both `DOM` and `WebWorker` libs to one tsconfig; they conflict.
- Pass `meetingDate` as a `'YYYY-MM-DD'` string, not a `Date`. structured clone keeps Dates, but string dates avoid the timezone pitfall below.
- HeroDemo/NotesView: the call becomes async. Ignore stale responses (keep the latest request id in a ref) when the user types quickly. Also keep the synchronous `extractMeeting` export for tests and SSR-less fallbacks (`typeof Worker === 'undefined'`).
- Worker format: keep the default (IIFE). Only set `worker: { format: 'es' }` in vite.config if the worker ever uses dynamic `import()` [CITED: vite.dev/config/worker-options].

### Pattern 8: Clause splitting (ENG-10)
Split a sentence at `, and` / ` and ` / ` and then ` / ` and also ` / `; ` / ` then ` / ` plus ` only if the right-hand side starts (after optional `also/then/I'll/she'll`) with either (a) roster name or pronoun + modal (`will|'ll|can|should|needs to|is going to`) or (b) a verb from the action-verb lexicon AND the left side already contains a verb. This keeps "send the deck and the notes" and "Priya and Tomas will review" intact. Give each clause its own `[start,end)` raw span. `HighlightEditor.spans()` skips any span with `start < cursor`, so identical spans for two actions would drop one highlight. The right clause inherits the owner when it has no agent of its own ("I'll draft it and also book the room" → both owned by the speaker). Due dates do not inherit unless the date phrase sits after the last clause and applies to both. Treat that as a lower-confidence choice and pick one convention in LABELING.md.

### Anti-Patterns to Avoid
- **Classifying clauses but training on sentences.** Train on whatever unit inference classifies. If clause-split happens before classification, add clause-split examples to the data too.
- **`new Date('2026-12-18')`** parses as UTC midnight. In America/Los_Angeles `getDate()` returns 17 [VERIFIED: local run with TZ=America/Los_Angeles]. Do all date math on `{y,m,d}` integers with `Date.UTC` and `getUTC*`.
- **Computing eval metrics from in-memory float weights** right after training. Always reload the JSON.
- **Re-using dev for threshold tuning and then reporting dev as held-out without saying so.** Acceptable for T (argmax-invariant). Not acceptable for picking features by staring at dev errors 50 times. That is what the 8 eval transcripts are for, and they must stay untouched.

## Don't Hand-Roll (within the D-01 ownership rule)

Everything in the engine is hand-written by decision, so this section covers the things that are not hand-rolled even inside our code:

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Test runner / assertions | custom harness | `node:test`, `node:assert/strict` | Allowed dev tooling (D-01) |
| Base64 | custom codec | `atob`/`btoa` (Node 26 + workers) | Built-in, verified present |
| Content hashing for determinism test | own hash | `node:crypto` `createHash('sha256')` in tests/scripts only | Dev-only |
| Timing | Date.now | `performance.now()` (Node + worker) | Sub-ms resolution |
| Worker bundling | manual blob URLs / `?raw` | Vite `new URL(..., import.meta.url)` | Verified |
| Calendar math | manual month-length tables | `Date.UTC(y, m, d)` normalisation (handles month overflow, leap years) + `new Date(Date.UTC(y, m+1, 0)).getUTCDate()` for last day of month | Correct leap years for free; using the JS Date object is not an NLP library |

**Key insight:** the from-scratch parts that matter for judging are the classifier, its training loop, features and dataset, and the parsers. Infrastructure (tests, base64, hashing for checksums, calendar arithmetic) should use platform built-ins.

## Date Conventions (ENG-03): one rule per phrase

The parser and every `*.gold.json` must agree. Put this table in `data/LABELING.md` verbatim. Rules below are recommendations [ASSUMED: these are conventions, not facts; task tools differ, e.g. Todoist treats "next week" as next Monday]. Let M be the meeting date and wd(M) its weekday.

| Phrase | Rule | Confidence |
|--------|------|-----------|
| today, tonight, EOD, COB, end of day, by close | M | 0.95 |
| tomorrow, tmrw | M+1 | 0.95 |
| day after tomorrow | M+2 | 0.95 |
| `<weekday>` / by `<weekday>` / on `<weekday>` | next occurrence strictly after M (spoken on a Friday, "Friday" = M+7) | 0.8, or 0.6 when it equals wd(M) |
| this `<weekday>` | occurrence in the current Mon–Sun week. If already past, the next occurrence. If equal to wd(M), M | 0.8 |
| next `<weekday>` | the weekday in next week (Mon-start). Wed M → "next Friday" = M+9; Mon M → "next Friday" = M+11 | 0.65 (genuinely ambiguous; surface low confidence in UI) |
| `<weekday>` morning/afternoon/EOD | same as weekday, time stripped | as weekday |
| end of week, EOW, end of the week, this week | Friday of current week. If M is Sat/Sun, the Friday after | 0.85 |
| end of next week | Friday of next week | 0.85 |
| next week | Monday of next week (consistent with "next `<weekday>`") | 0.7 |
| end of month, EOM | last day of M's month (M itself if M is the last day) | 0.9 |
| end of next month | last day of next month | 0.9 |
| end of quarter, EOQ | last day of current calendar quarter | 0.85 |
| Q1..Q4 (optionally with year) | last day of that quarter, next occurrence not before M's quarter | 0.7 |
| in N days / in N weeks / in a week / in a couple of days / in a few days | M+N, M+7N, M+7, M+2, M+3 (word numbers one..twelve) | 0.9 / 0.9 / 0.9 / 0.7 / 0.5 |
| within N days/weeks | same as "in N" | 0.85 |
| by the 5th / on the 21st | day D of M's month if D >= day(M), else next month. If the month lacks day D (31st in a 30-day month), use the last day of that month | 0.8 |
| Jan 5 / 5 Jan / January 5th / the 5th of January / Jan. 5 / Sept 5 | that date in M's year. If more than 7 days before M, next year | 0.9 |
| with explicit year (Jan 5, 2027 / 5 Jan 2027) | exact | 0.95 |
| 1/5, 5/1 (no year) | en-US: M/D. en-GB/day-first locale: D/M. If one part > 12, it disambiguates regardless of locale. Same roll-forward rule as month names | 0.75 (0.9 when a part > 12) |
| 1/5/27, 1/5/2027 | two-digit year → 20YY | 0.85 |
| 2027-01-05 (ISO) | exact | 0.99 |
| Feb 29 in a non-leap year | invalid → null | - |

**Guards (sources of false positives):**
- Only accept a due phrase when it follows a due cue (`by|before|due|until|on|for|no later than|ahead of|this|next`) or stands alone as a sentence-final temporal adjunct. Reject in past contexts: `last <weekday>`, `yesterday`, `ago`, `since`, `was|were|did|shipped|went ... on Monday`.
- Slashes: reject `n/a`, `24/7`, `50/50`, `1/2 of`, `and/or`, fractions followed by a unit, and version strings (`v1/2`). Require month in 1..12 and day in 1..31.
- Times are not dates: `10:30`, `3.30pm`, `3:30` (also guarded in the segmenter). Numbers followed by `%`, `k`, `ms`, `px` are not days.
- Ordinals: `1st 2nd 3rd 4th..31st`, `first..thirty-first` (optional; the eval only needs digits).
- `phraseStart`/`phraseEnd` must include the cue word ("by Friday") so the title stripper removes "by Friday", not just "Friday".

## People and Pronouns (ENG-02, ENG-04)

- Normalization: NFKD + strip combining marks (`/\p{M}/gu`), lowercase, strip leading `@`, strip possessive `'s`/`’s`/trailing `s'`, collapse whitespace. Keep the display form from the roster.
- Matching order: exact full name → exact first name (if unique in roster) → exact last name (if unique) → nickname map (`Alex→Alexander/Alexandra`, `Bob→Robert`, `Liz→Elizabeth`, `Kate→Katherine`, `Mike→Michael`, `Tom→Thomas/Tomas`, ...) → Jaro-Winkler >= 0.90 on first names of length >= 4, or Damerau-Levenshtein <= 1 for length 4 to 6. Names of 3 chars or fewer need an exact match [ASSUMED thresholds; tune on eval owner accuracy]. Ties → null (do not guess).
- Speaker labels from transcripts ("Priya Patel", "priya.patel@corp.com", "Priya (She/Her)") are matched to the roster too: strip pronoun parentheses, email domains, `(Guest)`, `(External)`.
- **Modal/name collision:** roster names that are also English words (`Will`, `May`, `June`, `Mark`, `Bill`, `Grace`, `Hope`, `Sue`, `Pat`, `Rob`, `Jack`, `Art`) must be capitalised and must not be immediately followed by a verb base form when used as a subject candidate ("Will send it" at sentence start is a modal question fragment, "Will will send it" is a name). Always add a test row for this.
- "you": resolve to a vocative name in the same sentence (`Priya, can you...`, `...can you, Priya?`, `@priya can you`). Else, if the meeting has exactly two speakers, the other speaker. Else the speaker of the previous turn if different from the current speaker and the previous turn ended with a question or contained the current speaker's name, with `ownerSource:'pronoun'` and lower confidence. Else null. Generic "you" ("you never know", "if you look at the numbers") is common in meetings and is a known hard sub-problem [CITED: Gupta, Purver & Jurafsky, "Disambiguating between generic and referential 'you' in dialog", ACL 2007]. Only resolve "you" when the clause is a request (`can/could/would you`, `you'll`, `you should`, `you need to`) and not generic.
- "we/let's/us/our team" → owner null (team). "I/I'll/I'm going to/let me/my action" → speaker (null if speaker unknown).
- Multiple named agents ("Priya and Tomas will review"): owner = first matched, and keep the rest in an `coOwners` field only if the store can use it. The store `Task.assignee` is a single `string | null` [VERIFIED: src/lib/store.ts].

## Data and Labelling (ENG-07, ENG-08)

### Licensing findings
| Source | License | Action/decision labels? | Usable? |
|--------|---------|-------------------------|---------|
| AMI Meeting Corpus | CC BY 4.0: "The AMI corpus and its annotations are released under the Creative Commons Attribution 4.0 license agreement" [VERIFIED: groups.inf.ed.ac.uk/ami/corpus/license.shtml] | No direct labels. Dialogue acts exist. Action items only derivable via summary links (101 meetings, 381 items) [CITED: arXiv 2303.16763] | Yes with attribution + "changes made" note in data/LICENSE.md. Redistributing derived sentences is allowed under CC BY 4.0. Text is heavily disfluent scenario design talk ("um the remote control uh") |
| ICSI Meeting Corpus + annotations (incl. MRDA dialogue acts) | CC BY 4.0 per Edinburgh-hosted license page [CITED: groups.inf.ed.ac.uk/ami/icsi/license.shtml], which does not name MRDA explicitly | Action-item annotations (Gruenstein/Purver, 18 meetings) are "no longer publicly available" [CITED: arXiv 2303.16763] | Not worth it for this phase |
| AliMeeting-Action (AMC-A) | Chinese language. License not checked | Yes, but Chinese | No |
| MeetingBank, QMSum, etc. | Not verified [ASSUMED: some are non-commercial] | Summaries, not sentence labels | No |

**Recommendation:** self-written data is primary. Minimum split: 600+ hand-written sentences (D-14) plus template output to reach about 2,400 to 3,000 total. Optional: 200 to 400 AMI dialogue-act utterances, labelled by us, `source: "ami:ES2002a:<dact-id>"`, for realistic disfluent negatives. If included, data/LICENSE.md must carry the CC BY 4.0 attribution text, a link, and "sentences selected and relabelled by the Deskmind authors". If time is short, skip AMI. It is not required by any requirement.

### Leakage-proof split (most important data decision)
- Every row gets a `group` id: the template id for generated rows, and the author+batch id for hand-written rows.
- **dev.jsonl = hand-written only (at least 300) plus rows from templates held out entirely from training (whole template ids).** Never split rows from the same template across train and dev. Otherwise dev F1 measures template memorisation.
- Dedupe on normalised text (lowercase, names→`<NAME>`, dates→`<DATE>`, punctuation stripped) across train/dev/eval. Add a test asserting zero overlap.
- Eval transcripts are written before training starts and committed first. That gives an honest timeline in git history.

### Class balance targets [ASSUMED, reasonable starting point]
action 35%, info 35%, question 15%, decision 15% in the labelled set (deliberately richer in actions than real meetings, where ~1.4% of utterances are action-related per Purver 2007). Hard negatives matter more than volume: past-tense reports ("I sent the deck yesterday"), hypotheticals ("we could maybe look at caching at some point"), generic statements with modals ("you should always back up"), questions that are not requests ("Did anyone send the deck?"), and requests phrased as questions ("Can you send the deck by Friday?" → **action**).

### LABELING.md tie-break rules (write these before data)
1. A request or commitment to do a future task by a person or the team → action, even if phrased as a question ("Could you...", "Can someone...") or embedded in a decision ("We agreed Priya will send the deck" → action. The decision is implied, so record both only if the gold schema allows multi-label; recommended: single label, action wins).
2. A settled choice with no specific follow-up task ("We're going with Postgres", "Approved", "Let's keep the current pricing") → decision.
3. A genuine information-seeking question → question.
4. Everything else, including past-tense status, opinions and hypotheticals → info.
5. "Let's" + concrete task → action (owner null). "Let's" + choice → decision.

### Realistic targets in context [CITED numbers from papers read this session]
| Work | Data | Action detection F1 |
|------|------|---------------------|
| Morgan et al. 2006 (via Purver 2007) | ICSI, flat utterance | ≈ 0.3 |
| Purver et al. 2007, flat SVM | ICSI 18 meetings, manual transcripts | 0.24 utterance, 0.35 overlap |
| Purver et al. 2007, hierarchical | same | 0.45 overlap |
| Liu et al. 2023 (StructBERT + context) | AMI 101 meetings | 0.39 to 0.43 |
| Liu et al. 2023 | AMC-A (Chinese, 424 meetings) | 0.68 to 0.71 |
| Inter-annotator kappa | ICSI (Gruenstein 2005) / AIDA scheme / AMC-A | 0.36 / 0.64–0.78 / 0.47 |

Our 0.85 dev target is above published natural-meeting numbers because our sentences are cleaner and our labels follow one author's rules. That is legitimate for a product (users paste notes and clean transcripts, not raw ASR), but REPORT.md and the README should state it plainly and lead with the end-to-end eval numbers.

## Common Pitfalls

### Pitfall 1: Template leakage inflates dev F1
**What goes wrong:** dev F1 0.97, eval action F1 0.6. **Why:** the same template feeds train and dev. **Avoid:** group split (above), dev mostly hand-written, overlap test. **Warning sign:** dev F1 far above eval F1, or train loss near 0 by epoch 3.

### Pitfall 2: Gold conventions differ from code conventions
**What goes wrong:** due accuracy stuck at 0.7 because the gold says "next Friday" = coming Friday. **Avoid:** Date Conventions table in LABELING.md. Gold files store both `duePhrase` and `due`. Eval prints every due mismatch with the phrase.

### Pitfall 3: Timezone off-by-one
`new Date('YYYY-MM-DD')` is UTC. `new Date(y, m, d)` is local and subject to DST. Use UTC civil-date helpers everywhere. Run the date tests under `TZ=America/Los_Angeles` and `TZ=Asia/Kolkata` (`TZ=... node --test`).

### Pitfall 4: Segmenter splits inside things
"Dr. Patel", "e.g. the deck", "v2.3", "3.30pm", "10:30", "$1.5M", "https://x.com/a.b", "j.doe@corp.com", "...", "U.S.", "No. 5", "approx.". Also list items without terminal punctuation must split on newline. Keep an abbreviation list and a protect-then-split approach: mask URL/email/number/time spans before splitting on `[.!?]+["')\]]*\s+(?=[A-Z0-9@"'(\-•*])` or `\n`.

### Pitfall 5: ReDoS / quadratic regex on long inputs
A 2,000-word transcript is small, but users may paste 100k chars. Avoid nested quantifiers like `(\w+\s?)+`. Anchor per-line regexes and run them on lines, not the whole document. Add a test with 200 KB of input asserting < 1 s.

### Pitfall 6: Owner from speaker label wrongly applied
In "Priya: Tomas will fix the crash", the owner is Tomas (explicit), not Priya. Precedence: explicit name agent > @mention > vocative-"you" > first-person pronoun → speaker > null. Set `ownerSource` accordingly.

### Pitfall 7: Highlight spans out of order or overlapping
`HighlightEditor` sorts spans and drops any that start before the cursor [VERIFIED: src/components/HighlightEditor.tsx]. Clause-split actions need disjoint spans, and decisions must not overlap actions. Emit spans in raw coordinates and add a test that spans are sorted, disjoint and within bounds.

### Pitfall 8: `npm test` glob silently skips nested tests
`"test": "node --test src/**/*.test.ts"` is unquoted. sh expands `**` as `*`, so only one directory level matches. If nothing matches, the literal is passed through and Node expands it recursively itself [VERIFIED: sh test in scratch]. Quote it: `node --test 'src/**/*.test.ts' 'scripts/**/*.test.ts'`.

### Pitfall 9: Non-erasable TS in engine/scripts
`enum`, `namespace`, parameter properties, and extensionless relative imports crash under Node stripping [VERIFIED: `enum` and `./sub/m` both throw on Node 26.7]. Use `as const` objects / string unions. Always write `./x.ts`. JSON needs `with { type: 'json' }` in Node, and Vite accepts the same syntax [VERIFIED]. Note that `scripts/` is not in any tsconfig `include`. Add `scripts` (and `src/engine`) to tsconfig.node.json, or create `tsconfig.scripts.json`, so `tsc -b` type-checks them. Under `module: nodenext` the JSON import attribute is required.

### Pitfall 10: Benchmark flakiness
The first call includes JIT warm-up and weights parsing. Benchmark: load once, warm up 3 runs, take the median of 10 and assert the median < 200 ms (expect about 5 to 30 ms [ASSUMED]). Report the cold first-call time separately (weights parse) in REPORT.md.

## Code Examples

### Civil-date helpers (no timezone drift)
```ts
type Ymd = { y: number; m: number; d: number };           // m: 1..12
export const parseIso = (s: string): Ymd => { const [y, m, d] = s.split('-').map(Number); return { y, m, d }; };
const toUtc = ({ y, m, d }: Ymd) => Date.UTC(y, m - 1, d);
export const addDays = (a: Ymd, n: number): Ymd => { const t = new Date(toUtc(a) + n * 86400000); return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() }; };
export const weekday = (a: Ymd) => new Date(toUtc(a)).getUTCDay();   // 0 = Sunday
export const lastDayOfMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
export const iso = ({ y, m, d }: Ymd) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
```

### Jaro-Winkler
```ts
export function jaroWinkler(a: string, b: string): number {
  if (a === b) return 1; const la = a.length, lb = b.length; if (!la || !lb) return 0;
  const win = Math.max(0, (Math.max(la, lb) >> 1) - 1); const ma = new Uint8Array(la), mb = new Uint8Array(lb); let m = 0;
  for (let i = 0; i < la; i++) for (let j = Math.max(0, i - win); j < Math.min(lb, i + win + 1); j++) if (!mb[j] && a[i] === b[j]) { ma[i] = mb[j] = 1; m++; break; }
  if (!m) return 0; let t = 0, k = 0;
  for (let i = 0; i < la; i++) if (ma[i]) { while (!mb[k]) k++; if (a[i] !== b[k]) t++; k++; }
  const jaro = (m / la + m / lb + (m - t / 2) / m) / 3; let p = 0; while (p < 4 && a[p] === b[p]) p++;
  return jaro + p * 0.1 * (1 - jaro);
}
```

### Seeded RNG
```ts
export function mulberry32(seed: number) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
```

### End-to-end action matching for eval (define before writing gold)
A predicted action matches a gold action if they are in the same turn (or their raw spans overlap) AND title token-F1 >= 0.5 after stopword removal. Use greedy one-to-one matching by highest token-F1. Owner accuracy and due accuracy are computed over matched pairs only (gold null owner = correct iff predicted null). Report unmatched predictions (FP) and unmatched gold (FN) with text in REPORT.md so errors are inspectable.

## State of the Art

| Old approach | Current approach | Relevance |
|--------------|------------------|-----------|
| Flat utterance SVM on n-grams (2006–2007), F1 0.2–0.35 | Fine-tuned transformers with context (2021–2023), F1 0.4–0.7 | We cannot ship transformers (D-01). We compensate with a constrained input domain, hand-built cue features, and previous-sentence context |
| `ts-node`/`tsx` to run TS scripts | Node native type stripping (default since Node 23.6 / 22.18) [ASSUMED version history; verified working on 26.7] | No build step for train/eval |
| `import x from './w.json' assert { type: 'json' }` | `with { type: 'json' }` (import attributes) | `assert` is removed in current V8. Use `with` [VERIFIED: `with` works on 26.7] |

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | Zoom transcript VTT uses `Name: text` in cue body; Zoom live-caption txt shapes | Transcript Formats | Parser misses a real export. Mitigated by tolerant detection plus a user-pasted sample test |
| A2 | Google Meet .txt layout (attendees header, bare timestamp lines, `Name: text`) | Transcript Formats | Same as A1 |
| A3 | Date conventions (next Friday, next week = Monday, bare weekday on same day = +7) | Date Conventions | Users expect different dates. Low confidence values are exposed in UI. Conventions documented |
| A4 | Hyperparameters, row count ~25k, int8 loss < 1 pt F1, benchmark 5–30 ms | Patterns, Pitfalls | Tuning time only |
| A5 | Name-match thresholds JW >= 0.90, DL <= 1 | People | Owner accuracy. Tune on eval |
| A6 | MeetingBank/QMSum license status | Data | None (not used) |
| A7 | Class balance proportions | Data | Calibration/F1 tuning |

## Open Questions

1. **Single label vs multi-label for "We agreed Priya will send the deck".** Recommendation: single label, action wins. extract.ts can still add it to `decisions[]` when a decision cue is present AND the action classifier fired. Planner: pick one and put it in LABELING.md.
2. **Wall-clock vs offset timestamps.** Zoom live txt uses wall-clock `10:02:15`. `startSec` for those should be relative to the first timestamp. Recommendation: subtract the first seen timestamp.
3. **Should eval transcripts include ASR-style errors (no punctuation, lowercase)?** Recommendation: at least 2 of 8 should be unpunctuated or lowercase, which tests the segmenter's newline/turn fallback. Otherwise the engine will look better than it is on Phase 2 speech-to-text output.

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Node.js with TS stripping | train/eval/tests | ✓ | 26.7.0 | - |
| Vite | worker bundle | ✓ | 8.4.4 | - |
| TypeScript | type-check | ✓ | 5.9.3 | - |
| Browser for worker smoke test | manual verification of ENG-09 in the UI | ✓ (assumed local Chrome/Safari) | - | `vite build` + check worker chunk exists |
| AMI annotations download | optional data slice only | not checked | - | Skip (self-written data) |

No blocking gaps.

## Validation Architecture

(`workflow.nyquist_validation` is false in config, but the orchestrator asked for this section.)

### Test Framework
| Property | Value |
|----------|-------|
| Framework | node:test (built into Node 26.7.0) |
| Config file | none. Scripts in package.json |
| Quick run | `node --test 'src/engine/**/*.test.ts'` |
| Full suite | `npm test` (fix glob: `node --test 'src/**/*.test.ts' 'scripts/**/*.test.ts'`) then `npm run eval` then `npm run build` |

### package.json scripts to add
```json
"test": "node --test 'src/**/*.test.ts' 'scripts/**/*.test.ts'",
"gen-data": "node scripts/gen-data.ts",
"train": "node scripts/train.ts",
"eval": "node scripts/eval.ts",
"bench": "node --test src/engine/bench.test.ts"
```
`eval.ts` must `process.exitCode = 1` when any D-16 target is missed, so it can act as a gate.

### Phase Requirements → Test Map
| Req | Behavior | Type | Command / file |
|-----|----------|------|----------------|
| ENG-01 | Each of the 8 format shapes → expected turns (speaker, text, startSec, offset round-trips: `raw.slice(offset, offset+k) === text.slice(0,k)` for untagged text) | unit | `src/engine/ingest.test.ts` |
| ENG-01 | Segmenter edge cases (Pitfall 4 list), spans within bounds | unit | `src/engine/segment.test.ts` |
| ENG-02 | I'll → speaker; "Priya, can you" → Priya; two-party "can you" → other speaker; "we" → null; generic "you" → null | unit | `src/engine/people.test.ts` |
| ENG-03 | Every row of the Date Conventions table, with M on Mon, Wed, Fri, Sun, Jan 31, Feb 28 2027, Dec 31; under `TZ=America/Los_Angeles` and `TZ=Pacific/Kiritimati` | unit | `TZ=America/Los_Angeles node --test src/engine/dates.test.ts` |
| ENG-04 | Case, possessive, @, diacritics (`José`/`Jose`), near-miss (`Priyaa`, `Tomás`→`Tomas`), "Will" modal vs name, ambiguous → null | unit | `src/engine/people.test.ts` |
| ENG-05 | Probabilities sum to 1, confidence = max, featurizer snapshot stable, weights load and `predict` matches the eval run | unit | `src/engine/model.test.ts` |
| ENG-06 | Training twice with the same seed → byte-identical weights (sha256) | integration (slow, ~seconds) | `scripts/train.test.ts` (trains on a 200-row subset twice) |
| ENG-06 | Weights file < 1 MB, has version, classes, temperature | unit | `src/engine/model.test.ts` |
| ENG-07 | ≥ 2,000 rows; ≥ 600 with `source` starting `hand:`; every row has a valid label and source; no train/dev/eval normalized-text overlap; no template group in both train and dev | unit | `scripts/data.test.ts` |
| ENG-08 | Dev action F1 ≥ 0.85; e2e action F1 ≥ 0.80; owner acc ≥ 0.85; due acc ≥ 0.85; writes REPORT.md | gate | `npm run eval` (exit code) |
| ENG-09 | 2,000-word generated transcript: median of 10 runs < 200 ms after warm-up | bench | `src/engine/bench.test.ts` |
| ENG-09 | Worker chunk emitted, contains weights | build | `npm run build && ls dist/assets/worker-*.js` |
| ENG-09 | UI never freezes | manual | DevTools Performance: no long task > 50 ms on main thread during extract |
| ENG-10 | "Priya will send the deck and Tomas will fix the crash" → 2 actions, owners Priya/Tomas, disjoint spans; "send the deck and the notes" → 1; near-duplicate pair → 1 merged with union of owner/due | unit | `src/engine/extract.test.ts` |
| D-18 | No `fetch`, `XMLHttpRequest`, `WebSocket`, `import(`, `navigator.sendBeacon` in `src/engine/**` | static test | `src/engine/no-network.test.ts` (reads files with node:fs and greps) |
| D-12 | App still builds; old module deleted | build | `npm run build` and `test ! -e src/lib/extract.ts` |

### Sampling Rate
- Per task commit: `node --test 'src/engine/**/*.test.ts'`
- Per wave: `npm test && npm run eval`
- Phase gate: `npm test && npm run train && npm run eval && npm run build && npm run lint`

### Wave 0 Gaps
- [ ] Fix the `npm test` glob (quote it, add scripts/)
- [ ] Add `scripts/` + `src/engine` to a tsconfig include so `tsc -b` checks them
- [ ] `data/LABELING.md` (label tie-breaks + Date Conventions) before any data or gold
- [ ] `data/eval/*` + `*.gold.json` written and committed before training

## Security Domain

| ASVS Category | Applies | Control |
|---------------|---------|---------|
| V2 Authentication / V3 Session / V4 Access | no | Engine is pure computation |
| V5 Input Validation | yes | Treat pasted transcripts as untrusted: cap input (e.g. 1 MB, return an error result beyond that), linear-time regexes (Pitfall 5), never `innerHTML` the cleaned text (VTT tags are stripped as text, not rendered), validate the worker message shape |
| V6 Cryptography | no | sha256 only in tests |
| V12 Files | partial | Phase 2 imports files. The engine receives strings only |

| Threat | STRIDE | Mitigation |
|--------|--------|-----------|
| ReDoS via crafted paste | DoS | Line-anchored regexes, no nested quantifiers, 200 KB fuzz test, worker isolates the main thread (client can `terminate()` on timeout) |
| Data exfiltration | Info disclosure | D-18 static no-network test. Weights bundled, not fetched |
| HTML/script in VTT cue text reaching the DOM | Tampering/XSS | Engine returns plain strings. React escapes them. No `dangerouslySetInnerHTML` |

## Sources

### Primary (HIGH)
- Local verification: Node 26.7.0 type stripping, JSON import attributes, `enum`/extensionless failures, node --test glob behaviour, TZ date pitfall. Vite 8.4.4 worker + JSON build. tsc 5.9.3 bundler JSON resolution.
- [AMI corpus license](https://groups.inf.ed.ac.uk/ami/corpus/license.shtml): CC BY 4.0 incl. annotations
- [Purver et al. 2007, Detecting and Summarizing Action Items in Multi-Party Dialogue (SIGdial)](https://aclanthology.org/2007.sigdial-1.4): features, F1 tables, kappa, context effect (PDF read)
- [Liu et al. 2023, Meeting Action Item Detection with Regularized Context Modeling](https://arxiv.org/abs/2303.16763): AMI derived labels (101 meetings / 381 items), F1 0.39–0.43 AMI, kappa 0.47 (PDF read)
- [W3C WebVTT](https://www.w3.org/TR/webvtt1/): cue structure, voice spans, NOTE/STYLE blocks

### Secondary (MEDIUM)
- [ICSI license page](https://groups.inf.ed.ac.uk/ami/icsi/license.shtml): CC BY 4.0
- [AMI annotation overview](https://groups.inf.ed.ac.uk/ami/corpus/annotation.shtml)
- [endjin/TeamsTranscript](https://github.com/endjin/TeamsTranscript): Teams docx text sample
- [teams-transcript-formatter (PyPI)](https://pypi.org/project/teams-transcript-formatter/) and [Microsoft Q&A on `<v>` tags](https://learn.microsoft.com/en-us/answers/questions/5635856/sharepoint-video-transcript-retain-speaker-names-a)
- [Zoom devforum: transcript vs CC speaker names](https://devforum.zoom.us/t/how-can-i-get-transcript-closed-caption-with-speaker-name/95778), [missing names shown as numbers](https://devforum.zoom.us/t/unable-to-get-speaker-names-in-a-transcript/5439)
- [Otter txt layout (jrosen48)](https://jrosen48.github.io/utk-homepage/post/2021/04/28/prep-a-csv-from-an-otter-ai-transcript-exported-as-a-plain-text-file)
- Weinberger et al. 2009 (feature hashing), Duchi et al. 2011 (AdaGrad), Guo et al. 2017 (temperature scaling), Gupta/Purver/Jurafsky 2007 (generic you): well-known papers, cited from knowledge, not re-fetched

### Tertiary (LOW)
- [Google Meet transcript format (gotranscript blog)](https://gotranscript.com/en/blog/clean-up-google-meet-transcripts-professional-use), [Google Meet transcripts help](https://support.google.com/meet/answer/12849897?hl=en)
- [Zoom live-caption save behaviour (Zoom community)](https://community.zoom.com/meetings-2/automatically-save-closed-caption-transcript-37465/index3.html)

## Metadata

**Confidence breakdown:**
- Standard stack / tooling: HIGH, every claim run locally
- Architecture / ML recipe: HIGH for the math (standard), MEDIUM for hyperparameters and size estimates
- Transcript formats: MEDIUM, because vendors do not publish specs. Tolerant detection plus real samples are the mitigation
- Data licensing: HIGH for AMI, MEDIUM for ICSI/MRDA
- Pitfalls: HIGH (several reproduced locally)

**Research date:** 2026-12-18
**Valid until:** 2027-01-17 (stable domain; vendor export formats can change without notice)
