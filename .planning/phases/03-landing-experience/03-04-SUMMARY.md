---
phase: 03-landing-experience
plan: 04
subsystem: landing
tags: [macbook-scroll, tutorial-ad, signature, try-it, three.js, lighthouse, a11y]
requires: [src/engine/client.ts, src/engine/incremental.ts, src/lib/commitments.ts, src/landing/Glass.tsx, src/landing/Intro.tsx]
provides: [src/landing/MacbookScroll.tsx, src/landing/StoryScreens.tsx, src/landing/TutorialAd.tsx, src/landing/Signature.tsx, src/landing/HeroDemo.tsx, src/landing/HeroBackdrop.tsx, src/components/ui/macbook-scroll.tsx, src/components/ui/background-cubes-grid.tsx]
affects: [landing page, THIRD_PARTY_NOTICES.md, package.json, .glass opacity]
tech-stack:
  added: [three, "@types/three", "@tabler/icons-react", lucide-react, clsx, tailwind-merge]
  patterns: ["Deferred: IntersectionObserver placeholder that carries the section id, then React.lazy chunk", "WebGL backdrop loaded only after the first user interaction", "one rAF clock with 50 ms React ticks for the scripted ad"]
key-files:
  created: [src/landing/MacbookScroll.tsx, src/landing/StoryScreens.tsx, src/landing/demoData.ts, src/landing/TypedCard.tsx, src/landing/TutorialAd.tsx, src/landing/Signature.tsx, src/landing/HeroBackdrop.tsx, src/components/ui/macbook-scroll.tsx, src/components/ui/background-cubes-grid.tsx, src/lib/utils.ts]
  modified: [src/landing/Landing.tsx, src/landing/HeroDemo.tsx, src/landing/Intro.tsx, src/landing/ScrollWords.tsx, src/index.css, THIRD_PARTY_NOTICES.md, package.json, package-lock.json]
decisions:
  - "User change request: Aceternity MacBook Scroll and Background Cubes Grid are used as published (minimal edits) instead of a re-authored laptop"
  - "three.js loads only after the first pointer, touch, key, wheel or scroll event plus an idle slot; reduced motion and no-WebGL keep the canvas gradient"
  - "Deferred placeholders carry the section ids so #how, #features and #try anchors work before their chunks load"
  - "ScrollWords lights words from --muted to --ink (not opacity) so unlit words pass AA"
metrics:
  duration: ~95min
  completed: 2026-12-19
  tasks: 3
  files: 18
---

# Phase 3 Plan 04: Landing story, tutorial ad, signature features, try-it Summary

The landing now runs the full L-06 story: cubes intro, statement, the Aceternity MacBook Scroll with our capture, extract and board screens on the lid, a 31 s product ad built on real engine output, signature features (live capture, commitment memory, a live "network: 0 requests" counter), a try-it demo and the closing CTA. Mobile Lighthouse is 96 for performance and 100 for accessibility.

## Tasks

| Task | Name | Commit |
|------|------|--------|
| 1 | MacBook scroll how-it-works with clickable steps | 11bd58c |
| 2 | Tutorial ad + signature features | e23bf54 |
| CR | User change request: Aceternity MacBook Scroll + Background Cubes Grid | 98b5339 |
| 3 | Try-it, CTA/footer, lazy sections, Lighthouse/a11y pass | d3002eb |

## What was built

