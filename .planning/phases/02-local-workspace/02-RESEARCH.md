# Phase 2: Local Workspace - Research

**Researched:** 2026-12-18
**Domain:** Browser-local React 19 workspace: on-device Whisper (transformers.js v4), accessible board DnD, in-browser BM25 search, localStorage persistence, History API routing
**Confidence:** HIGH for Whisper, storage and search (measured on this machine). MEDIUM for DnD and Aceternity licensing.

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

#### Product (locked)
- D-01 Notes: create, rename, edit, delete (with undo toast, not a blocking confirm), autosave debounced ~400 ms with a visible saved/saving indicator. Notes list sorted by updated time; each note shows date, word count, action/decision counts.
- D-02 Import: drag-and-drop anywhere on the notes view plus a file button; accepts .txt, .vtt, .srt (and .md as text); max 2 MB; creates a new note titled from file name; the engine's `ingest` detects format. Clear error state for wrong type/too large/empty.
- D-03 Record (WS-09): in-browser recording with on-device speech-to-text using open-weight Whisper (`Xenova/whisper-tiny.en` or `onnx-community/whisper-base` class model) via `@huggingface/transformers` running in its own Web Worker, model downloaded on first use with a real progress bar and cached by the browser. Web Speech API is REJECTED (Chrome sends audio to Google servers, breaking the privacy promise). Flow: permission → live level meter + timer → stop → transcribing progress → new note with transcript → auto-extract. Errors: mic denied, no mic, model download failure (retry), unsupported browser. Recording audio is never uploaded or persisted.
- D-04 Review (WS-05): extracted actions are editable inline before adding: title (text), owner (combobox from roster + free text), due (date input, shows parsed phrase), priority (low/medium/high segmented). Include/exclude checkbox, "Add N tasks". Re-extracting a note does not duplicate tasks already added from that note (match by sourceNoteId + normalized title).
- D-05 Confidence shown per action as a small meter/percent; actions below 0.6 visually marked "check this".
- D-06 Decisions (WS-10): each note shows its decisions; a "Decisions" view lists decisions across notes grouped by note/date with search and jump-to-note (highlight span in editor).
- D-07 Board (WS-06): columns To do / Doing / Done; drag and drop (pointer + touch) and full keyboard (focus a card, Space to pick up, arrows to move between columns/positions, Space to drop, Esc to cancel) with live-region announcements; task detail drawer/dialog to edit title, owner, due, priority, status, notes, link back to source note; delete with undo; filter by assignee (avatar chips) and show counts.
- D-08 Search (WS-08): our own inverted index with BM25 ranking over notes (title + body) and tasks (title), tokenizer shared with engine normalization (lowercase, diacritics folded, light stemming). Command palette opened with Cmd/Ctrl+K and a search field in the sidebar; results grouped Notes / Tasks / Decisions with highlighted matches; keyboard navigable; index updates incrementally on change. No search library.
- D-09 States (UI-06): every view has designed empty, loading (skeletons matching layout, not spinners), and error states. Engine worker failure shows a retry state.
- D-10 Persistence: keep `src/lib/store.ts` (useSyncExternalStore) but move storage to IndexedDB-free localStorage with schema version + migration from v1; guard quota errors with a visible message. Keep seed sample workspace and "Reset sample workspace".
- D-11 Routing: keep simple path routing; add `/app/notes/:id`, `/app/board`, `/app/decisions` with back/forward support (history API), no router dependency unless clearly simpler.

#### Design (locked)
- D-12 One design system on the existing oklch tokens in `src/index.css` (burnt-orange accent, Geist + Geist Mono, light/dark via prefers-color-scheme). Professional, calm, dense-but-airy productivity app feel (Linear/Things-level polish), not a template. No purple AI gradients, no em-dashes in copy, no emoji.
- D-13 Aceternity UI (ui.aceternity.com) patterns are allowed as source inspiration, copied into `src/components/ui/` and restyled to our tokens (UI-04). Use only where they serve the product (e.g. subtle spotlight card hover, animated tabs, placeholder-vanishing input for the command palette). No 21st.dev (MCP not authenticated).
- D-14 Motion: `motion/react` with ease-out `cubic-bezier(0.23,1,0.32,1)`, UI transitions 150-250 ms, `MotionConfig reducedMotion="user"`, press scale 0.97, no animation on keyboard-repeated actions (palette open, arrow moves). GSAP is reserved for the landing page (Phase 3).
- D-15 Typing effect (user request): when extraction results arrive, action titles and decisions type in (fast, ~12 ms/char, capped ~400 ms per item, staggered ~60 ms) instead of highlight-only reveal; skipped under reduced motion and on re-render of existing items.
- D-16 Responsive: works at 375 px (sidebar becomes bottom/top nav, results panel stacks), no horizontal scroll; 60 fps interactions.
- D-17 Accessibility: WCAG AA contrast both themes, visible focus, labelled controls, dialogs trap focus and restore it.

#### Quality (locked)
- D-18 Every new module has tests (node --test for pure logic: search index, store migration, keyboard move logic, dedupe-on-add). `npm test`, `npx tsc -b`, `npx vite build`, `npm run lint` pass after every plan.
- D-19 Bundle: Whisper/transformers code and model load lazily only when recording starts; initial `/app` JS stays under ~250 KB gzip excluding the engine worker.

### Claude's Discretion
- Component breakdown, file layout under `src/app` and `src/components`, exact Aceternity pieces chosen.
- Whisper model size (tiny vs base) after measuring speed/accuracy on this machine.

### Deferred Ideas (OUT OF SCOPE)
- Teams, auth, live sync (Phase 4)
- Landing WebGL/GSAP (Phase 3)
- Local LLM summaries / Ask (v2)
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| WS-03 | Create, edit and delete notes; edits autosave | Persistence schema v2 (per-note keys), debounced autosave with flush on `pagehide`, quota handling, undo-delete pattern (Persistence section, Pattern 4) |
| WS-04 | Import .txt/.vtt/.srt into a new note | File validation pattern (size before read, extension + `file.text()`, empty check), engine `ingest` detects format (Pattern 7) |
| WS-05 | Review and edit extracted actions before adding | Dedupe key `sourceNoteId + normalizeTitle(title)` in a pure module; shared `normalize.ts` (Pattern 6) |
| WS-06 | Board DnD + keyboard, detail, assignee filter | Hand-rolled pointer DnD + pure keyboard move reducer + live region scripts (Pattern 3); native `<dialog>` for detail |
| WS-08 | Ranked search from our own index | Incremental BM25 design, k1=1.2 b=0.75, title boost, last-token prefix expansion, offset-preserving tokenizer for highlights; measured 1.1 ms/query on 1.7M words (Pattern 2) |
| WS-09 | Record in browser, on-device transcript | transformers.js 4.3.2 + `onnx-community/whisper-tiny.en` q8 on WASM, self-hosted ORT wasm, `return_timestamps: true` for correct chunk stitching; measured 32 s for 4.7 min audio (Pattern 1) |
| WS-10 | Decisions per note + decisions view | Persist per-note extraction summary (decisions with spans + body hash) so the view never re-runs the engine across all notes; jump-to-span via `setSelectionRange` |
| UI-04 | Aceternity-derived components restyled | Registry inspected: vanish-input and tabs need only `motion` + `cn`; card-spotlight pulls three.js through canvas-reveal-effect and must be cut down (Aceternity section) |
| UI-06 | Designed empty/loading/error states | State inventory per view including Whisper states (permission, downloading with real bytes, transcribing per window, model failure) and engine worker retry |
</phase_requirements>

