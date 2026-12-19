# Roadmap: Deskmind

## Overview

Deskmind is built engine-first. Phase 1 builds the from-scratch NLP pipeline and our own trained classifier, with a dataset, a training command, an evaluation harness and a Web Worker runtime, so the core algorithm is strong and measurable before any UI goes on top of it. Phase 2 rebuilds the workspace to production quality on top of that engine, running fully local in the browser. Phase 3 builds the Awwwards-level landing page, which uses the real engine in its typing demo. Phase 4 needs an AWS account and connects everything to Amplify: auth, teams, live sync, guest-to-account migration and a public deploy. Phase 5 packages the hackathon submission. Phases 1-3 need no AWS account, so they can run while the account is set up. Phase 4 must start early enough that deploy problems can be fixed before the January 14, 2027 submission target.

## Phases

**Phase Numbering:**
- Integer phases (1, 2, 3): Planned milestone work
- Decimal phases (2.1, 2.2): Urgent insertions (marked with INSERTED)

Decimal phases appear between their surrounding integers in numeric order.

- [x] **Phase 1: Extraction Engine** - Our own NLP pipeline and trained model turn any raw transcript into correct tasks in a Web Worker, with published evaluation numbers (completed 2026-12-18)
- [x] **Phase 2: Local Workspace** - A production-quality workspace (notes, import, recording, review, board, search, decisions) running fully in the browser on the engine (completed 2026-12-18)
- [x] **Phase 3: Landing Experience** - Awwwards-level landing page with a WebGL gradient hero, GSAP scroll story and a live typing-effect extraction demo (completed 2026-12-18)
- [x] **Phase 3.1: Signature Intelligence** (INSERTED) - Live gap coach, blocker chains and decision drift, all on-device (completed 2026-12-18)
- [x] **Phase 3.2: Workspace Polish** (INSERTED) - Desktop window shell, folders and Up next, on-device Summary, Key moments, Talk time and Ask (completed 2026-12-19)
- [ ] **Phase 4: Cloud Teams & Deploy** - Cognito auth, teams with join codes, live sync between teammates, guest data migration, and a public Amplify URL
- [ ] **Phase 5: Submission Package** - README with engine architecture and numbers, demo video, and article ready to submit

## Phase Details

### Phase 1: Extraction Engine
**Goal**: A user can paste any real meeting transcript and get a correct, owner-assigned, dated task list from an engine we built and trained ourselves, in under 200 ms, with nothing leaving the device
**Depends on**: Nothing (first phase)
**Requirements**: ENG-01, ENG-02, ENG-03, ENG-04, ENG-05, ENG-06, ENG-07, ENG-08, ENG-09, ENG-10
**Success Criteria** (what must be TRUE):
  1. Pasting a Zoom, Meet or Teams transcript (.vtt, .srt, or plain "Name: text", with or without timestamps) produces correct speaker turns and sentences, and actions are assigned to the right person: "I'll" to the speaker, "you" to the person addressed, names matched to the roster even with typos, possessives or @mentions
  2. Due phrases such as "tomorrow", "end of month", "in 3 days", "by the 5th" and "5/1" show the correct ISO date relative to the meeting date; one sentence with two actions yields two tasks and repeated actions are merged into one
  3. Each sentence is labelled action, decision, question or info by our own model with a visible confidence score
  4. Running one training command on the 2,000+ sentence licensed dataset (no ML libraries) writes a versioned weights file the app loads, and running the evaluation command prints per-class precision/recall/F1 with action F1 at least 0.85
  5. A 2,000-word transcript is extracted in under 200 ms in a Web Worker, the page stays responsive during extraction, and the network tab shows no AI-provider requests
**Plans**: TBD

### Phase 2: Local Workspace
**Goal**: A user can run their meeting-to-task workflow end to end in a polished workspace that works fully in the browser, from capture through review to a working board
**Depends on**: Phase 1
**Requirements**: WS-03, WS-04, WS-05, WS-06, WS-08, WS-09, WS-10, UI-04, UI-06
**Success Criteria** (what must be TRUE):
  1. User can create, edit and delete notes that autosave, import a .txt/.vtt/.srt file into a new note, or record a meeting in the browser and get an on-device transcript in a new note
  2. User can review extracted actions, edit title, owner, due date and priority, and add them to the board; each note shows its decisions and a decisions view lists decisions across notes
  3. User can move tasks between columns by drag and drop or keyboard, open a task to edit it, and filter the board by assignee
  4. User can search notes and tasks and get ranked results from our own search index
  5. Every view has designed empty, loading and error states, and components (Aceternity-derived, restyled to one design system) look consistent and not like a stock template