- **How it works:** Aceternity MacBook Scroll with `<StoryScreens step>` on the lid. Capture shows the record button, level bars and transcript. Extract shows highlighted spans and 3 typed TaskCards, with a "Check" flag under 60%. Board shows 3 columns. The step comes from scroll progress (<0.25, <0.55, then board). A sticky glass tablist sits outside the laptop, with click, arrow keys, Home and End, and it scrolls to each step.
- **TutorialAd:** 5 scenes over 31 s on one rAF clock that pauses off-screen and in hidden tabs. Task data comes from `extract(SCRIPT)` in the worker, and the ad holds on scene 1 until that resolves. Cards move from the live list to review to the board through shared layoutIds. The last scene shows the "Slipped twice" chip and "0 network requests". Controls are play/pause, replay and 5 scene dots (44 px), and Space toggles playback on the focused player. Captions have `aria-live="off"` plus an sr-only list. Under reduced motion it shows scene 3 static with Play.
- **Signature:** (a) 5-word slices every 1.6 s go through appendSlice, then extract of finished sentences only, then mergeLive. It runs only in view and restarts after 4 s. Reduced motion shows one finalizeLive pass. (b) buildThreads and openPromisesByPerson run on a 3-meeting fixture with dates relative to today. (c) A count of cross-origin resource-timing entries since mount.
- **Try it (#try):** 3 samples are typed into the textarea, which is editable (20,000-char cap and counter). Ctrl/Cmd+Enter runs the real extract. The result line reads "{n} tasks in {ms} ms, on this device", typed cards show confidence and the Check flag, and there is an error state. Input is rendered only as text; an `<img onerror>` test rendered 0 img nodes.
- **Perf/a11y:** the laptop, ad, signature and try-it sections each load via Deferred + React.lazy. The landing root has overflow-x clip (measured 375 px wide at 375 px). Nav targets are 44 px. Glass surface opacity went from 62% to 78%: the worst case, muted nav text over orange cubes, was about 3.9:1 at 62% and is about 5.3:1 at 78%.

## Bundle (gzip)

- Initial landing JS: index 70.6 + shared Logo chunk 35.9 + Landing 9.7 = **116 KB**.
- Lazy chunks: MacbookScroll 7.2, TutorialAd 7.2, Signature 3.5 (+ commitments 3.2), HeroDemo 2.8, background-cubes-grid (three.js) 140.0 KB, loaded only after the first interaction.
- /app budget: 162.5 KB of 250 KB passes. three.js is only in `background-cubes-grid-*.js`; it is not in the Landing or Workspace dependency graphs (checked in the manifest).

## Lighthouse (lighthouse@12, `vite preview` on 5181, then stopped)

| Run | Performance | Accessibility | Best practices | LCP | TBT | CLS |
|-----|-------------|---------------|----------------|-----|-----|-----|
| Mobile | 96 | 100 | 100 | 2.4 s | 30 ms | 0.06 |
| Desktop | 100 | 100 | 100 | 0.5 s | 0 ms | 0.028 |

The first mobile run scored 80, with TBT 520 ms from the eager laptop render and three.js loading at idle. Deferring the laptop and gating three.js on interaction fixed it.

## Verification

- npx tsc -b, npm run lint (no errors; one warning, set-state-in-effect, in the verbatim Aceternity file), npm test 412/412, npx vite build, bundle budget.
- Headless Chrome on 5180 in dark, light and reduced motion, at 1280 px and 375 px. The cubes load (perspective in dark, isometric in light) and are absent under reduced motion. All section ids exist and tab arrow keys move the selection. No console errors; the only message is motion's reduced-motion notice.

## Deviations from Plan

1. **[User change request] Aceternity components used as published.** At the user's request (relayed by the coordinator), the re-authored laptop from Task 1 was replaced with the published MacBook Scroll, and the Background Cubes Grid became the intro backdrop. Six dependencies were added, all approved by the user. Changes to the source files:
   - macbook-scroll.tsx:
     - `cn` import path, now pointing at the new src/lib/utils.ts.
     - An optional `children` prop on MacbookScroll and Lid, rendered instead of the `<img>`. `src` is kept.
     - The Deskmind Mark replaces AceternityLogo, and the unused AceternityLogo component was removed.
     - The unused `useMemo` import was removed, because `tsc -b` (noUnusedLocals) failed on it.
     - `"use client"` is kept, since lint accepts it.
   - background-cubes-grid.tsx: only the `cn` import path changed.
   - Around the components, with the sources untouched:
     - A sticky step bar sits above the laptop.
     - A 56rem spacer at md and up stops the lid, which keeps translating down, from overlapping the next section.
     - A radial `--bg` scrim behind the intro text keeps AA contrast over bright crests.
     - The cubes unmount when the intro is out of view, because the source renders every frame.
     - The cubes load only after the first interaction.
   - Source behaviour kept as published: the laptop is shown at 35% scale on mobile (the screen text is small there, and the sticky caption carries the step), and there is no reduced-motion handling in the scroll transforms.
2. **[Rule 2 - a11y] ScrollWords contrast** (plan 02 component, landing a11y pass): unlit words used opacity 0.18 and failed axe color-contrast. They now mix from --muted to --ink.
3. **[Rule 2 - a11y] Glass opacity 62% to 78%**, as the plan asked whenever text on glass falls under 4.5:1.
4. **Section ids on Deferred placeholders**: `#features` and `#try` are on the placeholders until the chunks mount. The components also carry the ids, so there is never a duplicate.
5. **Ad script line "Maybe look at the pricing page copy too."** was picked because the engine scores it under 60% (2%), so the Check flag comes from real output. An earlier phrasing scored 62% in context.

## Known Stubs

None. StoryScreens and the commitment fixture use static demo data by design. The ad, live capture and try-it use the real engine.

## Self-Check: PASSED