## Project Constraints (from CLAUDE.md)

- Privacy: no meeting content to any AI provider. The Network tab during extraction must show zero AI-provider requests. For recording, the only allowed outbound requests are model weight and config downloads (huggingface.co and its CDN `us.aws.cdn.hf.co`). Audio never leaves the device.
- Cost: free tier only, no paid AI APIs.
- Performance: extraction under 200 ms (Phase 1 measured 6 ms); no main-thread jank (Web Worker); 60 fps animations.
- Accessibility: prefers-reduced-motion everywhere, keyboard-operable board, WCAG AA contrast in both themes.
- Licensing: repo is MIT; training data permissive. Third-party copied code (Aceternity) and model weights (Whisper, Apache-2.0 export) must be credited.
- GSD workflow: edits go through GSD commands (planner/executor concern, not a code constraint).
- Existing conventions observed in code: relative imports with explicit `.ts`/`.tsx` extensions, no path alias (`@/` does not exist), `erasableSyntaxOnly` (no enums, namespaces or parameter properties), `node --test` with native type stripping (Node 26.7), oxlint with `react/rules-of-hooks` as error.

## Summary

The phase is mostly about building on what is already there (store, engine client, prototype views). The one genuinely new technology is on-device speech-to-text. I measured it end to end on this machine (Apple M5, headless Chrome 158, transformers.js 4.3.2). `onnx-community/whisper-tiny.en` at q8 on single-threaded WASM transcribed a 4.7-minute synthetic meeting in 32 s. The download is 41 MB, cached afterwards in the Cache API. The transcript was near verbatim, and the Phase 1 engine pulled out the expected actions and both decisions. `whisper-base.en` was slower (more than 100 s on WASM, 19 s on WebGPU) and twice the download. It also put commas where sentences end, which hurts our sentence segmenter. Use tiny.en.

Two traps showed up in testing. First, chunked long-form transcription without `return_timestamps: true` silently dropped a whole sentence at the chunk seam. With timestamps on, the output was complete. Second, by default transformers.js loads its 27 MB ONNX Runtime wasm from `cdn.jsdelivr.net`. Import the wasm and mjs through Vite `?url` and set `env.backends.onnx.wasm.wasmPaths`. With that change, only huggingface.co requests remain (verified in a production preview). Also, `src/engine/no-network.test.ts` currently forbids `@huggingface/transformers` in package.json. A plan must narrow that test deliberately, since the engine stays ML-library-free, before the dependency is added. Otherwise `npm test` fails.

For the rest, there is no new dependency. A hand-rolled pointer and keyboard board fits D-07's exact key model. The keyboard logic becomes a pure, testable reducer, and the cost is 0 KB against 15 KB gzip for @dnd-kit/core plus sortable. An incremental BM25 index over Maps is fast: the prototype built 2,000 notes / 1.7M words in 240 ms, updated one doc in 0.16 ms and answered a query in 1.1 ms. Keep localStorage, split per note, because Chrome's quota is about 5.24M characters (measured) and a single-blob rewrite on every autosave would cause jank. Use the History API with `useSyncExternalStore` for routing. Use native `<dialog>` for focus trapping.

**Primary recommendation:** Add exactly one runtime dependency, `@huggingface/transformers@4.3.2` (exact pin), used only from `src/speech/whisper.worker.ts` and loaded on the first Record click. Run `whisper-tiny.en` with `dtype: 'q8'` and `device: 'wasm'`, self-host the ORT wasm, and set `chunk_length_s: 30, stride_length_s: 5, return_timestamps: true`. Build everything else (DnD, search, router, persistence) in-house as small pure TS modules with node tests.

## Standard Stack

### Core
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| @huggingface/transformers | 4.3.2 (exact) | Whisper ASR pipeline in a worker | Official HF browser runtime; v4 adds `progress_total` events and `ModelRegistry` cache helpers [VERIFIED: npm registry, latest 4.3.2, modified 2026-11-25; source inspected] |
| onnx-community/whisper-tiny.en | rev `794207fec2761281fe63a23a94b7e9f53a4efbc1` | English ASR weights (encoder_model_quantized 10.1 MB + decoder_model_merged_quantized 30.7 MB) | Smallest English Whisper; Apache-2.0 [VERIFIED: HF API + repo tree] |
| react / react-dom | 19.3.1 (installed) | UI | existing |
| motion | 15.0.3 (installed) | `motion/react` animations, layout FLIP for board reflow | existing, locked D-14 |
| vite | 8.4.4 (installed) | build; worker + `?url` asset emission verified | existing |

### Supporting (no install)
| Module | Purpose | When to Use |
|--------|---------|-------------|
| onnxruntime-web 1.31.0-dev.20260914 (transitive, hoisted) | wasm files imported via `?url` | Only for self-hosting the wasm. Do NOT add as a direct dep (version must equal what transformers resolves) |
| Native `<dialog>` + `showModal()` | Command palette, task detail, focus trap, Esc, top layer | All modal UI |
| `MediaRecorder` + `AnalyserNode` + `OfflineAudioContext` | Capture, level meter, resample to 16 kHz mono | Recording |
| `src/lib/cn.ts` (5 lines) | className join replacing Aceternity's `cn` | All copied Aceternity components |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| tiny.en q8 WASM | WebGPU, encoder fp32 + decoder q4 | Measured 14.6 s vs 32 s for 4.7 min, but a 120 MB download, and fp16 failed to create a session. Possible later upgrade, not worth it for v1 |
| tiny.en | base.en q8 | Better on accents, but WASM took more than 100 s for 4.7 min, the download is 77 MB, and it produced comma-spliced sentences |
| Single-thread WASM | COOP/COEP cross-origin isolation (4 threads) | Measured 21 s vs 32 s. It requires COOP/COEP headers on dev and Amplify and can break third-party embeds. Defer |
| Hand-rolled DnD | @dnd-kit/core 6.3.1 + sortable 10.0.0 (15.0 KB gz) or @dnd-kit/react 0.5.4 (39 KB gz) | dnd-kit's multi-container kanban needs onDragOver state juggling, and its keyboard moves by coordinates. D-07 needs a column/index model, which is simpler and testable as a pure reducer |
| tailwind-merge + clsx (9.2 KB gz) | local `cn()` | We restyle every copied component, so conflict merging is not needed |
| localStorage | IndexedDB | Locked out by D-10. Not needed because audio is never persisted and the model cache uses the Cache API |

