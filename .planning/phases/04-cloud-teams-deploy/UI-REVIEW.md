# Phase 4 — UI Review

**Audited:** 2026-12-19
**Baseline:** abstract 6-pillar standards plus the project constraints in CLAUDE.md (WCAG AA in light and dark, keyboard-operable, reduced motion). There is no UI-SPEC.md for this phase.
**Screenshots:** captured with headless Chrome (playwright-core, system Chrome) against the dev server on http://localhost:5180. 48 base captures (6 screens x 4 widths x 2 themes), about 100 scroll frames of the MacBook section, and interaction captures. They are in `.planning/ui-reviews/04-20261219-223056/`, which is gitignored.

**Fix verification (2026-12-19):** I fixed all 10 top issues, one commit each (`c0e9a46`..`e7ffa30`). Before and after captures of every fixed screen at 1440, 1024, 768 and 375, light and dark, are in `.planning/ui-reviews/fix-04/` (gitignored). After the fixes there is no horizontal scroll and no console errors on any of the captures. A per-frame MacBook wheel trace shows 0 backward jumps at all four widths. Gates: `npm test` (581/581 with the bundle budget at 195.6 KB gzip, limit 250), `npx tsc -b`, `npx vite build` and `npm run lint` (0 errors) all pass.

**Method:** For every screen, width and theme I checked `scrollWidth` against `clientWidth` (horizontal scroll), looked for elements past the right edge that no ancestor clips, looked for clipped leaf text (overflow hidden, no ellipsis), computed WCAG contrast for every visible text node (oklch converted through a canvas), tabbed 25 to 40 times and read the computed outline or box-shadow on each stop, and listened for console errors, page errors and failed requests. I then clicked Extract, Critical path, the owner filter, a task card, Drift, Search, Team, the "More" menu and the "How it works" step tabs, and scrolled the landing page in half-viewport steps.

**Clean results (no action needed):**
- No horizontal scroll on any of the 48 screen, width and theme combinations, nor at any landing scroll position.
- No WCAG AA contrast failures in light or dark on the landing, login, notes, board or decisions screens. The only flagged node is the transparent mirror layer in `HighlightEditor`, which is intentional.
- Every tab stop shows a visible focus ring (a 2px `--focus` outline). Dialogs trap focus, and Esc returns focus to the button that opened them.
- No dead buttons: Critical path, owner filters, Drift (`aria-expanded` goes from false to true), Search, the task drawer (`?task=` deep link, which Esc closes) and all three step tabs respond. GitHub and Google are disabled with a "Coming soon" label.
- No console errors on fresh loads of `/`, `/login` or `/app`. One run logged `createRoot() on a container that has already been passed to createRoot()` and `removeChild ... not a child` on notes-1440-dark. That came from a Vite HMR reload caused by the parallel sync edits, and it did not happen again on two clean reloads.

---

## Pillar Scores

| Pillar | Score | Key Finding |
|--------|-------|-------------|
| 1. Copywriting | 3/4 | Clear, specific copy, but the counts disagree (sidebar "Board 7" vs filter "All 8") and the sample data shows the same task twice |
| 2. Visuals | 2/4 | The MacBook section has real defects (lid loses its bezel, a black strip floats above it, the title slides under the sticky tabs), and the landing nav wraps at 768 |
| 3. Color | 4/4 | AA contrast passes everywhere in both themes, and the accent is used sparingly |
| 4. Typography | 3/4 | Review task titles are cut mid-word on phones; there are many arbitrary `text-[Npx]` sizes, but the scale is used consistently |
| 5. Spacing | 3/4 | The step caption butts against the section title, and Decisions rows have uneven gaps |
| 6. Experience Design | 3/4 | Content shows below the Review panel's sticky action bar, keyboard users skip three landing sections, and phones can scroll past step 2 |

**Overall: 18/24** (at audit time; all 10 top issues are fixed, see the Status line under each issue)

---

## Top 10 Issues (ranked by user impact)

