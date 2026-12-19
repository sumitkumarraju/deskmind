---
gsd_state_version: 1.0
milestone: v1.0
milestone_name: milestone
status: executing
stopped_at: 04-04 code complete; preview redeploy and digest deploy (Task 3 checkpoint) pending AWS activation
last_updated: "2026-12-19T14:24:29.792Z"
last_activity: 2026-12-19
progress:
  total_phases: 7
  completed_phases: 5
  total_plans: 28
  completed_plans: 27
  percent: 96
---

# Project State

## Project Reference

See: .planning/PROJECT.md (updated 2026-12-18)

**Core value:** Paste or record a meeting and get a correct, ready-to-assign task list in under a second, with nothing leaving the device.
**Current focus:** Phase 04 — cloud-teams-deploy

## Current Position

Phase: 04 (cloud-teams-deploy)
Plan: 04-01, 04-02 done; 04-04 code done (summary written, deploy steps pending); 04-03 not started (needs AWS)
Status: Executing Phase 04; all local work done. Cloud steps blocked until the AWS account is activated: 04-03 deploy, then 04-04 preview redeploy (live huggingface.co check) and the 04-04 Task 3 checkpoint (SES identities, cdk bootstrap/deploy, test email)
Last activity: 2026-12-19

Progress: [█████████░] 93%

## Performance Metrics

**Velocity:**

- Total plans completed: 26
- Average duration: -
- Total execution time: 0 hours

**By Phase:**

| Phase | Plans | Total | Avg/Plan |
|-------|-------|-------|----------|
| 1 | 6 | - | - |
| 2 | 8 | - | - |
| 3 | 4 | - | - |
| 3.1 | 3 | - | - |
| 3.2 | 3 | - | - |

**Recent Trend:**

- Last 5 plans: -
- Trend: -

*Updated after each plan completion*
| Phase 02 P01 | 30min | 3 tasks | 24 files |
| Phase 02 P02 | 25min | 3 tasks | 13 files |
| Phase 02 P03 | 15min | 3 tasks | 17 files |
| Phase 02 P04 | 20min | 3 tasks | 12 files |
| Phase 02 P05 | 35min | 3 tasks | 8 files |
| Phase 02 P06 | 40min | 3 tasks | 6 files |
| Phase 02 P07 | 45min | 3 tasks | 9 files |
| Phase 02 P08 | 45min | 3 tasks | 7 files |
| Phase 03 P01 | 20min | 2 tasks | 4 files |
| Phase 03 P02 | 15min | 2 tasks | 8 files |
| Phase 03 P03 | 40min | 3 tasks | 10 files |
| Phase 03 P04 | 95min | 3 tasks | 18 files |
| Phase 03.1 P01 | 35min | 3 tasks | 13 files |
| Phase 03.1 P02 | 40min | 2 tasks | 5 files |
| Phase 03.1 P03 | 30min | 2 tasks | 6 files |
| Phase 03.2 P01 | 25min | 3 tasks | 19 files |
| Phase 04 P01 | 35min | 3 tasks | 10 files |
| Phase 04 P02 | 95min | 3 tasks | 22 files |
| Phase 04 P04 | 40min | 2 tasks | 21 files |

## Accumulated Context

### Decisions

Decisions are logged in PROJECT.md Key Decisions table.
Recent decisions affecting current work:

- [Roadmap]: Engine first (Phase 1), UI built on top of it (Phases 2-3), AWS-dependent work last (Phase 4) because no AWS account exists yet
- [Roadmap]: WS-11 (guest mode + keep data on sign-up) sits in Phase 4; Phase 2 is local-only by design, so guest storage arrives naturally there and Phase 4 adds the migration
- [Roadmap]: SHIP-04 (Amplify skill proof) sits in Phase 4 because it is captured while deploying
- [Phase 02]: UI primitives: overlays use native dialog.showModal with focus restore; pop shadow utility is shadow-popover
- [Phase 02]: Per-frame UI work (typing, sheet drag, spotlight) writes DOM via refs in rAF, never React state
- [Phase 02]: Persistence v2: per-note localStorage keys, version written last; failed migration runs memory-only until Reset
- [Phase 02]: Routing via History API (routes.ts pure + router.ts hook); cross-view commands via ui.ts bus
- [Phase 02]: Shared normalize.ts (zero imports) for engine and app; main-thread code never imports extract/classifier
- [Phase 02]: Search: own BM25 index, per-type N/avgdl, title boost 2.0, last-token prefix 0.7 plus stemmed exact match 1.0
- [Phase 02]: Speech: @huggingface/transformers 4.3.2 only in src/speech/whisper.worker.ts (whisper-tiny.en q8 WASM, pinned rev, self-hosted ORT wasm); boundary test enforces
- [Phase 02]: Search index syncs lazily by object identity (live.ts); palette and decisions render highlights as <mark> nodes
- [Phase 02]: Shell: nav-pill layoutId only in desktop sidebar; /app redirects to most recent note at >=768px
- [Phase 02]: Notes: full extraction results cached per note in memory; unchanged notes rebuild silently after reload and are marked revealed (no retyping)
- [Phase 02]: Notes: one grid for all breakpoints; editor and review share a cell below 1024px so one ReviewPanel instance survives tab switches; its footer is the mobile Add bar
- [Phase 02]: Board: pointer drag overlay is a cloned node moved by one rAF loop; midpoints snapshotted at drag start; faded origin card plus dashed placeholder only when the target slot differs
- [Phase 02]: Board: filtered reorders merge back with mergeVisible so hidden tasks keep their slots; filter persisted in sessionStorage
- [Phase 02]: Task drawer: fields debounce updateTask 400 ms and flush on close/unmount; status change applies immediately and moves the card to the top of the new column
- [Phase 02]: Record: pure recordMachine reducer + lazy RecordDialog; retry re-enters transcribing via 'stop' from a retryable error; PCM kept in a ref only for retries, copy transferred per attempt
- [Phase 02]: Record: 30:00 cap enforced by a 1 s interval as well as rAF; dialog marks itself dead on close so late async results are ignored
- [Phase 03]: Live engine commits up to last sentence boundary before final sentence; finalizeLive keeps live ids in full-pass order
- [Phase 03]: Brand mark: open speech bubble with accent task square; .glass in @layer components so utilities override
- [Phase 03]: Live capture merges only items from finished sentences; final sentence waits for the next 8 s slice
- [Phase 03]: Commitment history label lives in lib/format.ts so TaskCard stays light for the landing chunk
- [Phase 03]: Aceternity MacBook Scroll and Background Cubes Grid used as published (user request); three.js loads only after first interaction
- [Phase 03]: Landing sections mount via Deferred (IntersectionObserver) + React.lazy; placeholders carry section ids
- [Phase 03.1]: Persistence v3 adds Task.blockedBy; v2 read by same loader and rewritten in place (version last), nothing deleted
- [Phase 03.1]: Signature algorithms (gaps.ts, dependencies.ts, drift.ts) are pure heuristics, main-thread safe; seed via sample.ts sampleState
- [Phase 03.1]: Blocker links detected before addTasks via temp keys; blocked new tasks stored with stripBlockerClause title
- [Phase 03.1]: Review backfills earlier note extractions for drift; drift dates use local calendar day
- [Phase 03.1]: Combobox gained kind='option' (pick-only) for the blocker picker; owner mode unchanged
- [Phase 03.2]: Persistence v4 adds Note.tags in meta; v2/v3 stores rewritten in place, version last, nothing deleted
- [Phase 03.2]: Summary and Ask use a per-note sentence BM25 index (centrality + kind boost + lead bias); no AI API
- [Phase 04]: Gen 3 scaffolded with local init --type fullstack; cloud create blocked until AWS account sign-up (payment method) is complete
- [Phase 04]: Team membership checks go through private.my_team_ids() (definer); clients get column grants only; tasks/decisions are tombstone-only
- [Phase 04]: 04-02: sync cycles pull before push; a local edit brings the next push forward to 1.5 s (teammate sees changes in ~10-12 s)
- [Phase 04]: 04-02: a browser owned by another account always pauses sync until Upload or Keep local only (T-04-12)
- [Phase 04]: 04-04: Whisper weights fetched at build from pinned revision, sha256-checked, served from /models/ on our origin (public/models gitignored)
- [Phase 04]: 04-04: digest is a separate CDK app in infra/digest (Scheduler -> Lambda -> Data API service_role -> SES); synthesizes, deploy pending account activation

### Pending Todos

None yet.

### Blockers/Concerns

- Real-time subscriptions with ownersDefinedIn auth are undocumented; test right after the first deploy (Phase 4)
- 21st.dev MCP fails to connect (missing API key); Phases 2-3 use Aceternity UI and GSAP unless the user fixes the key
- Action F1 >= 0.85 depends on dataset quality; Phase 1 research should cover labelling strategy and model choice
- 04-04 remaining after activation: preview redeploy + live network check (no huggingface.co), then Task 3 checkpoint (user gives SES sender/recipient addresses, or "skip digest")
- AWS account 002118337836 has not finished sign-up (no payment method): Amplify cloud APIs refuse calls, so create/deploy (04-03) are blocked until the user completes it

## Session Continuity

Last session: 2026-12-19T14:24:29.790Z
Stopped at: 04-04 code complete; preview redeploy and digest deploy (Task 3 checkpoint) pending AWS activation
Resume file: None

- [2026-12-19] User approved throwaway test users (check-*@example.com) on local stack, preview and production, created and deleted by checks.
