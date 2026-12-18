# Phase 3: Landing Experience + Signature Features - Context

**Gathered:** 2026-12-18
**Status:** Ready for planning
**Source:** User request in conversation (YOLO mode, coarse). User goal: win the hackathon. Judges must understand the product in seconds, and both product and algorithm must feel unique, not a clone of existing meeting-notes tools. User is low on budget: keep plans few and lean.

<domain>
## Phase Boundary

1. Rebuild the landing page (`/`) as an award-level, interactive product story that explains how Deskmind works.
2. Add two signature engine + UI features so the product is clearly unique, built together so UI and algorithm match:
   - Live capture: tasks and decisions appear while people speak.
   - Commitment memory: cross-meeting tracking of promises (repeated, slipped, done).
3. A real brand mark (logo symbol) for Deskmind.

No AWS, auth or sync (Phase 4). Keep Phase 2 design tokens (`src/index.css`), Geist fonts, burnt-orange accent, light/dark.
</domain>

<decisions>
## Implementation Decisions

### Landing (locked, from user)
- L-01 Intro: on first load a big single intro word/line ("Deskmind" then a short claim) enters with a zoom effect (scale from large + blur to sharp), then zooms out and scrolls away as the user scrolls (scroll-linked scale/opacity). Content sections render/reveal progressively as they enter the viewport.
- L-02 How it works, interactive: a MacBook-screen section (Aceternity "MacBook Scroll" pattern, ui.aceternity.com/components/macbook-scroll, re-authored with `motion/react`, no verbatim copy, credited in THIRD_PARTY_NOTICES.md). As the user scrolls, the laptop lid opens and the screen shows the real workspace story in 3 steps: capture (record/paste) -> extract (tasks type in with owners, dates, confidence) -> board. Steps are clickable too (not only scroll), so judges can drive it.
- L-03 Short tutorial "ad": a 20-40 s self-playing, muted, looping in-page product demo (scripted animation of real UI components inside a device/window frame, driven by the REAL engine via `src/engine/client.ts`), with play/pause and replay controls and captions. Not a heavy video file. Respect prefers-reduced-motion (show static steps with a play button).
- L-04 Live demo: a "try it" panel where the visitor pastes or picks a sample transcript and sees the real engine extract in the browser (existing HeroDemo engine path; typing effect per UI-02).
- L-05 Visual language: liquid-glass surfaces (translucent panels with backdrop blur, subtle specular edge highlight, used on nav and floating cards only, not huge areas), smooth motion (motion/react; GSAP allowed only on the landing if clearly better for pinned scroll), 60 fps, reduced-motion fallbacks. Premium, not template-like; no purple AI gradients, no emoji, no em-dashes in copy. Aceternity patterns allowed (MacBook Scroll, Text Generate/Typewriter, Spotlight, Container Scroll, Sticky Scroll Reveal, Flip Words) re-authored to our tokens. No 21st.dev.
- L-06 Sections, in order: nav (logo, glass) -> intro zoom -> problem one-liner -> MacBook scroll "how it works" -> tutorial ad -> signature features (live capture, commitment memory, on-device privacy with a "network: 0 requests" proof) -> try-it live demo -> CTA "Open the workspace" -> footer.
- L-07 Fully responsive (375 px up), Lighthouse performance >= 90 on landing, WCAG AA both themes, landing code lazy-split from /app.
- L-08 Hero background: a live gradient that reacts to the pointer and theme (UI-01); WebGL optional, a CSS/canvas gradient is acceptable if it hits 60 fps and Lighthouse >= 90.

### Brand (locked)
- B-01 Original Deskmind symbol as inline SVG component (`src/components/Logo.tsx`): an abstract mark (not the letter D in a circle), works at 16 px favicon and large, single accent color plus ink, light/dark. Also used as favicon (`public/favicon.svg`) and in the app sidebar.

### Signature feature: Live capture (locked)
- S-01 During recording, audio is transcribed in rolling windows (about every 5-10 s of speech, using the existing on-device Whisper worker in `src/speech/`), and each new transcript slice is fed to the engine incrementally. Tasks/decisions appear live in the record dialog (typing effect) while the meeting is still going. Final pass on stop reconciles (dedupe by normalized title, keep best confidence). Works fully on device; no Web Speech API, no third-party AI.
- S-02 Engine: add an incremental API (e.g. `extractIncremental(prevState, newText)`) that re-segments only the tail (handles a sentence split across slices) and returns stable action ids so the UI does not flicker. Pure and node-tested.

### Signature feature: Commitment memory (locked)
- S-03 Across notes, link tasks that are the same commitment (same owner + similar normalized title, using `src/engine/normalize.ts` token overlap) into a "commitment thread". Detect: repeated (mentioned again in a later meeting), slipped (due date passed or pushed later), done.
- S-04 UI: in review, a chip "Mentioned before · {date}" / "Slipped twice"; on the board, a small history indicator on the card; a "Commitments" insight on the decisions view or a small panel listing people's open promises and slip counts. Pure logic in `src/lib/commitments.ts` with node tests.

### Quality (locked)
- Q-01 `npm test`, `npx tsc -b`, `npx vite build`, `npm run lint` pass after each plan; bundle budget for /app stays under 250 KB gzip; landing chunk separate.
- Q-02 No push, no GitHub repo. Commits local only.

### Claude's Discretion
- Exact copy, section visuals, whether GSAP is needed, demo script content, logo geometry.
</decisions>

<canonical_refs>
- `.planning/phases/02-local-workspace/02-UI-SPEC.md` (tokens, motion, copy rules)
- `.planning/phases/02-local-workspace/02-0*-SUMMARY.md` (what exists)
- `src/landing/*`, `src/components/Logo.tsx`, `src/engine/client.ts`, `src/engine/extract.ts`, `src/engine/normalize.ts`, `src/speech/*`, `src/app/RecordDialog.tsx`
</canonical_refs>

<deferred>
- Speaker diarization; teams/sync (Phase 4).
</deferred>
