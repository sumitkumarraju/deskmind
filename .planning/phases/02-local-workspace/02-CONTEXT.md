# Phase 2: Local Workspace - Context

**Gathered:** 2026-12-18
**Status:** Ready for planning
**Source:** Orchestrator, from user decisions in conversation (YOLO mode)

<domain>
## Phase Boundary

Turn the existing prototype workspace (`/app`: Workspace.tsx, NotesView.tsx, BoardView.tsx) into a production-quality local product built on the Phase 1 engine (`src/engine/client.ts` → `extract()` in a Web Worker). Everything runs in the browser; persistence stays local. No AWS, auth or sync (Phase 4). No landing page work (Phase 3).

</domain>

<decisions>
## Implementation Decisions

### Product (locked)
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

### Design (locked)
- D-12 One design system on the existing oklch tokens in `src/index.css` (burnt-orange accent, Geist + Geist Mono, light/dark via prefers-color-scheme). Professional, calm, dense-but-airy productivity app feel (Linear/Things-level polish), not a template. No purple AI gradients, no em-dashes in copy, no emoji.
- D-13 Aceternity UI (ui.aceternity.com) patterns are allowed as source inspiration, copied into `src/components/ui/` and restyled to our tokens (UI-04). Use only where they serve the product (e.g. subtle spotlight card hover, animated tabs, placeholder-vanishing input for the command palette). No 21st.dev (MCP not authenticated).
- D-14 Motion: `motion/react` with ease-out `cubic-bezier(0.23,1,0.32,1)`, UI transitions 150-250 ms, `MotionConfig reducedMotion="user"`, press scale 0.97, no animation on keyboard-repeated actions (palette open, arrow moves). GSAP is reserved for the landing page (Phase 3).
- D-15 Typing effect (user request): when extraction results arrive, action titles and decisions type in (fast, ~12 ms/char, capped ~400 ms per item, staggered ~60 ms) instead of highlight-only reveal; skipped under reduced motion and on re-render of existing items.
- D-16 Responsive: works at 375 px (sidebar becomes bottom/top nav, results panel stacks), no horizontal scroll; 60 fps interactions.
- D-17 Accessibility: WCAG AA contrast both themes, visible focus, labelled controls, dialogs trap focus and restore it.

### Quality (locked)
- D-18 Every new module has tests (node --test for pure logic: search index, store migration, keyboard move logic, dedupe-on-add). `npm test`, `npx tsc -b`, `npx vite build`, `npm run lint` pass after every plan.
- D-19 Bundle: Whisper/transformers code and model load lazily only when recording starts; initial `/app` JS stays under ~250 KB gzip excluding the engine worker.

### Claude's Discretion
- Component breakdown, file layout under `src/app` and `src/components`, exact Aceternity pieces chosen.
- Whisper model size (tiny vs base) after measuring speed/accuracy on this machine.

</decisions>

<canonical_refs>
## Canonical References

- `.planning/PROJECT.md`, `.planning/REQUIREMENTS.md` (WS-03..06, WS-08..10, UI-04, UI-06)
- `.planning/phases/01-extraction-engine/01-06-SUMMARY.md` — engine client API, MeetingResult shape
- `src/engine/client.ts`, `src/engine/types.ts` — extraction API
- `src/lib/store.ts` — current store and Task/Note shapes
- `src/app/Workspace.tsx`, `src/app/NotesView.tsx`, `src/app/BoardView.tsx`, `src/components/*` — current prototype to rebuild
- `src/index.css` — design tokens

</canonical_refs>

<specifics>
## Specific Ideas

- User wants "awwwards-level", smooth, lag-free, not AI-looking, with good gradient and font, typing effect instead of highlight-only.
- Judges score craft and usefulness (25% each); the demo video will show: record or import → extract with typing → review/edit → board → search.

</specifics>

<deferred>
## Deferred Ideas

- Teams, auth, live sync (Phase 4)
- Landing WebGL/GSAP (Phase 3)
- Local LLM summaries / Ask (v2)

</deferred>

---

*Phase: 02-local-workspace*
*Context gathered: 2026-12-18 via orchestrator in YOLO mode*
