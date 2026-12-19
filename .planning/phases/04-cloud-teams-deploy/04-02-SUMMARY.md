---
phase: 04-cloud-teams-deploy
plan: 02
subsystem: cloud-client
tags: [amplify-gen3, auth, teams, sync, offline-first, d-1-privacy]
requires: [04-01 local Gen 3 backend (teams, team_members, tasks, decisions, join_team)]
provides:
  - src/lib/cloud/backend.ts (only SDK importer, lazy createClient per session store)
  - real email sign-up / sign-in / sign-out behind the unchanged session API
  - Team panel (create, join by code, copy code, members, leave)
  - src/lib/cloud/merge.ts pure sync logic + src/lib/cloud/syncRunner.ts 10 s poll loop
  - guest-to-account upload (owner claim) and "From your team" decisions
affects: [04-03 deploy (needs AMPLIFY_BACKEND_URL/KEY at build, nothing else)]
tech-stack:
  added: []
  patterns: [lazy SDK chunk behind import(), injected-KV pure sync module, field-level three-way merge against a snapshot, tombstone deletes, pull-then-push cycle, owner claim per browser]
key-files:
  created: [src/lib/cloud/backend.ts, src/lib/cloud/boundary.test.ts, src/lib/cloud/joinCode.ts, src/lib/cloud/joinCode.test.ts, src/lib/cloud/teams.ts, src/lib/cloud/merge.ts, src/lib/cloud/merge.test.ts, src/lib/cloud/syncRunner.ts, src/app/TeamPanel.tsx, src/vite-env.d.ts]
  modified: [vite.config.ts, tsconfig.tests.json, src/lib/session.ts, src/lib/session.test.ts, src/login/Login.tsx, src/main.tsx, src/app/Workspace.tsx, src/app/DecisionsView.tsx, src/app/TaskDrawer.tsx, src/lib/store.ts, src/lib/persist.ts, docs/proof/agent-toolkit-log.md]
key-decisions:
  - "Each sync cycle pulls before it pushes, so a push never overwrites a teammate's newer field with a stale value"
  - "A local edit brings the next cycle forward to 1.5 s (debounced). With two independent 10 s timers the worst case was about 20 s, over the 15 s target"
  - "A browser owned by another account (deskmind:owner) always pauses sync until the user picks Upload or Keep local only, even if this account claimed it earlier (stops a shared-browser leak between teams)"
  - "Guests reach /login through the Team panel by clearing only the device session (notes and tasks stay); the route guard rules are unchanged"
  - "persist.sanitizeTask is exported and reused to clamp pulled rows (T-04-08); schema stays v4"
requirements-completed: [WS-01, WS-02, WS-07, WS-11]
duration: 95min
completed: 2026-12-19
---

# Phase 4 Plan 02: Accounts, teams and sync on the local stack Summary

**Real email accounts run through a lazily loaded Gen 3 client behind the unchanged session API. Users can create a team and join one by code. A pure, tested merge module plus a 10 s pull-then-push loop syncs tasks and decisions between teammates in about 10 to 12 s. Only whitelisted outcome fields ever leave the device.**

## Accomplishments

- **Sign-in (WS-01, D-2):** `Login.tsx` has "Create account" and "Sign in" modes that call `auth.signUp.email` and `auth.signIn.email`. Errors map to plain sentences in a `role="alert"`. "Remember me" picks localStorage or sessionStorage as the SDK store. The verification-required path is handled. Google and GitHub stay "Coming soon" unless `auth.getMethods().social` lists them. When it does, `signIn.social` starts, and `main.tsx` exchanges `amplifygen3_code` at the root. "Continue without an account" is unchanged. Workspace signs out through the SDK and ends a session the backend no longer knows about. An unreachable backend keeps the workspace working offline.
- **Lazy SDK:** `src/lib/cloud/backend.ts` is the only file that imports `@aws-amplifygen3/*`, and only through `import()`. `boundary.test.ts` enforces this. The initial /app bundle is 192.9 KB gzip (it was 186.9 KB before this plan; the limit is 250 KB).
- **Vite define:** `vite.config.ts` inlines `AMPLIFY_BACKEND_URL` and `AMPLIFY_BACKEND_PUBLISHABLE_KEY`. Only the dev server falls back to `amplify.local.json`; a production build never does. No `server.port`.
- **Teams (WS-02):** the lazy `TeamPanel` shows the team, the join code formatted `XXXX-XXXX-XX` with a Copy button, members marked "(you)" and owner, "Join another team" with inline errors, Leave (with a confirm step), and "Create a team" when there is none. Guests get a sign-in prompt. Entry points: the sidebar, tablet rail and mobile menu, plus the sync chip.
- **Sync (WS-07, D-3):** `merge.ts` (15 node tests) covers the exact D-1 key set, field-level three-way merge, push diff with tombstones, delete-vs-edit handling, decisions keyed `noteId:start`, a cursor with 5 s overlap, KV sync state under `deskmind:sync:<userId>`, and the owner claim. `syncRunner.ts` runs while the tab is visible: every 10 s, 30 s after an error, 1.5 s after a local edit. It reads in pages of 1,000 rows, upserts in chunks of 200 on `team_id,id` and `team_id,local_key`, and never runs two cycles at once. Status shows as Synced / Syncing… / Offline, changes saved here / Sync paused.
- **Guest-to-account (WS-11):** on the first cycle the runner picks or creates a team, claims an unclaimed browser and uploads every local task and decision. Notes never upload. A browser owned by another account shows the "This browser holds another account's workspace." banner.
- **Team decisions:** the Decisions view has a "From your team" group (text, note title, date, decided by), with its own empty state and no link into a note. TaskDrawer shows "From <title>" for a teammate's task.