**Installation:**
```bash
npm install --save-exact @huggingface/transformers@4.3.2
```
Note: this pulls `onnxruntime-node` (289 MB) and `sharp` into node_modules (631 MB total in scratch). These are Node-only and never bundled. npm 11.19 warns about install scripts; the browser path does not need them [VERIFIED: scratch install].

## Architecture Patterns

### Recommended Project Structure
```
src/
├── app/
│   ├── Workspace.tsx          # shell: nav, route switch, palette host, toasts
│   ├── routes.ts              # pure: parse/format paths (tested)
│   ├── NotesView.tsx / NoteEditor.tsx / ReviewPanel.tsx
│   ├── BoardView.tsx / TaskDialog.tsx
│   ├── DecisionsView.tsx
│   └── RecordPanel.tsx        # lazy: imports src/speech/client.ts
├── components/ui/             # Aceternity-derived, restyled (UI-04)
├── lib/
│   ├── store.ts               # useSyncExternalStore facade (browser only)
│   ├── persist.ts             # pure: schema v2, migrate(v1→v2), validate, serialize (tested)
│   ├── router.ts              # navigate(), useRoute(), <Link>
│   ├── search/index.ts        # pure BM25 inverted index (tested)
│   ├── search/tokenize.ts     # offset-preserving tokenizer using engine/normalize.ts (tested)
│   ├── board.ts               # pure: keyboard move reducer, drop index, positions (tested)
│   ├── review.ts              # pure: dedupe-on-add, normalizeTitle (tested)
│   ├── importFile.ts          # pure-ish: validate name/size/text (tested)
│   └── cn.ts
├── engine/
│   └── normalize.ts           # NEW, zero imports: foldCase + stem shared by extract.ts and search
└── speech/
    ├── client.ts              # main thread: lazy worker, capture, decode/resample
    ├── audio.ts               # pure helpers: rms, windowCount, silence gate (tested)
    └── whisper.worker.ts      # the ONLY file importing @huggingface/transformers
```

### Pattern 1: On-device Whisper worker (WS-09)
**What:** A dedicated module worker, created on the first Record action. It loads the pipeline once, reports download progress in real bytes, then transcribes a transferred Float32Array.
**Measured on this machine** (Apple M5, 10 cores, headless Chrome 158, 284 s synthetic meeting audio from macOS `say`):

| Model / backend / dtype | Download | Transcribe 284 s | RTF |
|---|---|---|---|
| tiny.en / wasm (1 thread) / q8 | 41 MB | 32.2 s | 0.113 |
| tiny.en / wasm (4 threads, COOP/COEP) / q8 | 41 MB | 21.2 s | 0.075 |
| tiny.en / webgpu / fp32 enc + q4 dec | ~120 MB | 14.6 s | 0.051 |
| tiny.en / webgpu / q8 | 41 MB | 47.8 s | 0.169 (q8 slow on WebGPU) |
| tiny.en / webgpu / fp32 enc + q8 dec | ~64 MB | 35.4 s | 0.125 |
| tiny.en / webgpu / fp16 | 76 MB | session creation error | - |
| base.en / webgpu / fp32 enc + q4 dec | ~140 MB | 19.1 s | 0.067 |
| base.en / wasm / q8 | 77 MB | did not finish in ~99 s | >0.35 |

[VERIFIED: local benchmark, results in scratch results.log]. Cached reload (Cache API hit) took 0.58 to 0.83 s to build the pipeline. A mid-range Intel/AMD laptop will be slower: expect roughly 2 to 3x, so 60 to 100 s for 5 min [ASSUMED].

**Example:**
```ts
// src/speech/whisper.worker.ts
// Source: transformers.web.js 4.3.2 (_call_whisper, WhisperTextStreamer, DefaultProgressCallback), verified locally
import { env, pipeline, WhisperTextStreamer, type AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers';
import ortWasm from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url';
import ortMjs from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url';

env.allowLocalModels = false;               // never probe /models/ on our origin
env.backends.onnx.wasm!.wasmPaths = { wasm: ortWasm, mjs: ortMjs }; // no jsdelivr request

const MODEL = 'onnx-community/whisper-tiny.en';
const REVISION = '794207fec2761281fe63a23a94b7e9f53a4efbc1';
let asr: Promise<AutomaticSpeechRecognitionPipeline> | null = null;

function load() {
  asr ??= pipeline('automatic-speech-recognition', MODEL, {
    revision: REVISION, dtype: 'q8', device: 'wasm',
    progress_callback: (p: any) => {
      // v4 emits status 'progress_total' with aggregate loaded/total bytes across all files
      if (p.status === 'progress_total') self.postMessage({ type: 'download', loaded: p.loaded, total: p.total });
    },
  }).catch((e) => { asr = null; throw e; }) as Promise<AutomaticSpeechRecognitionPipeline>;
  return asr;
}

self.onmessage = async (e: MessageEvent<{ id: number; audio: Float32Array }>) => {
  const { id, audio } = e.data;
  try {
    const p = await load();
    self.postMessage({ type: 'ready', id });
    const CHUNK = 30, STRIDE = 5, SR = 16000;
    const total = audio.length <= CHUNK * SR ? 1 : Math.ceil((audio.length - CHUNK * SR) / ((CHUNK - 2 * STRIDE) * SR)) + 1;
    let done = 0;
    const streamer = new WhisperTextStreamer(p.tokenizer, {
      callback_function: (text: string) => self.postMessage({ type: 'partial', id, text }),
      on_finalize: () => self.postMessage({ type: 'progress', id, done: ++done, total }), // end() runs once per window
    });
    const out = await p(audio, { chunk_length_s: CHUNK, stride_length_s: STRIDE, return_timestamps: true, streamer });
    self.postMessage({ type: 'result', id, text: (out as { text: string }).text.trim() });
  } catch (err) {
    self.postMessage({ type: 'error', id, message: String((err as Error)?.message ?? err) });
  }
};
```
The streamer progress hookup is [VERIFIED: source]. That `streamer.end()` fires once per 30 s window with this exact kwargs path is from reading the source (generate calls `streamer.end()`), but I did not run it. Treat it as MEDIUM and keep a fallback progress estimate based on elapsed time and audio length.

