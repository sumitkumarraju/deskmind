---
phase: 03-landing-experience
plan: 02
subsystem: landing, brand
tags: [logo, favicon, glass, canvas, motion, intro]
requires: []
provides: [Mark, Logo, Glass, HeroGradient, Intro]
affects: [src/app/Workspace.tsx sidebar logo, landing top of page]
tech-stack:
  added: []
  patterns: [".glass in @layer components so Tailwind utilities override it", "canvas 2D half-res gradient paused by IntersectionObserver + visibilitychange"]
key-files:
  created: [src/landing/Glass.tsx, src/landing/HeroGradient.tsx, src/landing/Intro.tsx]
  modified: [src/components/Logo.tsx, public/favicon.svg, src/app/Workspace.tsx, src/index.css, src/landing/Landing.tsx]
decisions:
  - "Brand mark: open speech bubble (ink, currentColor) with an accent square dropped into its open side; 1 path + 1 rect"
  - ".glass lives in @layer components and sets no position, so fixed/rounded utilities win; Glass adds relative only when no position class is passed"
  - "HeroGradient skips the CSS blur(60px): radial gradients at half resolution are already soft, and a per-frame filter on a full-viewport canvas costs fps"
metrics:
  duration: 15min
  completed: 2026-12-19
---

# Phase 3 Plan 02: Brand mark, glass nav, zoom intro Summary

Original speech-bubble-plus-task mark used in nav, footer, sidebar and favicon; landing now opens with a blur-to-sharp "Deskmind" zoom over a pointer-following canvas gradient under a floating liquid-glass pill nav, and scrolling zooms it out.

## Tasks

| Task | Name | Commit |
|------|------|--------|
| 1 | Original mark + favicon + sidebar | 489fcd6 |
| 2 | Glass, HeroGradient, Intro, nav | 4a1dcb6 |

## Verification

- npx tsc -b, npm run lint (no landing warnings), npx vite build (Landing chunk separate, 14.0 KB gzip), npm test 412/412, bundle budget 155.3 KB gzip (/app).
- Headless Chrome against 127.0.0.1:5180: dark desktop, light desktop mid-scroll (wordmark scaled and fading, nav fixed and centered), 375 px reduced motion (static layout). No console errors.

## Deviations from Plan

**1. [Rule 1 - Bug] Glass utility overrode `fixed`**
- Found during Task 2 screenshot check: unlayered `.glass { position: relative }` beat Tailwind's layered `fixed`, so the nav scrolled away.
- Fix: moved `.glass` into `@layer components`, removed `position` from it; Glass.tsx adds `relative` only when no position class is given.

**2. [Rule 1 - Visual] Hard edge where the sticky intro ends**
- Added a bottom mask fade to the gradient wrapper in Intro.tsx.

**3. No CSS blur on the canvas** (see decisions): perf choice for 60 fps; gradients are already soft.

Note: the site has no `.dark` class today (theme is prefers-color-scheme only); the MutationObserver on `<html class>` is kept as the plan asked, for future theme toggles. Nav link `#try` points at a section plan 04 adds.

## Known Stubs

None. HeroDemo.tsx is no longer rendered on the landing; kept for the plan 04 try-it section.

## Self-Check: PASSED