**Plans:** 8/8 plans complete

Plans:
- [x] 02-01-PLAN.md — Design tokens and shared UI primitive kit (Aceternity-derived, typing reveal, states)
- [x] 02-02-PLAN.md — Persistence v2 with per-note autosave, v1 migration, undo, routes/router, UI bus
- [x] 02-03-PLAN.md — Pure logic: shared normalize, review/dedupe, import, decisions, board model, BM25 search
- [x] 02-04-PLAN.md — On-device Whisper worker + recorder client, dependency boundary and bundle-budget tests
- [x] 02-05-PLAN.md — Routed responsive shell, Cmd/Ctrl+K command palette, decisions view
- [x] 02-06-PLAN.md — Notes: CRUD with autosave, import, editor, extraction flow, review step
- [x] 02-07-PLAN.md — Board: keyboard + pointer/touch drag, live region, filter, task drawer
- [x] 02-08-PLAN.md — Record dialog (lazy), README, full phase verification on port 5180
**UI hint**: yes

### Phase 3: Landing Experience
**Goal**: A visitor landing on the site immediately sees a smooth, emotional, professional product story and watches the real engine turn a transcript into tasks
**Depends on**: Phase 1 (engine powers the demo); Phase 2 design system
**Requirements**: UI-01, UI-02, UI-03, UI-05, SIG-01, SIG-02, BR-01
**Success Criteria** (what must be TRUE):
  1. Hero shows a live WebGL gradient that reacts to the pointer, follows the light or dark theme, and becomes static under prefers-reduced-motion
  2. Demo types a transcript in, then types out the extracted tasks with owners and dates (typing effect, not static highlights)
  3. Scrolling plays a GSAP-pinned story showing capture, extract and board
  4. Animations hold 60 fps, light and dark themes pass WCAG AA contrast, and Lighthouse performance on the landing page is at least 90
**Note**: Per 03-CONTEXT (L-08, L-05) a canvas gradient replaces WebGL and motion/react sticky scroll replaces GSAP; both satisfy UI-01/UI-03 intent.
**Plans**: 4 plans
Plans:
- [x] 03-01-PLAN.md — Live capture incremental engine + commitment memory logic (node-tested)
- [x] 03-02-PLAN.md — Brand mark, favicon, glass nav, zoom intro, pointer gradient
- [x] 03-03-PLAN.md — Live capture in record dialog + commitment chips, board history, Commitments panel
- [x] 03-04-PLAN.md — MacBook scroll story, tutorial ad, signature features, try-it demo, perf/a11y pass
**UI hint**: yes

### Phase 3.1: Signature Intelligence (INSERTED)
**Goal**: Deskmind does more than extract: it asks the follow-up questions a meeting missed, links tasks that block each other, and flags decisions that changed, all on-device
**Depends on**: Phase 3
**Requirements**: SIG-03, SIG-04, SIG-05
**Success Criteria** (what must be TRUE):
  1. While recording, a "Before you hang up" list prompts for missing owners, dates, vague wording and unclear decisions, and clears prompts when later speech fills them; review shows copyable Open questions
  2. Dependencies stated in notes become blocker links; the board shows blocked/locked cards, overdue-blocker warnings and a critical path; links are editable and cycle-safe
  3. Decisions that reverse or conflict with earlier ones get a Drift badge with Then/Now, and new conflicting decisions are flagged in review
  4. A fresh workspace shows all three features without setup
**Plans**: 3 plans
Plans:
- [x] 03.1-01-PLAN.md — Gap, dependency and drift logic (node-tested), schema v3 blockedBy, seed
- [x] 03.1-02-PLAN.md — Live gap coach, Open questions, blocker linking on add, review drift chip
- [x] 03.1-03-PLAN.md — Board blockers/critical path, drawer picker, decisions drift view
**UI hint**: yes