**Capture and resample (main thread; AudioContext is not available in workers):**
```ts
// src/speech/client.ts (sketch)
const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
const mime = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'].find((t) => MediaRecorder.isTypeSupported(t)) ?? '';
const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
const parts: Blob[] = []; rec.ondataavailable = (e) => e.data.size && parts.push(e.data); rec.start(1000);
// level meter: AudioContext + createMediaStreamSource(stream) -> AnalyserNode; read getFloatTimeDomainData in rAF,
// write RMS to a ref'd element's style.transform (no React state per frame).
// on stop:
const buf = await new Blob(parts, { type: rec.mimeType }).arrayBuffer();
const decoded = await new AudioContext().decodeAudioData(buf);            // native rate
const off = new OfflineAudioContext(1, Math.ceil(decoded.duration * 16000), 16000);
const src = off.createBufferSource(); src.buffer = decoded; src.connect(off.destination); src.start();
const pcm = (await off.startRendering()).getChannelData(0);              // 16 kHz mono Float32
worker.postMessage({ id, audio: pcm }, [pcm.buffer]);                    // transfer, no copy
stream.getTracks().forEach((t) => t.stop()); parts.length = 0;           // drop audio immediately
```
Resampling through OfflineAudioContext works the same in Chrome, Firefox and Safari. Avoid relying on `new AudioContext({ sampleRate: 16000 })` decoding behaviour [ASSUMED: cross-browser resample behaviour; the Chrome path was verified only via WAV input].

### Pattern 2: Incremental BM25 index (WS-08)
**What:** Postings `Map<term, Map<docId, tf>>`, plus `docLen` and `docTerms` maps for removal, plus a running `totalLen`. avgdl is computed at query time, so updates are O(terms in doc).
**Parameters:** k1 = 1.2, b = 0.75 (Robertson/Lucene defaults). IDF is `ln(1 + (N - df + 0.5)/(df + 0.5))`, which is always positive and is the Lucene form. Title boost: index title tokens as a separate field and score `2.0 * bm25(title) + bm25(body)` (simple BM25F-lite), or repeat title tokens twice in the doc. Keep separate per-type document sets (`note:`, `task:`, `decision:` id prefixes). Compute N and avgdl per type so short task titles are not penalised against long notes.
**Search-as-you-type:** complete tokens match exactly. The LAST query token expands to every vocabulary term with that prefix, weighted 0.7 (1.0 for an exact hit). Require min prefix length 2. A linear `startsWith` scan over the vocabulary is under 1 ms for 50k terms. If you need more, keep a lazily rebuilt sorted array and binary search it.
**Measured:** a prototype indexed 2,000 docs / 1.70M words in 239 ms, updated one doc in 0.16 ms, and queried in 1.14 ms on average [VERIFIED: scratch/scripts/bm25.mjs on M5 Node 26]. The realistic ceiling is lower: localStorage caps the workspace at about 5.2M chars, roughly 900k words. Build the index lazily on first palette open or sidebar focus, or in `requestIdleCallback` slices, not at module load.
**Highlights:** do not store offsets in the index. At render time, tokenize the snippet with offsets and mark tokens whose term is in the expanded query term set. The tokenizer must keep raw offsets: fold each character independently (`ch.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase()`), so "é" maps to "e" without shifting positions. Running NFKD on the whole string changes its length and breaks offsets. Render marks as React nodes (`<mark>`), never as HTML strings.
**Snippet:** pick the window of about 160 chars with the most query-term hits. Prefer the first hit if they tie.

### Pattern 3: Board drag and drop, pointer + keyboard (WS-06)
**Recommendation: hand-roll.** The pure reducer is `src/lib/board.ts`:
```ts
export type Loc = { col: 'todo' | 'doing' | 'done'; index: number };
export function keyMove(cols: Record<Loc['col'], string[]>, from: Loc, key: 'ArrowUp'|'ArrowDown'|'ArrowLeft'|'ArrowRight'): Loc
// Up/Down: index ±1 clamped within column (excluding the dragged card);
// Left/Right: adjacent column, index clamped to target length (keep same visual row);
export function positionAt(sorted: number[], index: number): number   // midpoint / ±1, like positionBefore today
export function renormalize(sorted: number[]): number[] | null        // when a gap < 1e-6, return 1..n
```
- **Keyboard:** each card is a `<button>` with `aria-describedby` pointing at hidden instructions. Space or Enter picks the card up (`aria-pressed` or a visual "lifted" state). Arrows preview the move (render the card at the preview location). Space drops and commits one `moveTask`. Esc restores the original Loc. Focus must stay on the moving card: keep the same React `key` and refocus after each re-render with `useLayoutEffect`. Do not animate arrow moves (D-14).
- **Live region:** one visually hidden `<div aria-live="assertive" aria-atomic="true">` per board. Messages: "Picked up {title}. To do, position 2 of 5. Arrow keys move, Space drops, Escape cancels." then "Doing, position 1 of 3." then "Dropped {title} in Doing, position 1 of 3." or "Move cancelled. {title} is back in To do, position 2." Do not use `aria-grabbed` or `aria-dropeffect` (deprecated in ARIA 1.1) [CITED: w3.org/TR/wai-aria-1.1].
- **Pointer:** `pointerdown` records the start, then activates after 5 px of movement so a click still opens the detail dialog. Call `setPointerCapture`. At activation, snapshot column rects and card midpoints, then compute the drop index on `pointermove` by comparing Y against the midpoints. Render a fixed-position ghost moved by `transform` in rAF, and let `motion` `layout` animate siblings. Auto-scroll the scroller near its edges in rAF.
- **Touch:** `touch-action: none` on the whole card blocks page scrolling at 375 px. Use a grip handle with `touch-action: none` for touch, or a 200 ms long-press activation when `pointerType === 'touch'`. On mobile, columns stack vertically, so page auto-scroll during drag is required.
- Replace the current HTML5 `draggable`/`onDrop` prototype. HTML5 DnD does not fire on touch devices.