## Task Commits

1. Task 1, lazy backend client, account sessions, real Login: `7d88417`
2. Task 2, teams panel (create, join, copy code, members, leave): `6e454fe`
3. Task 3, sync loop, guest upload, team decisions: `f6eb071`

## Two-browser check (local stack `deskmind-f0be21`, :5180, headless Chrome, two contexts)

15/15 passed on the final code:
- A guest kept 2 notes and 8 tasks after signing up. The team was auto-created and the workspace claimed.
- The join code was copied from TeamPanel. The invalid code `zz` gave "That code isn't valid." and `0000000000` gave "No team uses that code.". B joined with the lowercase code.
- All 8 of A's former guest tasks reached B.
- A added a task and moved it to Doing. B's board showed it in Doing after **10.5 s** with no reload. B's move to Done reached A after **11.6 s**.
- B's on-device extraction found "We decided to go with Postmark for transactional email". A saw it under "From your team".
- The session survived a reload. Sign out cleared it.
- 83 backend requests were checked: none contained the note body, task notes, `"notes"`, `"body"` or `extraction`, and the password went only to `/auth`.
- All 14 throwaway users (7 runs, including debugging runs) were deleted with `local backend user delete`. Afterwards `teams`, `team_members`, `tasks` and `decisions` hold 0 rows.

The script lives in the scratchpad, not the repo. It drives store actions through the app's own module instance, because a drag on the board is not scripted. Sign-up, the Team panel, joining, the board and the Decisions DOM are driven through the real UI.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Teammate updates could take about 20 s**
- Found during: Task 3, two-browser check
- Issue: A pushes on its own 10 s tick and B pulls on its own, so the worst case was about 20 s, over the 15 s target.
- Fix: the store has a `subscribeWorkspace` export. A local edit (not the runner's own `applyRemote`) reschedules the cycle to 1.5 s, debounced. An edit during a running cycle queues one more cycle.
- Files: src/lib/store.ts, src/lib/cloud/syncRunner.ts. Commit f6eb071

**2. [Rule 1 - Correctness] Pull before push**
- The plan's cycle order was push then pull. A full-row push could overwrite a field a teammate changed since our last pull. The cycle now pulls, merges against the snapshot and then pushes the merged row.

**3. [Rule 2 - Security, T-04-12] Owner claim always wins**
- The `owner === 'other'` pause applies even when this account's sync state says it claimed the browser before. Otherwise A could upload B's local workspace into A's team on a shared browser.

**4. [Rule 3 - Blocking] tsconfig.tests.json includes src/vite-env.d.ts**
- boundary.test.ts imports backend.ts, whose `import.meta.env` typing lives in vite-env.d.ts.

**5. [Rule 2] Guests can reach sign-in**
- The guard sends a signed-in guest away from /login. The Team panel's "Sign in or create account" clears only the device session (workspace data stays) and opens `loginPath('/app')`. Guard rules are unchanged.

**6. Session-ended note**
- The Login page has no Toaster, so the workspace also leaves a one-time `deskmind:auth-notice` that the Login page shows as a status line: "Your session ended. Sign in again."

## Verification

- `npm test`: 524/524 pass, including the bundle budget at 192.9 KB gzip
- `npx tsc -b`: 0. `npx vite build`: 0. `npm run lint`: 0 (warnings only, all pre-existing in src/components/ui)
- `grep -rln "@aws-amplifygen3/" src`: only src/lib/cloud/backend.ts
- `SCHEMA_VERSION = 4` unchanged. No `server.port` in vite.config.ts.

## Known Stubs

None. Google and GitHub show "Coming soon" by design until the backend serves those providers (D-2; the client IDs come from the user).

## Threat Flags

None beyond the plan's register. T-04-07 (exact key-set tests), T-04-08 (sanitizeTask clamp), T-04-09 (getSession re-check), T-04-11 (callbackURL from location.origin, safeNext unchanged) and T-04-12 (owner claim, banner) are implemented.

## Self-Check: PASSED