### Phase 3.2: Workspace Polish (INSERTED)
**Goal**: The workspace looks and reads like a premium meeting app: a desktop window shell with folders and an Up next card, plus an on-device Summary, Key moments, Talk time and Ask for every note
**Depends on**: Phase 3.1
**Requirements**: WSP-01, WSP-02, WSP-03
**Success Criteria** (what must be TRUE):
  1. On desktop /app sits in a window-like frame with a denser sidebar: counts, Folders (note tags) and an Up next card of the soonest-due open tasks and blockers
  2. A note has Record / Transcript / Review / Summary / Ask / Search; Summary shows an extractive on-device summary, Decisions and an Action items checklist, with a Key moments and Talk time rail
  3. Ask returns the best matching note sentences with highlighted terms using our BM25, no LLM and no network
  4. Works at 375 px, light and dark, reduced motion, and /app stays under 250 KB gzip
**Plans**: 3 plans
Plans:
- [x] 03.2-01-PLAN.md — Summary, Ask, insights and Up next logic (node-tested), schema v4 note tags, landing placeholder fix
- [x] 03.2-02-PLAN.md — Desktop window shell, sidebar Folders and Up next card
- [x] 03.2-03-PLAN.md — Note tab bar, Summary and Ask panels, Key moments and Talk time rail, folder filter
**UI hint**: yes

### Phase 4: Cloud Teams & Deploy
**Goal**: Real teams can sign up, share a workspace and see each other's changes live on a public AWS Amplify URL
**Depends on**: Phase 2, Phase 3; requires an AWS account
**Requirements**: WS-01, WS-02, WS-07, WS-11, SHIP-01, SHIP-04
**Success Criteria** (what must be TRUE):
  1. User can sign up and sign in with email and stays signed in across reloads
  2. User can create a team and share a join code, and a teammate who joins sees task and note changes from others without reloading
  3. A visitor can use the full workspace without signing up (stored only in their browser), then sign up and keep all their notes and tasks
  4. The app is live on the Amplify free tier at a public URL and deep links work on refresh
  5. Proof that the Amplify skill from the AWS Agent Toolkit was installed and used is captured (screenshots or logs)
**Plans:** 4 plans

Plans:
- [x] 04-01-PLAN.md — Remove Gen 2, create the Gen 3 app, local backend: auth, teams/tasks/decisions migrations with RLS, join_team, policy check, proof log
- [x] 04-02-PLAN.md — Client: real email sign-in behind the session API, teams by join code, 10 s sync, guest-to-account migration
- [ ] 04-03-PLAN.md — Deploy to preview, live headless e2e, README and cost, proof screenshots; production after the user's yes
- [ ] 04-04-PLAN.md — (lower priority) Whisper weights from our own origin; EventBridge + Lambda + SES digest in infra/digest (code done; preview redeploy and digest deploy pending AWS activation)

### Phase 5: Submission Package
**Goal**: Judges can understand, run and evaluate Deskmind from the repo, video and article alone
**Depends on**: Phase 4
**Requirements**: SHIP-02, SHIP-03
**Success Criteria** (what must be TRUE):
  1. README explains the engine architecture, training, evaluation numbers and how to run everything, and a reader can follow it to train, evaluate and run the app
  2. A demo video under 3 minutes shows the live URL working end to end
  3. A 500+ word article is ready to submit alongside the entry
**Plans**: TBD

## Progress

**Execution Order:**
Phases execute in numeric order: 1 → 2 → 3 → 4 → 5

| Phase | Plans Complete | Status | Completed |
|-------|----------------|--------|-----------|
| 1. Extraction Engine | 6/6 | Complete    | 2026-12-18 |
| 2. Local Workspace | 8/8 | Complete    | 2026-12-18 |
| 3. Landing Experience | 4/4 | Complete    | 2026-12-18 |
| 3.1 Signature Intelligence (INSERTED) | 3/3 | Complete    | 2026-12-18 |
| 4. Cloud Teams & Deploy | 0/TBD | Not started | - |
| 5. Submission Package | 0/TBD | Not started | - |