### 1. Review panel: tasks show below the sticky "Select none / Add N tasks" bar (all widths)
- **Status:** FIXED in `c0e9a46`. `-bottom-4` on the bar (matches the scroller's `p-4`). Measured gap between the bar and the panel bottom: 16px before, 0px after, at 1440/1024/768/375 in both themes.
- **Where:** `/app/notes/:id` after Extract, at 1440, 1024, 768 and 375, light and dark. Screenshots: `ws-extract-375-light.png`, `ws-extract-768-light.png`, `team-1440-light.png`.
- **Selector/file:** `src/app/ReviewPanel.tsx:306` (`sticky bottom-0 -mx-4 -mb-4 ...`) inside the scroller at `src/app/NotesView.tsx:629` (`overflow-y-auto p-4`).
- **What happens:** Blink computes the sticky bottom edge inside the scroller's padding, so the bar stops 16px above the bottom of the panel. The next review card ("Look into the pricing page sometime", "Draft the onboarding email s…") shows in that 16px strip under the main CTA. This happens on the screen that matters most and looks like a layout bug.
- **Fix:** Change `bottom-0` to `-bottom-4` (equal to the scroller's `p-4`) at ReviewPanel.tsx:306. Alternatively, drop the bottom padding with `pb-0` on the scroller and keep `bottom-0`.

### 2. MacBook scroll: the open lid loses its bezel and a black bar floats above it (1440, 1024, 768)
- **Status:** FIXED in `9e7fff8`. Screen content and its backing sit at `inset-2`, so the bezel shows. The back lid fades out over progress 0.25 to 0.3, and 768-1023 opens to 1.3x. The sticky stage from 4259dae is unchanged: a per-frame wheel trace at 1440/1024/768/375 shows 0 backward screen jumps.
- **Where:** landing `#how`, from scroll progress of about 0.3 onward (Extract and Board steps). Screenshots: `how-1440-light-07.png`, `how-1440-light-08.png`, `how-768-light-08.png`.
- **Selector/file:** `src/components/ui/macbook-scroll.tsx:203`. The children wrapper is `absolute inset-0 ... rounded-lg`, so it covers the lid's `p-2` black bezel, which then shows only as four corner arcs. The static back lid (`h-[12rem]`, the `rotateX(-25deg)` block at about line 170) stays visible as a detached black strip above the 1.5x-scaled screen. At 768 the scaled screen reaches both viewport edges.
- **Fix:** Change the wrapper to `absolute inset-2 overflow-hidden rounded-lg` so the bezel shows. Hide the back lid once the screen is open, with an opacity transform `useTransform(progress, [0.25, 0.3], [1, 0])` on that block. Cap `scaleX` and `scaleY` at about 1.3 between 768 and 1023px (or base them on `innerWidth`) so the screen keeps a margin.

### 3. MacBook scroll: the sticky tab bar covers the section title "Talk. Review. Ship." (all widths)
- **Status:** FIXED in `00a73a4`. The title is a normal-flow h2 above the sticky bar (`mb-6`), and `Macbook` renders no heading when `title={null}`.
- **Where:** landing `#how`. Screenshots: `how-1440-dark-04.png` (the caption pill touches the title with 0px gap) and `how-1440-light-05.png` (the title sits behind the tab bar, half visible through the glass).
- **Selector/file:** `src/landing/MacbookScroll.tsx:59` (`sticky top-20 z-20 ... flex-col-reverse`). The h2 at `src/components/ui/macbook-scroll.tsx:96` is translated down by `textTransform` (0 to 100px) while it fades.
- **Fix:** Put the title above the sticky bar in the DOM, as a normal-flow h2 before line 59 with `mb-6`. Pass `title={null}` to `Macbook` (or remove the translateY), so the bar never scrolls over it. If you keep the fade, also add `mt-4` between the caption and the title.

### 4. Landing nav wraps onto three lines at 768px
- **Status:** FIXED in `ea2dfbf`. The cause was the `left-1/2` pill shrink-wrapping to half the viewport. The fix adds `md:w-max`, nowrap on the links and CTA, and tighter gaps below lg. The links are one line (21px) at 768 and 1024, which also wrapped before.
- **Where:** `/` at 768, light and dark. "How it works", "Try it" and "Open workspace" each break into two or three lines inside the pill nav. Screenshots: `landing-768-dark.png`, `how-768-light-08.png`.
- **Selector/file:** `src/landing/Landing.tsx:70-72`. `md:flex` shows the three links at exactly 768 inside `gap-8 pl-5 pr-2`, and the pill is `md:inset-x-auto`, so it shrinks to fit its content.
- **Fix:** Show the links from `lg:` instead of `md:` (line 72: `hidden ... lg:flex`), or add `whitespace-nowrap` to the links and the CTA and use `gap-4` below lg.

### 5. Keyboard users cannot reach How it works, Product tour, Features or Try it on first load
- **Status:** FIXED in `4e28008`. `Deferred` also mounts on the first Tab keydown. On a fresh load, the tab trace reaches the step tabs, demo controls and the Try it sample before the footer, at 1440 and 375.
- **Where:** `/` at all widths. From a fresh load, Tab goes Logo, nav links, "Open workspace", hero CTAs, then straight to the footer "Open the workspace" and loops. The step tabs, demo controls and "Try it" textarea get focus only after the user has scrolled near them (tab trace in `results2.json` shows `1 Capture` reachable only after a scroll pass).
- **Selector/file:** `src/landing/Landing.tsx:24-42`. `Deferred` mounts children only when an IntersectionObserver fires, and the placeholders have no focusable content.
- **Fix:** In `Deferred`, also set `show` on the first `keydown` of Tab anywhere on the page (`window.addEventListener('keydown', e => e.key === 'Tab' && setShow(true), { once: true })`) or on `requestIdleCallback` after LCP. The chunks then mount before focus reaches the footer. This matters because the constraint is "keyboard-operable".

### 6. Review task titles are cut mid-word on phones (375)
- **Status:** FIXED in `a2c0318`. At every width the title is a one-row textarea that grows with its text (`field-sizing: content`, with a JS height fallback). It keeps the 32px one-line box, and Enter and pasted newlines stay single-line. No title is cut at 375, 768 or 1024 (1024 was cut too).
- **Where:** `/app/notes/:id`, Review tab at 375. "Send the revised pricing dea", "Fix the CSV import crash bef", "Book the venue for the Janu" are cut with no ellipsis and no wrap, so users approve tasks they cannot read. Screenshot: `ws-extract-375-light.png`. At 768, "Record the product demo once the CSV import" is also cut.
- **Selector/file:** `src/app/ReviewCard.tsx:23` (`TITLE_BOX = 'h-8 w-full min-w-0 ...'`) on the `<input>` at about line 150. An input cannot wrap, and the confidence label and remove control share the row.
- **Fix:** Below md, render the title as an auto-growing `<textarea rows={1}>` with `field-sizing: content` (or `[field-sizing:content]`, falling back to `resize-none`) and move the confidence label and remove control to a second row with `max-md:flex-wrap`. Keep the input from md up.

### 7. Phones can scroll past the "Extract" step of the MacBook story
- **Status:** FIXED in `2ba0a39`. The mobile track is now 320vh (placeholder to match), and the middle band is 0.22-0.6 on phones and 0.25-0.6 on desktop. The Extract band went from 400px to 680px at 375x812 (a half-viewport flick is 406px), and from 540 to 640px at 1440.
- **Where:** `/` at 375, light and dark. With half-viewport scroll steps (406px), the active tab went straight from "1 Capture" to "3 Board", so step 2 never showed (`results2.json`, landing-375 steps). Clicking the tabs works.
- **Selector/file:** `src/landing/MacbookScroll.tsx:15` (`BOUNDS = [0.25, 0.55]`) together with `src/components/ui/macbook-scroll.tsx:107` (`h-[260vh]` on mobile). Step 2 gets only about 0.3 x (260vh - 100vh), roughly 390px, which one flick on a phone covers.
- **Fix:** Make the mobile track taller (`h-[360vh] md:h-[300vh]`, and update the matching `min-h-[260vh]` placeholder at `Landing.tsx:136`), or widen the middle band on mobile (`BOUNDS = isMobile ? [0.2, 0.7] : [0.25, 0.55]`).

### 8. The sticky step tabs and caption overlap the board as the section scrolls out (1440, 1024)
- **Status:** FIXED in `7878cdf`. The sticky bar fades over track progress 0.88-0.98, and `focus-within` restores it. Opacity at the end of the track is 0.
- **Where:** landing `#how`, at the end of the track. Screenshots: `how-1440-light-10.png` (board card text runs under the glass tab bar and caption) and `how-1440-light-11.png` (the caption pill stays stuck under the nav after the tabs have scrolled under the nav, overlapping the start of "Product tour").
- **Selector/file:** `src/landing/MacbookScroll.tsx:59-60`. The sticky container ends with the section, but the scaled screen extends past the tab bar's band.
- **Fix:** Fade the sticky bar out over the last 10% of track progress (pass `onProgress` into an opacity motion value), or end the section with `pb-[40vh]` so the bar unsticks before the screen reaches it.

### 9. Counts disagree and the same task appears twice in the sample workspace
- **Status:** FIXED in `e7ffa30`. Root causes fixed in the logic: (a) the sidebar and the All chip both read `boardCount()`, which counts every card (8 = 5+2+1). (b) The venue duplicate is intentional seed data, one commitment thread across two meetings, so `upNext()` now takes the threads and lists only the latest mention, which appears once with its latest date. (c) Never-extracted notes are counted in the background (`useDecisionPreviews`, in memory and not saved, so notes still open at Extract), and `decisionTotal()` returns null instead of a fake 0. The sidebar shows Decisions 3 on first load. Node tests in `insights.test.ts`, `board.test.ts` and `decisions.test.ts` run against the real sample.
- **Where:** `/app/board` at all widths. The sidebar shows "Board 7" (open tasks), while the filter row shows "All 8" and the columns hold 5+2+1. "Book the venue for the January offsite" appears as two cards (Tue 15 Dec and Sat 26 Dec, both "x2"), and "Up next" lists it twice. On first load the sidebar shows "Decisions 0" until the Decisions view is opened, after which it shows 3. Screenshots: `board-1440-dark.png`, `notes-1440-light.png`, `decisions-1440-light.png`.
- **Selector/file:** `src/app/Workspace.tsx:403` (`count`: board uses `openTasks`, decisions uses `decisionCount`), `src/app/UpNextCard.tsx:23` (`upNext(tasks, today)` does not dedupe by commitment), and the board filter chip counts in `src/app/AssigneeFilter.tsx`.
- **Fix:** Label the sidebar count as open tasks ("7 open" via `aria-label` plus a title) or make "All" count open tasks too. Group Up next by commitment key so a slipped task appears once with its latest date. Compute `decisionCount` from the sample notes at load (the extractor is already warm) so it does not show 0 first. These belong to the sync owner's files (Workspace.tsx); flagging them only.

### 10. Team dialog backdrop is barely visible in light mode on desktop
- **Status:** FIXED in `92bd37b`. The light `--scrim` is now 0.45, with `backdrop:backdrop-blur-[2px]` on Dialog.
- **Where:** Team panel at 1440 and 1024, light. `::backdrop` resolves to `oklch(0.2 0.01 260 / 0.32)` and the opacity is 1, but over the light app the dimming is hard to see (`ws-team-vp-1440-light.png`). The panel reads as floating over a live page, and the editor text behind it competes with the dialog copy. The 375 bottom sheet and dark mode dim clearly.
- **Selector/file:** `src/index.css:21` (`--scrim`) and `src/components/ui/Dialog.tsx:106` (`backdrop:bg-scrim`).
- **Fix:** Raise the light scrim to `oklch(0.2 0.01 260 / 0.45)` and add `backdrop:backdrop-blur-[2px]`, so the modal state is clear at desktop widths.

---

## Detailed Findings

### Pillar 1: Copywriting (3/4)
- CTAs are specific ("Extract tasks", "Add 4 tasks", "Sign in or create account", "Continue without an account", "Reset sample workspace"). I found no generic "Submit", "OK" or "Click here".
- Empty and error states are specific: "Tasks appear here / Extract tasks to see owners, due dates and decisions…" (`NotesView.tsx:482`), "No team uses that code." and "Can't reach the server. Try again when you're online." (`TeamPanel.tsx:27-31`).
- Minor: the board badge "x2" (history icon plus "x2") has no visible explanation. Add `title="Slipped twice"` or spell it out.
- Minor: TeamPanel's generic fallback "Something went wrong. Try again." (`TeamPanel.tsx:30`) is the one vague string.
- Count mismatch and duplicate task: see issue 9.

### Pillar 2: Visuals (2/4)
- The landing hero, login and workspace have a clear focal point and hierarchy, and the screens look polished in both themes.
- The MacBook section has three visible defects (issues 2, 3 and 8), and the nav wraps at 768 (issue 4). This is the showcase section of the page, so it weighs heavily.
- At 375 the open lid covers the keyboard and leaves a white glow strip between the screen and the base in dark mode (`how-375-dark-08.png`). Low priority, and the same fix as issue 2 applies.
- The Capture-step screen is drawn at `scaleX 1.2 / scaleY 0.6`, so text on the lid looks squashed before it opens (`how-1440-light-05.png`). This is inherited from Aceternity; consider starting at 1/1.
- At 1024-1279 the primary "Extract tasks" button drops to an icon plus a shortcut chip (`NotesView.tsx:582`, `lg:max-xl:sr-only`). It is accessible, but the main CTA loses its visible label on common laptop widths. Consider a short label "Extract".
- Icon-only buttons all have labels; the scan found no unlabeled `button` or `a[href]`.

### Pillar 3: Color (4/4)
- Tokens in `src/index.css:5-58` have tuned light and dark values. Automated contrast found no text under 4.5:1 (or 3:1 for large text) on any audited screen in either theme.
- The accent (`--accent` / `--accent-text`) is limited to the Extract CTA, highlights, slipped and overdue indicators, the Drift pills and the focus ring. Not overused.
- Hardcoded colors appear only inside the vendored `macbook-scroll.tsx` (`#010101`, `#272729`, `#050505`), which is acceptable for a device mockup.

### Pillar 4: Typography (3/4)
- Geist and Geist Mono are used consistently. Sizes are mostly arbitrary values (`text-[12px]`, `[14px]`, `[16px]`, `[20px]`, `[28px]`) rather than the Tailwind scale, but they follow a stable 12/14/16/20/28/44 ladder.
- Truncation problems: the Review titles cut mid-word at 375 (issue 6). At 768 the note title in the header shows "Weekly produc…" while the toolbar has space, the list title shows "Weekly product sy…", and the board owner shows "T…" for Tomas next to the due chip (`board-768-light.png`). These are low priority individually.
- Login placeholders ("Priya", "Shah", "priya@company.com") are light grey on the sunken field. Placeholders are exempt from AA, but darkening them a step would make it easier to see which fields are empty.

### Pillar 5: Spacing (3/4)
- Spacing is mostly on a 4px grid (`gap-1/2/6`, `p-3/4/6`). The few arbitrary values are safe-area and `calc()` paddings, which is fine.
- The step caption touches the "Talk. Review. Ship." title (0px gap, issue 3).
- On Decisions (`decisions-1440-light.png`), the gaps between decision rows in one meeting are about 64px while the gap between meetings is similar, so rows do not group visually under their meeting header. Tighten the per-row padding in `DecisionsView.tsx:348` (`gap-1 p-3`) and the hidden drift slot, or use `gap-2` within a meeting and `gap-6` between meetings.
- In the task drawer title at 375, the title input text starts at x=26 while all field labels start at x=16 (`r3-task-375.png`). Remove the inner padding or align the labels.

### Pillar 6: Experience Design (3/4)
- **Covered well:** the skeleton shown on the workspace load (`WorkspaceSkeleton`), the storage issue banner, the sync chip, the claim banner, confirmation before "Reset sample workspace", toasts, a disabled state for social sign-in, native validation on empty sign-up (email and password flagged), the Esc and scrim close with focus restored, and the deep-linkable task drawer.
- **Gaps:** content bleeding under the sticky action bar (issue 1), keyboard users skipping deferred sections (issue 5), the step skip on mobile (issue 7), and "Decisions 0" showing a value that is not real yet on first load (issue 9).
- Mobile has two search entry points (the top bar search icon and the "Search" tab in the bottom nav). This is harmless, but one could go to save header space.
- Registry safety: `components.json` is absent, so I skipped the shadcn registry audit. Aceternity components are vendored source in `src/components/ui/`, not registry installs.

---

## Files Audited
- src/main.tsx, src/index.css
- src/landing/Landing.tsx, MacbookScroll.tsx, Intro.tsx, StoryScreens.tsx (rendered)
- src/components/ui/macbook-scroll.tsx, Dialog.tsx, Drawer.tsx
- src/login/Login.tsx (rendered)
- src/app/Workspace.tsx (read only; another agent is editing it), NotesView.tsx, ReviewPanel.tsx, ReviewCard.tsx, BoardView.tsx, BoardColumn.tsx, DecisionsView.tsx, TeamPanel.tsx, NoteList.tsx, NoteTags.tsx, UpNextCard.tsx
- src/lib/routes.ts, src/lib/session.ts
- Runtime evidence: `.planning/ui-reviews/04-20261219-223056/results.json`, `results2.json` and the PNG captures (gitignored)