### Pattern 4: Persistence v2 with per-note keys (D-10, WS-03)
```
deskmind:v                -> "2"
deskmind:meta             -> { teamName, members, noteOrder: [{id,title,createdAt,updatedAt,words,actionCount,decisionCount}], tasks: Task[] }
deskmind:note:<id>        -> { id, body, extraction?: { bodyHash, at, actions: n, decisions: {text,start,end,confidence}[] } }
```
- Why split: the autosave fires every 400 ms of typing. Re-stringifying a multi-MB single blob each time costs real main-thread time, while a per-note write touches only that note [ASSUMED: magnitude; Chrome's `setItem` is synchronous].
- **Migration:** `persist.ts` exports `migrate(raw: unknown): StateV2`. It reads `deskmind:workspace:v1`, adds `updatedAt = createdAt`, `notes: ''` on tasks, `createdAt` on tasks, and an empty extraction. It writes the v2 keys, then removes v1 only after a successful write. Write migrations as an ordered array `[(v1)=>v2]` so v3 can be appended. Validate every field: drop malformed records, never crash. `JSON.parse` output is untrusted.
- **Quota:** Chrome allows about 5,242,880 characters per origin, counting keys plus values, and the limit is the same for 2-byte characters [VERIFIED: headless Chrome measurement]. Safari and Firefox are about 5 MB [ASSUMED]. Detect errors as `e instanceof DOMException && (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED' || e.code === 22 || e.code === 1014)`. On failure, keep the in-memory state and set `saveError`, which the UI shows as "Storage full, changes are not saved", and leave the indicator red. Show a usage meter warning above 80% (sum of key+value lengths for `deskmind:` keys).
- **Autosave:** debounce 400 ms per note. Flush on `visibilitychange` (hidden) and `pagehide`. The indicator states are `saving` (pending debounce), `saved` and `error`.
- **Undo delete:** remove from state immediately and keep the removed record plus its original index in a module-level `lastDeleted` for about 6 s. Undo reinserts it. A note delete also removes `deskmind:note:<id>` only when the undo window ends, so undo after a reload is not supported (acceptable).
- **Cross-tab:** listen for the `storage` event and reload state when another tab writes. Without this, two tabs overwrite each other.
- **Snapshot identity:** `useSyncExternalStore` requires `getSnapshot` to return the same object until a change happens (the current code does this correctly). Derived selectors (sorted notes, filtered tasks) go in `useMemo`, not inside getSnapshot.

### Pattern 5: History API routing without a dependency (D-11)
```ts
// src/lib/router.ts
const listeners = new Set<() => void>();
export function navigate(to: string, { replace = false } = {}) {
  if (to === location.pathname + location.search) return;
  history[replace ? 'replaceState' : 'pushState'](null, '', to);
  listeners.forEach((l) => l());
}
window.addEventListener('popstate', () => listeners.forEach((l) => l()));
export const useLocation = () => useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => location.pathname);
// <Link>: render <a href>, intercept onClick only when button===0 && !meta/ctrl/shift/alt && target!=='_blank'.
```
- `routes.ts` is pure: `parse('/app/notes/abc') -> { view: 'note', id: 'abc' }`, also `/app`, `/app/board`, `/app/decisions` and unknown paths (not-found state). It is unit tested.
- Unknown note id: show an error or empty state with a link back. Do not crash.
- **Focus on route change:** after commit (`useEffect` keyed on the path, skipped on first load), focus the view's `<h1 tabIndex={-1}>` and set `document.title`. React 19 hoists a `<title>` rendered in a component into `<head>` [CITED: react.dev/reference/react-dom/components/title]. Scroll the main pane to the top on push and leave it alone on pop.
- Vite dev and `vite preview` already serve index.html for deep links (default `appType: 'spa'`). Amplify needs a rewrite rule (Phase 4).
- `main.tsx` should `lazy()`-import Landing and Workspace so `/app` never downloads landing code. This matters for D-19 once Phase 3 adds GSAP/WebGL.

### Pattern 6: Shared normalization and dedupe-on-add (D-04, D-08)
- Move `stem()` and the fold/split logic from `src/engine/extract.ts` (currently private) into a new zero-import `src/engine/normalize.ts`. Have `extract.ts` import it (behaviour identical, existing tests guard it), and have `search/tokenize.ts` and `review.ts` import it.
- Never import `src/engine/extract.ts` or `classifier.ts` from main-thread code. `extract.ts` pulls in the classifier weights, and the Phase 1 build check confirmed the weights stay only in the worker chunk.
- `normalizeTitle(t) = tokens(t).filter(notStop).map(stem).join(' ')`, and `taskKey = sourceNoteId + '\u0000' + normalizeTitle(title)`. On "Add N tasks", skip any action whose key matches an existing task from that note. Show those actions as "Already on board" and disable them in review.

### Pattern 7: Import validation (D-02)
Check `file.size > 2 * 1024 * 1024` BEFORE reading. Check the extension against `.txt .vtt .srt .md` (MIME types are unreliable: .vtt is often empty or `text/vtt`, .srt is often empty). Then `await file.text()` and reject an empty `trim()`. Title = filename without extension, max 120 chars. A drop zone over the whole notes view needs a `dragenter`/`dragleave` counter (child elements fire leave events), checks `e.dataTransfer.types.includes('Files')`, and calls `preventDefault` on `dragover`. Multiple files: import each, or reject with a message (UI-spec decides).

### Anti-Patterns to Avoid
- **Importing transformers anywhere but the speech worker:** `import('@huggingface/transformers')` in a component would put about 160 KB gz into a main-thread chunk. The worker chunk alone is 551 KB raw / 160 KB gz [VERIFIED: scratch build].
- **Web Speech API:** rejected by D-03.
- **Chunked Whisper without `return_timestamps: true`:** in testing this lost "pricing deck by Friday ... Marco should book the venue" at a chunk seam [VERIFIED: local run].
- **Per-frame React state for the level meter or the drag ghost:** write to refs and styles in rAF.
- **Running extraction across all notes to build the Decisions view:** persist per-note decisions when extracting and invalidate them by `bodyHash`.
- **Whole-string NFKD for highlight offsets:** offsets drift on accented text.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Speech recognition | any custom ASR | transformers.js + Whisper (locked D-03) | obviously |
| Model download + caching | own fetch/Cache code | transformers.js built-in Cache API (`transformers-cache`), `progress_total`, `ModelRegistry.is_pipeline_cached` / `clear_pipeline_cache` | handles redirects to the xet CDN, partial files, per-file progress [VERIFIED: source] |
| Audio resampling | JS linear interpolation | `OfflineAudioContext` at 16 kHz | proper anti-aliasing, native speed |
| Audio decoding | codec parsing | `decodeAudioData` | webm/opus and mp4/aac differ across browsers |
| Focus trap / Esc / inert background | custom trap | native `<dialog>.showModal()` | the top layer plus inert outside content come for free [ASSUMED: focus restore on close is implemented in current Chrome/Safari/Firefox; verify manually] |
| Long-form chunk stitching | manual window merge | pipeline `chunk_length_s` + `stride_length_s` + `return_timestamps` | the token-level overlap merge lives in `_decode_asr` |

What we DO hand-roll by decision: BM25 index (D-08 "no search library"), router (D-11), DnD (recommended above), the `cn` helper.

## Runtime State Inventory

Partial migration (localStorage v1 to v2), so it is included:

| Category | Items Found | Action Required |
|----------|-------------|-----------------|
| Stored data | `localStorage['deskmind:workspace:v1']` in every browser that has opened /app (prototype). Shape: `{teamName, members, notes[{id,title,body,createdAt}], tasks[{id,title,status,assignee,due,priority,sourceNoteId,position}]}` | Data migration: `migrate()` on load, v1 key removed after v2 write succeeds |
| Live service config | None. No backend is used in Phase 2 (verified: no `aws-amplify` import in src) | none |
| OS-registered state | None | none |
| Secrets/env vars | None | none |
| Build artifacts / caches | Browser Cache API `transformers-cache` will hold about 41 MB of model files once recording is used. Also `dist/` from Phase 1 | Provide a "Remove speech model" action via `ModelRegistry.clear_pipeline_cache` (optional nicety); none required |

## Common Pitfalls

### Pitfall 1: Phase 1 test blocks the Whisper dependency
**What goes wrong:** `src/engine/no-network.test.ts` → `FORBIDDEN_DEPS` includes `/^@huggingface\/transformers$/` and `/^onnxruntime/`. As soon as the dep is added, `npm test` fails.
**How to avoid:** in the same plan that installs it, change the test to (a) keep forbidding ML deps from being imported by `src/engine/**` (already enforced by the relative-imports-only rule) and (b) allowlist `@huggingface/transformers` in package.json with a comment that it is only for the speech worker. Add a new test asserting that no file outside `src/speech/` imports `@huggingface/transformers`. The README must say clearly that Whisper is a third-party open-weight model used only for speech-to-text, while extraction remains our own engine.
**Warning signs:** red `npm test` right after `npm install`.

### Pitfall 2: Hidden CDN request for the ONNX runtime
**What goes wrong:** the default `wasmPaths` points to `https://cdn.jsdelivr.net/npm/onnxruntime-web@<ver>/dist/ort-wasm-simd-threaded.asyncify.{mjs,wasm}`, about 27 MB from a third party [VERIFIED: transformers.web.js line ~8737].
**How to avoid:** use the `?url` imports shown in Pattern 1. The verified production preview made only huggingface.co requests. The wasm is emitted as a 26.9 MB asset (6.7 MB gzip, 3.9 MB brotli). The default selects the non-asyncify build only for Safari < 26 without WebGPU. If you want to support that case, also emit `ort-wasm-simd-threaded.{mjs,wasm}` and choose at runtime.
**Warning signs:** a jsdelivr row in the Network tab.

### Pitfall 3: Whisper hallucinates on silence
**What goes wrong:** one second of silence produced the text "you" [VERIFIED: local run]. Whisper also emits "Thank you." on near-silent audio [ASSUMED: commonly reported].
**How to avoid:** track peak RMS while recording. If the recording is under about 1 s, or the RMS never crossed a threshold (for example 0.01), show "No speech detected" instead of creating a note. After transcription, treat outputs of 3 words or fewer from audio longer than 10 s as suspicious.

### Pitfall 4: Recorded transcripts have no speakers
**What goes wrong:** Whisper does not diarize. The engine sees `plain` format, so "I'll fix it" gets `owner: null` (verified: running the engine on the tiny.en transcript gave correct owners for named requests like "Marco should...", "Amara, can you...", and null for first-person commitments).
**How to avoid:** this is expected. The review step (D-04) is where owners get filled in. Copy should set that expectation. The demo script should use named phrasing.

### Pitfall 5: Board positions lose precision
**What goes wrong:** repeated midpoint insertion between the same two cards halves the gap each time, and floats collapse after about 50 moves.
**How to avoid:** `renormalize()` the column to 1..n when a gap falls below 1e-6, in the same `set()` call.

### Pitfall 6: Aceternity components drag in heavy deps or Next-isms
**What goes wrong:** `card-spotlight` lists `canvas-reveal-effect` as a registry dependency, which imports `three` and `@react-three/fiber`. All components import `cn` from `@/lib/utils` (no alias exists here) and start with `"use client"` [VERIFIED: registry JSON fetched from ui.aceternity.com/registry/*.json].
**How to avoid:** copy only the radial-gradient spotlight part (`useMotionValue` + `useMotionTemplate`) and drop the canvas effect. Replace `@/lib/utils` with `../../lib/cn.ts`. Remove `"use client"` (harmless but noise). `placeholders-and-vanish-input` uses a 2D canvas at 800x800 for the vanish effect. Gate it behind `useReducedMotion()` and keep the real input accessible (label, `aria-controls` listbox).

### Pitfall 7: Model download failure and stale state
**What goes wrong:** a failed pipeline promise stays cached, so retry never re-fetches.
**How to avoid:** reset the memoized promise on rejection (shown in Pattern 1). Use a worker timeout and terminate on hang, mirroring `engine/client.ts`. Offline before first download leads to a "Connect to download the 41 MB speech model once" state.

### Pitfall 8: Memory on long recordings
16 kHz mono Float32 is 3.84 MB per minute, and the decoded native-rate buffer is held briefly as well (48 kHz is about 11.5 MB per minute). Cap recording at 30 minutes, with a visible countdown from minute 25 [ASSUMED: limit choice].

### Pitfall 9: Safari specifics
MediaRecorder in Safari produces `audio/mp4`. WebGPU is enabled in Safari 26. Safari may evict Cache API storage for sites without user interaction for 7 days (ITP), which forces a re-download [ASSUMED: not verified in this session]. Keep WASM as the single path so Safari and Firefox behave like Chrome. Safari was not tested here (no automation); a manual check is required.

### Pitfall 10: Autosave vs extraction spans
Highlight and decision spans are offsets into the body at extraction time. After an edit they drift. Store `bodyHash` with the extraction. If the hash differs, show the highlights as stale (or hide them) and, for jump-to-decision, fall back to `body.indexOf(decision.text)`. Jump: `textarea.focus(); textarea.setSelectionRange(s, e)`, then scroll using the mirror `<mark>`'s `offsetTop`.

## Code Examples

### Quota-safe write
```ts
// src/lib/persist.ts (browser adapter part)
export function isQuotaError(e: unknown): boolean {
  return e instanceof DOMException &&
    (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED' || e.code === 22 || e.code === 1014);
}
export function safeSet(key: string, value: string): 'ok' | 'quota' | 'blocked' {
  try { localStorage.setItem(key, value); return 'ok'; }
  catch (e) { return isQuotaError(e) ? 'quota' : 'blocked'; }
}
```

### BM25 scoring core
```ts
// Source: Robertson & Zaragoza BM25; Lucene idf form. Prototype timed in scratch/scripts/bm25.mjs
const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
const score = idf * (tf * (k1 + 1)) / (tf + k1 * (1 - b + b * (docLen / avgLen)));
```

### Cache check before showing "Download 41 MB"
```ts
import { ModelRegistry } from '@huggingface/transformers'; // inside the worker only
const cached = await ModelRegistry.is_pipeline_cached('automatic-speech-recognition', MODEL, { revision: REVISION, dtype: 'q8' });
```
[VERIFIED: `is_pipeline_cached(task, modelId, options)` exported in 4.3.2; whether it honours `revision`/`dtype` in options needs a test run]

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| `@xenova/transformers` v2 | `@huggingface/transformers` v3 (Oct 2024) then v4 (Mar 2026, now 4.3.2) | 2024 to 2026 | Use v4 APIs: `progress_total`, `ModelRegistry`, `env.useWasmCache` |
| `Xenova/whisper-tiny.en` | `onnx-community/whisper-tiny.en` (updated 2026-11-10) | 2024+ | Same model, newer ONNX exports with dtype-suffixed files |
| `aria-grabbed` DnD | live-region announcements + instructions | ARIA 1.1 | do not use grabbed/dropeffect |
| framer-motion | `motion/react` | 2024 | already in use |

**Deprecated/outdated:** v3 docs that set `env.backends.onnx.wasm.wasmPaths` to a jsdelivr string. The `{ wasm, mjs }` object form is what v4 checks [VERIFIED: source].

## Aceternity UI: licensing and dependencies

- **License:** Aceternity's own licence page describes the Pro/marketplace licence. It allows unlimited end products but forbids redistributing "the Item ... or its source files". Aceternity's pricing and home pages say the free components are free to copy and paste for any project. An MIT claim for the free tier appears only on third-party sites [CITED: ui.aceternity.com/licence, ui.aceternity.com/pricing; LOW for MIT]. Since our repo is public and MIT, use ONLY free components, rewrite them substantially (D-13 already requires restyling), and credit Aceternity in README/THIRD_PARTY_NOTICES. Flag this for the user.
- **Dependencies:** the candidate pieces need only `motion` (already installed) and `cn`. The `tabs` registry entry lists `@radix-ui/react-tabs` as a dep, but its file imports only `motion` and `react`, so do not install radix [VERIFIED: registry JSON]. Tailwind v4 is supported by Aceternity's docs [CITED: ui.aceternity.com/docs/install-tailwindcss]. No React 19 problems are expected: plain hooks + motion [ASSUMED].
- **Good fits:** spotlight hover via a motion template radial gradient (no canvas), animated tab indicator via `layoutId`, vanish placeholder input for the palette. Skip anything that uses three.js or a canvas loop running at idle.

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | Mid-range laptop transcribes about 2 to 3x slower than the M5 (60 to 100 s for 5 min) | Pattern 1 | UX copy and progress expectations; still functional |
| A2 | `streamer.end()` fires once per 30 s window in the chunked pipeline | Pattern 1 | Per-window progress wrong; fall back to time estimate |
| A3 | OfflineAudioContext resampling behaves the same in Safari/Firefox | Pattern 1 | Wrong-rate audio gives garbage text in those browsers |
| A4 | Safari/Firefox localStorage quota is about 5 MB and Firefox throws `NS_ERROR_DOM_QUOTA_REACHED` | Pattern 4 | Quota guard misses; covered by the catch-all `blocked` branch |
| A5 | Native `<dialog>` restores focus on close in all target browsers | Don't Hand-Roll | Need a manual `returnFocus` (cheap to add anyway; recommended) |
| A6 | Safari ITP may evict the model cache after 7 days | Pitfall 9 | Re-download; acceptable |
| A7 | Aceternity free components may be redistributed inside an MIT repo | Aceternity | Licensing complaint; mitigated by rewriting and crediting |
| A8 | Per-note localStorage keys noticeably reduce autosave cost vs one blob | Pattern 4 | Minor; design still valid |
| A9 | 30 min recording cap | Pitfall 8 | Product choice; adjust freely |

## Open Questions (RESOLVED)

1. **Should WebGPU be offered when available?**
   - What we know: about 2.2x faster on M5, but a 120 MB download and a separate cache set. fp16 failed.
   - Recommendation: ship WASM q8 only in Phase 2. Revisit only if demo timing needs it.
   - RESOLVED: WASM q8 only in Phase 2 (no WebGPU path). Implemented in 02-04.
2. **Aceternity redistribution terms for free components**
   - Recommendation: ask the user or Aceternity. Meanwhile rewrite and credit.
   - RESOLVED: Aceternity patterns are re-authored (no verbatim copy) in src/components/ui/ and credited in THIRD_PARTY_NOTICES.md (02-01, 02-04).
3. **Amplify asset size and compression for a 26.9 MB wasm**
   - Not verifiable without AWS (Phase 4). If it is a problem, fall back to the jsdelivr default, which reveals no meeting content, and document it.
   - RESOLVED: Amplify hosting of the wasm is deferred to Phase 4 (deploy).
4. **Safari real-device behaviour** (MediaRecorder mp4 decode + WASM speed)
   - Needs a manual check on the user's Mac Safari. It cannot be automated here.
   - RESOLVED: Safari is a manual check during the orchestrator's browser pass (noted in 02-08 verification).

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Node | tests (native TS strip) | ✓ | 26.7.0 | - |
| npm | install | ✓ | 11.19.0 | - |
| Vite | build, worker, `?url` assets | ✓ | 8.4.4 | - |
| Google Chrome | manual + headless smoke checks | ✓ | 158 (headless reports WebGPU available) | - |
| Safari | manual Safari check | ✓ (app present) | not automated | manual only |
| Network to huggingface.co / us.aws.cdn.hf.co | first model download | ✓ | - | offline state in UI |
| Microphone | WS-09 manual test | not testable headless | - | synthetic WAV via a test-only "transcribe file" dev hook |

**Missing dependencies with no fallback:** none.
**Missing with fallback:** a real mic in automation; use WAV fixtures (macOS `say` + `afconvert -f WAVE -d LEI16@16000 -c 1`) to exercise the worker in headless Chrome.

## Validation Architecture

(`workflow.nyquist_validation` is false in config, but the orchestrator asked for this section.)

### Test Framework
| Property | Value |
|----------|-------|
| Framework | `node:test` + `node:assert/strict`, Node 26.7 native type stripping |
| Config file | none; `package.json` script `"test": "node --test \"src/**/*.test.ts\" \"scripts/**/*.test.ts\""` |
| Quick run command | `node --test src/lib/**/*.test.ts src/speech/*.test.ts src/app/*.test.ts` |
| Full suite command | `npm test && npx tsc -b && npx vite build && npm run lint` |

Constraint: node tests can only import pure `.ts` modules. No JSX, no `localStorage` or `window` at import time. Keep logic out of `.tsx` and out of `store.ts`'s browser adapter. Inject a `Storage`-like object into persist functions for tests.

### Phase Requirements → Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| WS-03 | v1→v2 migration, malformed input tolerated, quota error → `'quota'`, per-note keys written | unit | `node --test src/lib/persist.test.ts` | ❌ Wave 0 |
| WS-03 | debounce/flush logic (fake timers via `mock.timers`) | unit | `node --test src/lib/autosave.test.ts` | ❌ |
| WS-04 | rejects >2 MB, wrong ext, empty; title from filename; .vtt/.srt routed through `ingest` | unit | `node --test src/lib/importFile.test.ts` | ❌ |
| WS-05 | `normalizeTitle`, dedupe skips existing sourceNoteId+title, keeps others | unit | `node --test src/lib/review.test.ts` | ❌ |
| WS-05 | `engine/normalize.ts` extraction keeps engine behaviour | unit (existing) | `node --test src/engine/extract.test.ts` | ✅ |
| WS-06 | `keyMove` all arrows, clamping, cross-column index; `positionAt`; `renormalize` | unit | `node --test src/lib/board.test.ts` | ❌ |
| WS-06 | announcement strings ("position 2 of 5") | unit | same file | ❌ |
| WS-08 | add/update/remove keeps df/len/avgdl consistent; ranking order; prefix expansion; title boost; diacritic fold ("José" ↔ "jose") with correct highlight offsets; 2,000-doc perf < 500 ms build, < 10 ms query | unit + perf | `node --test src/lib/search/*.test.ts` | ❌ |
| WS-09 | window count math, silence gate, RMS | unit | `node --test src/speech/audio.test.ts` | ❌ |
| WS-09 | only `src/speech/` imports transformers; engine stays ML-free | static | `node --test src/engine/no-network.test.ts src/speech/boundary.test.ts` | ⚠ modify existing |
| WS-09 | worker transcribes WAV fixture in real browser, no jsdelivr request | smoke (manual or script) | `node scripts/smoke-speech.ts` (headless Chrome against `vite preview`, as done in this research) | ❌ optional |
| WS-10 | decisions grouping by note/date, stale-hash fallback to indexOf | unit | `node --test src/lib/decisions.test.ts` | ❌ |
| D-11 | `parse`/`format` routes incl. unknown paths | unit | `node --test src/app/routes.test.ts` | ❌ |
| D-19 | main entry chunk < 250 KB gzip and contains no `onnxruntime`/`transformers` strings; worker chunk separate | build check | `npx vite build && node --test scripts/bundle-budget.test.ts` (reads `dist/assets`) | ❌ |
| UI-04/UI-06 | states render, focus, contrast | manual | checklist in VERIFICATION (keyboard-only pass, VoiceOver pass, 375 px) | manual |

### Sampling Rate
- **Per task commit:** quick run command above.
- **Per plan:** full suite command.
- **Phase gate:** full suite green + bundle budget test + manual keyboard/VoiceOver/375 px pass + one real mic recording in Chrome and Safari.

### Wave 0 Gaps
- [ ] Update `src/engine/no-network.test.ts` (allowlist transformers in package.json) + new `src/speech/boundary.test.ts`
- [ ] `src/engine/normalize.ts` extracted from extract.ts (enables search + review tests)
- [ ] Test fixture: `src/lib/__fixtures__/workspace-v1.json` (copy of the current seed shape) for migration tests
- [ ] `scripts/bundle-budget.test.ts`. Note that `npm test` globs `scripts/**/*.test.ts`, so this test must skip with a message when `dist/` is absent, otherwise `npm test` fails on a clean checkout.

## Security Domain

### Applicable ASVS Categories
| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | no (Phase 4) | - |
| V3 Session Management | no | - |
| V4 Access Control | no (single local user) | - |
| V5 Input Validation | yes | validate imported files (size before read, ext, non-empty); validate every field from `localStorage` JSON in `migrate()`; cap note body length (engine already truncates at 1,000,000 chars) |
| V6 Cryptography | no (`bodyHash` can reuse `engine/hash.ts` hash32, non-security use) | - |
| V10 Malicious code / supply chain | yes | exact-pin `@huggingface/transformers@4.3.2`; pin model `revision` sha; self-host ORT wasm |
| V12 Files | yes | text-only import, no HTML rendering of file contents |
| V14 Configuration | yes | if a CSP is added later: `connect-src 'self' https://huggingface.co https://*.hf.co`, `worker-src 'self' blob:`, `script-src 'self' 'wasm-unsafe-eval'` [ASSUMED: ORT needs wasm-unsafe-eval] |

### Known Threat Patterns
| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| XSS via note/transcript text in highlights or search snippets | Tampering | React text nodes and `<mark>` elements only; keep the Phase 1 rule that `grep dangerouslySetInnerHTML src` is empty |
| Audio exfiltration / persistence | Information disclosure | audio held only in memory, transferred to the worker, buffers dropped after transcription; no `fetch` in `src/speech/` except what the library does for model files; static test |
| Tampered localStorage (prototype pollution, huge values) | Tampering / DoS | parse → validate → rebuild plain objects; ignore `__proto__` keys; drop oversize records |
| Model swap via mutable `main` revision | Tampering | `revision: <sha>` |
| Huge import file freezing UI | DoS | 2 MB cap checked before `file.text()`; extraction runs in the worker |

## Sources

### Primary (HIGH confidence)
- Local measurements, 2026-12-18: transformers.js 4.3.2 source (`dist/transformers.web.js`: wasmPaths default, `_call_whisper`, `WhisperTextStreamer`, `DefaultProgressCallback`, `ModelRegistry`), Node and headless Chrome benchmarks, Vite 8.4.4 production build and preview network check, Chrome localStorage quota probe, BM25 prototype timing, engine run on a Whisper transcript
- npm registry: @huggingface/transformers 4.3.2, onnxruntime-web 1.31.1 (transformers pins 1.31.0-dev.20260914), @dnd-kit/core 6.3.1, @dnd-kit/sortable 10.0.0, @dnd-kit/react 0.5.4, motion 15.0.3, clsx 2.1.1, tailwind-merge 3.7.3
- https://huggingface.co/api/models/onnx-community/whisper-tiny.en (sha, license apache-2.0)
- https://huggingface.co/onnx-community/whisper-tiny.en/tree/main/onnx and /whisper-base/tree/main/onnx (file sizes)
- https://ui.aceternity.com/registry/{placeholders-and-vanish-input,card-spotlight,tabs}.json (deps)

### Secondary (MEDIUM confidence)
- https://huggingface.co/blog/transformersjs-v4 (v4 changes, useWasmCache, ModelRegistry)
- https://huggingface.co/docs/transformers.js/index (device/dtype defaults)
- https://ui.aceternity.com/licence, https://ui.aceternity.com/pricing, https://ui.aceternity.com/docs/install-tailwindcss
- https://docs.dndkit.com (keyboard sensor defaults, announcements)
- https://react.dev/reference/react-dom/components/title

### Tertiary (LOW confidence)
- Third-party claims that Aceternity free components are MIT (tinystartups.com)
- Secondary blogs on v4 Whisper WebGPU speedups (not relied on; own measurements used)

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH. Versions come from the registry and behaviour was measured locally.
- Whisper architecture: HIGH for load, cache, chunking and self-hosting (all run). MEDIUM for streamer progress and cross-browser audio decode.
- Search/persistence/routing: HIGH. These use standard algorithms and browser APIs, prototyped and measured.
- DnD: MEDIUM. The pattern is well known, but the hand-rolled touch behaviour needs a manual device test.
- Aceternity licensing: LOW to MEDIUM.

**Research date:** 2026-12-18
**Valid until:** 2027-01-17 (transformers.js moves fast; re-check if the version is bumped)
