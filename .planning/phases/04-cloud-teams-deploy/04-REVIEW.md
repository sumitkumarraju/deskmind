---
phase: 04-cloud-teams-deploy
reviewed: 2026-12-19T00:00:00Z
depth: deep
diff_range: 6196d8d..10f84c7
files_reviewed: 27
files_reviewed_list:
  - migrations/20261219092110_create_teams.sql
  - migrations/20261219092112_create_tasks.sql
  - migrations/20261219092114_create_decisions.sql
  - amplify.jsonc
  - vite.config.ts
  - src/vite-env.d.ts
  - src/main.tsx
  - src/lib/cloud/backend.ts
  - src/lib/cloud/teams.ts
  - src/lib/cloud/joinCode.ts
  - src/lib/cloud/merge.ts
  - src/lib/cloud/syncRunner.ts
  - src/lib/session.ts
  - src/lib/store.ts
  - src/lib/persist.ts
  - src/login/Login.tsx
  - src/app/Workspace.tsx
  - src/app/TeamPanel.tsx
  - src/app/DecisionsView.tsx
  - src/app/TaskDrawer.tsx
  - src/speech/whisper.worker.ts
  - scripts/check-teams.mjs
  - scripts/fetch-whisper.mjs
  - infra/digest/src/handler.ts
  - infra/digest/src/digest.ts
  - infra/digest/lib/digest-stack.ts
  - infra/digest/bin/digest.ts
findings:
  critical: 1
  high: 3
  medium: 7
  low: 9
  total: 20
status: issues_found
fix_status: critical_high_medium_fixed
fixed: 16
deferred: 4
fixed_at: 2026-12-19
---

# Phase 4: Code Review Report

**Reviewed:** 2026-12-19
**Depth:** deep (sync loop traced across store.ts, persist.ts, merge.ts, syncRunner.ts and Workspace.tsx)
**Files Reviewed:** 27
**Status:** issues_found

## Summary

The secrets side is clean. No service-role key, `hsk_` key or AWS access key is in committed files or in
`dist/`. The only service_role strings in the bundle are SDK error messages. `vite.config.ts` inlines only
the backend URL and publishable key, and `amplify.local.json` / `.secrets/` are gitignored. The digest Lambda
signs its requests with SigV4 from its execution role. RLS is enabled on every table, `anon` gets no grants,
and `join_team` is a narrow `security definer` function with `search_path = ''`.

The serious risks are in the sync loop. Its merge base (the per-user snapshot in
`localStorage['deskmind:sync:<uid>']`) is stored separately from the local workspace, and
`diffForPush` treats "in snapshot, missing locally" as "the user deleted it". Any path that makes local
tasks disappear without a user delete therefore turns into tombstones for the whole team's board. Three such
paths were found (C-01, H-01, H-03). Sign-out also leaves the workspace and team data on the device (H-02).

Severity scale: critical = team-wide data loss or exposure that can happen in normal use; high = data
loss/leak that needs a specific but realistic sequence; medium = correctness or security weakness with
bounded impact; low = hardening and edge cases.

## Fix Status (2026-12-19)

| ID | Status | Commit |
|----|--------|--------|
| CR-01 | Fixed | 0b4d8f6 |
| HI-01 | Fixed | 42e288d |
| HI-02 | Fixed | 9ad80e6 |
| HI-03 | Fixed | d1fd701 |
| MD-01 | Fixed | 7d7b370 |
| MD-02 | Fixed | 54acf4a |
| MD-03 | Fixed | fa67f36 |
| MD-04 | Fixed | 6c57aa0 (a, b), 4f7855a (c) |
| MD-05 | Fixed | 8a1df0c |
| MD-06 | Fixed | bde58b9 |
| MD-07 | Fixed | 4f7855a |
| LO-01 | Deferred | - |
| LO-02 | Fixed | 6dd4955 |
| LO-03 | Fixed | ed2fe62 |
| LO-04 | Fixed | 42e288d |
| LO-05 | Fixed | bde58b9 |
| LO-06 | Deferred | - |
| LO-07 | Deferred | - |
| LO-08 | Fixed | 79ce547 |
| LO-09 | Deferred | - |

Gates after the fixes: `npm test` 566/566, `npx tsc -b` clean, `npx vite build` ok, `npm run lint` 0 errors
(pre-existing warnings only), bundle budget 195.1 KB gzip of 250 KB, `scripts/check-teams.mjs` OK against
`deskmind-f0be21`, two-browser sync check 16/16, with its expectations updated for MD-05 (only an edited
guest sample task syncs) and HI-02 (the sign-out dialog removes the workspace and the SDK token). All
check-*@example.com users were deleted afterwards.

## Critical

### CR-01: A local store that fails to load wipes the whole team board on the next sync

**Status:** Fixed (0b4d8f6). Sync pauses while `workspaceTrusted()` is false. Instead of a numeric breaker, tombstones are pushed only for ids the user deleted on this device (`deskmind:deleted-tasks`, a new key, so the v4 store format is unchanged). Any other snapshot id missing locally is re-pulled. That rule is stronger than a breaker and does not undo a legitimate offline bulk delete. The cursor-overlap re-read also no longer resurrects a locally deleted task. Decisions are covered by the trust gate.

**Files:** `src/lib/store.ts:74-77`, `src/lib/cloud/syncRunner.ts:175,229-241`, `src/lib/cloud/merge.ts:165-169`

**Issue:** When `loadState` returns `migration-failed`, `init()` seeds the sample workspace in memory
(`persistEnabled = false`), but the sync state under `deskmind:sync:<uid>` is still read from localStorage
with the full snapshot of team task ids. `diffForPush(getState().tasks, s.snapshot, ...)` then emits a
tombstone for every snapshot id not in the sample workspace, and upserts the 8 sample tasks. The same happens
for decisions: `decisionsFromNotes` returns only the sample note's decisions, so `diffDecisions` tombstones
every previously pushed key.

**Failure scenario:** A user has a version-5 store written by a newer deploy and then loads an older build
(rollback, cached service worker, or a stale tab). Or one note key or the meta JSON gets corrupted. `loadState`
takes the "unknown (newer) schema" or parse-failure branch. Within one sync cycle every task on the team
gets `deleted_at` set, and every teammate's browser removes them on its next pull (`applyPull` removeIds).
The banner says only "migration failed", while the team's board is gone server-side.

**Fix:** Never push from a workspace that was not loaded from storage. Expose the store's load status and
gate the cycle on it. Also add a mass-delete circuit breaker in the push step:
```ts
// store.ts
export function workspaceTrusted(): boolean { return persistEnabled && issue !== 'migration-failed'; }

// syncRunner.ts, cycle(), before ensureTeam
if (!workspaceTrusted()) { emit({ status: 'paused' }); return; }

// syncRunner.ts, after diffForPush
const snapCount = Object.keys(s.snapshot).length;
if (plan.tombstones.length > 5 && plan.tombstones.length > snapCount * 0.5) {
  throw new SyncError('refusing mass delete; re-pull', false); // and reset snapshot/cursor so a full pull rebuilds
}
```
A better structural fix is to store the snapshot inside the same persisted meta record as the tasks, so the
two can never disagree.

## High

### HI-01: Switching team during an in-flight cycle tombstones the old team's whole board

**Status:** Fixed (42e288d). Epoch counter bumped by setActiveTeam/startSync/stopSync. A stale cycle never applies, saves or pushes. A cycle requested while a stale one finishes now runs instead of being dropped.

**File:** `src/lib/cloud/syncRunner.ts:313-332` (setActiveTeam), `:175,206-226,229-240` (cycle)

**Issue:** `setActiveTeam` removes the old team's tasks locally, then saves a fresh state with the new
`teamId`. A cycle already running holds the old `SyncState` in the local variable `s`, and after its awaits
it calls `save(s)`, which overwrites the new state with the old `teamId` and snapshot. It then pushes
`diffForPush(getState().tasks /* old-team tasks now removed */, s.snapshot /* old team */)`. The result is a
tombstone for every task in the old team, written to the old team.

**Failure scenario:** A user joins a team from the Team panel. Cycles run every 10 s and 1.5 s after any
edit, and each takes several network round trips. If `onJoin` resolves while a cycle is awaiting
`readAll` or the push, every task in the user's previous team is deleted for all of its members. The
browser also stays on the old team because the stale `save(s)` won.

**Fix:** Make team switches go through the runner. Keep an epoch counter, bump it in `setActiveTeam`, and
abandon a cycle whose epoch changed before any `applyRemote`, `save` or push:
```ts
let epoch = 0;
export function setActiveTeam(...) { epoch++; /* existing body */ }
async function cycle() {
  const myEpoch = epoch;
  ...
  const stale = () => userId !== me || epoch !== myEpoch;
  if (stale()) return;            // after every await, before applyRemote / save / push
}
```
Also, if a cycle is running, have `setActiveTeam` wait for it (set `again`, apply the switch in `finally`).

### HI-02: Sign-out (and closing a not-remembered tab) leaves the account's notes, tasks and team data on the device

**Status:** Fixed (9ad80e6). Account sign-out asks to remove the workspace (default) or keep it. A not-remembered account is marked tab-scoped. The next guest or other account to start clears its data, unless a tab still holding that account (Web Lock) is open. A not-remembered session the backend ended clears too. Remembered sessions that expire keep their notes (local-only data, no silent loss).

**Files:** `src/app/Workspace.tsx:205-217`, `:236` (session-ended path), `src/app/TeamPanel.tsx:134-137`, `src/lib/cloud/merge.ts:317-318`

**Issue:** `signOut` stops sync, calls the SDK `signOut`, and removes only `deskmind:session`. The local
workspace (note bodies, transcripts' extractions, tasks), `deskmind:sync:<uid>` (teammates' tasks,
decisions, member names, team id) and `deskmind:owner` all stay in localStorage. With "Remember me" off, the
device session lives in sessionStorage, but the workspace and sync state are in localStorage, so closing the
tab "signs out" while all the data stays.

**Failure scenario:** On a shared or kiosk computer, A signs in (remember off), works, and closes the tab.
B opens the site and clicks "Continue without an account". The guest workspace is A's workspace: A's
private meeting notes and the full task list of A's team, including teammates' tasks pulled by sync. This
contradicts the "remember me: until the tab closes" promise and the privacy positioning.

**Fix:** On account sign-out (and in the session-ended path), clear account-scoped data: remove every
`deskmind:` key except the version marker, or call a new `store.clearAccountData()` that resets to the
sample workspace and removes `deskmind:sync:*` and `deskmind:owner`. Offer an explicit "Keep this
workspace on this device" choice if keeping it is wanted. For not-remembered sessions, either keep the
workspace in sessionStorage too, or clear it when a new session starts without a valid account token.

### HI-03: "Upload to my team" copies another team's synced tasks into your team, and the original owner's return tombstones their team

**Status:** Fixed (d1fd701). `claimWorkspace` drops the previous owner's synced tasks (snapshot ids) instead of uploading them, deletes that owner's sync state, and resets the claimer's merge base.

**Files:** `src/lib/cloud/syncRunner.ts:182-185,335-345`, `src/app/Workspace.tsx:181-201` (ClaimBanner)

**Issue:** The banner says "This browser holds another account's workspace". That workspace includes every
task account A pulled from team TA, written by A's teammates. `claimAndUpload` sets the owner to B, and B's
cycle (fresh snapshot) pushes all of them into B's team TB. Later, A signs back in, sees the banner, and
clicks Upload. A's old snapshot (team TA ids) is compared with a local store that now holds TB's tasks, and
lacks any TA tasks B deleted or that TB pulls removed. TB's tasks are pushed into TA, and the missing TA
tasks are tombstoned in TA.

**Failure scenario:** A shared laptop with two employees in different teams (or companies). One click
copies team TA's task titles, assignees and source note titles into an unrelated team, which is a
cross-tenant leak driven by the UI. The reverse click deletes TA's tasks.

**Fix:** Only a guest's own unsynced data should be uploadable. On claim by a different account, exclude
tasks whose ids appear in any other user's `deskmind:sync:*` snapshot, or more simply apply HI-02 (clear on
sign-out) so this state cannot arise. When the owner key changes, delete the previous owner's sync state so
its stale snapshot can never drive tombstones:
```ts
export function claimAndUpload() {
  const prev = k.getItem(OWNER_KEY);
  const foreign = prev ? Object.keys(loadSyncState(k, prev).snapshot) : [];
  if (foreign.length) applyRemote({ upserts: [], removeIds: foreign, members: [] }); // drop A's team data, don't upload it
  if (prev) k.removeItem(syncKey(prev));
  k.setItem(OWNER_KEY, userId);
  ...
}
```

## Medium

### MD-01: Whole-row upserts lose a teammate's concurrent edit to a different field

**Status:** Fixed (7d7b370). Existing tasks push only changed columns via `update().eq(team_id).eq(id)` (falls back to the whole row if absent). Deletes set only `deleted_at`.

**Files:** `src/lib/cloud/syncRunner.ts:229-234`, `src/lib/cloud/merge.ts:93-107`

**Issue:** The field-level three-way merge runs only on the pull side. The push sends every column
(`toRemoteTask`) through `upsert(..., onConflict: 'team_id,id')`, which overwrites all fields with this
browser's values, including fields it did not change.

**Failure scenario:** A changes the title and B changes the status of the same task. Both cycles pull, then
both push within the same window. B's push writes the old title over A's new title. On A's next pull,
`base` equals A's local value, so the remote (old) title wins and A's edit is reverted everywhere. The
window is the pull-to-push gap of each client, which grows with latency and with chunked pushes.

**Fix:** Push only the changed fields. Use `update` with a patch of the fields that differ from the snapshot
for existing rows (`.update(patch).eq('team_id',t).eq('id',id)`) and `insert` for new rows. Alternatively,
add an optimistic check (`.eq('updated_at', lastSeen)`) and re-pull on zero rows affected.

### MD-02: Column grants may not restrict anything if the platform grants table-level privileges by default; a member could take ownership of a team

**Status:** Fixed (54acf4a). Verified on `deskmind-f0be21`: no default privileges for anon/authenticated (`role_table_grants`, `pg_default_acl`), so the column grants were already effective and the takeover was not possible. New migration `20261219165727_lock_team_columns` revokes then re-grants explicitly and adds guard triggers on ownership columns. check-teams proves a member can't set created_by/join_code, promote itself or delete the team.

**Files:** `migrations/20261219092110_create_teams.sql:42-50,63-70`, `scripts/check-teams.mjs`

**Issue:** The migrations rely on `grant insert (name), update (name)` and `update (display_name)` to stop
clients from writing `created_by`, `join_code` or `role`. Column grants are additive. If the Gen 3
Postgres applies Supabase-style default privileges (`ALL` on new `public` tables to `authenticated`/`anon`),
the table-level grant already allows every column. Then `teams_update_member` (which checks only
membership) lets any member run `update teams set created_by = <me>`, after which `teams_delete_creator`
lets them delete the team and cascade every task and decision. `team_members_update_self` would also let a
member set `role = 'owner'`. `check-teams.mjs` does not test any of these writes.

**Failure scenario:** A departing member sets `created_by` to themself through the Data API and deletes the
team, which deletes all team data with no tombstone or recovery path.

**Fix:** Revoke first, then grant columns, in each migration. Also add a guard trigger and test cases:
```sql
revoke all on public.teams, public.team_members, public.tasks, public.decisions from anon, authenticated;
grant select, delete on public.teams to authenticated;
grant insert (name), update (name) on public.teams to authenticated;
-- ...same pattern for the other tables...
```
Add to `check-teams.mjs`: B (member) tries `update teams set created_by`, `update teams set join_code`,
`update team_members set role='owner'`, and every one must fail.

### MD-03: `created_by` on tasks and decisions is client-writable, so "decided by" attribution can be forged

**Status:** Fixed (fa67f36). Migration `20261219165847_enforce_row_authors`: `touch_row` sets created_by on insert and keeps it on update. Column grants exclude created_by/updated_by/created_at/updated_at. team_id and key columns stay in the update grant because PostgREST upserts SET every sent column; RLS still pins both rows to the caller's teams. Decisions are updatable only by their author.

**Files:** `migrations/20261219092112_create_tasks.sql:26,50`, `migrations/20261219092114_create_decisions.sql:11,33`, `src/app/DecisionsView.tsx:351`

**Issue:** `grant select, insert, update on public.tasks/decisions to authenticated` covers every column.
`created_by` has a default but no trigger enforcing it, and nothing stops it from being changed on update.
DecisionsView renders `decided by ${members[createdBy]}`. Any member can also overwrite another member's
decision through the upsert on `(team_id, local_key)`.

**Failure scenario:** A member inserts or updates a decision with `created_by = <manager's user id>`, and
the team's "decisions on record" shows it as decided by the manager.

**Fix:** Enforce `created_by` in `private.touch_row` (`if tg_op = 'INSERT' then new.created_by := auth.uid(); else new.created_by := old.created_by; end if;`).
Also replace the full-table grants with column grants that exclude `created_by`, `updated_by`,
`created_at`, `updated_at` and `id`.

### MD-04: Team bootstrap is not atomic; creators who leave or two concurrent first cycles break sync

**Status:** Fixed (6c57aa0 (a, b), 4f7855a (c)). Migration `20261219170000_create_team_atomically`: `public.create_team` (definer, `search_path ''`) creates team + owner membership in one transaction. Direct insert paths are closed, and team visibility is membership only. (c) is handled by MD-07's per-account lock.

**Files:** `src/lib/cloud/teams.ts:50-62`, `src/lib/cloud/syncRunner.ts:136-147`, `src/app/TeamPanel.tsx:118-131`, `migrations/20261219092110_create_teams.sql:38-39`

**Issue:** (a) `createTeam` inserts the team and then the membership in two requests. If the second fails
(offline, tab closed), the team exists without its creator as a member. `teams_select_member` still returns
it through `created_by`, so `ensureTeam` picks it on every later cycle, but every task read or write is
denied by RLS, which needs membership. Sync is stuck in `error` forever. (b) A creator who clicks "Leave
team" hits the same state: `setActiveTeam(null)`, then `ensureTeam` re-selects the team they just left (still
visible through `created_by`), and pushes fail. (c) Two tabs, or a cycle plus the Team panel, both see
zero teams and each create one.

**Fix:** Move creation into one `security definer` function `create_team(p_name, p_display_name)` that
inserts both rows in a transaction. Make `teams_select_member` membership-only, with creator access through
membership. In `ensureTeam`, list teams via `team_members` (memberships) instead of `teams`. Serialize the
first cycle across tabs with `navigator.locks.request('deskmind-sync', ...)`.

### MD-05: Every new browser uploads the sample workspace's tasks to the team on first sign-in

**Status:** Fixed (8a1df0c). The seeded sample is recorded under `deskmind:sample`. Untouched sample tasks and decisions from unedited sample notes never upload. Older stores without the key mark nothing.

**Files:** `src/lib/cloud/syncRunner.ts:186-197`, `src/lib/store.ts:46-48`, `src/lib/sample.ts:88`

**Issue:** A fresh browser is seeded with 8 sample tasks (new random UUIDs) and is "unclaimed", so the first
signed-in cycle uploads them (WS-11 "every local task uploads"). Each member who signs in on a new device,
and each "Reset sample workspace" by a signed-in user (which clears the owner and sync keys), adds another
set of 8 sample tasks to the shared board. Each set has distinct ids, so they never de-duplicate.

**Failure scenario:** A 5-person team where everyone signs in on a laptop and a phone has 80 copies of
"billing", "hiring", and so on, on its board, and they appear in the digest too if assigned.

**Fix:** Mark sample tasks (for example `sample: true`, or remember the seeded ids under
`deskmind:sample-ids`) and exclude them from `diffForPush` unless the user edited them. Skip the auto-upload
entirely when the workspace is still exactly the untouched sample.

### MD-06: The device account record is never checked against the SDK session, and sign-out can leave a live token

**Status:** Fixed (bde58b9). Sync starts only when the SDK user equals the device account. A mismatched token is signed out and cleared. Sign-out always clears the SDK jar (`backend-auth-token:session`). Social return reads only `redirectStore()`.

**Files:** `src/app/Workspace.tsx:205-217,224-234`, `src/login/Login.tsx:131-145`

**Issue:** (a) `startSync(session.account.userId, ...)` uses the user id from the device record. It never
compares that id with `data.session.user.id` from `getSession()`. (b) `signOut` swallows SDK errors
("offline: the local copy is cleared anyway"), so the refresh token stays in localStorage or sessionStorage.
(c) After a social redirect, Login checks the `localStorage` client first and ignores `redirectStore()`, so
a leftover token from (b) wins.

**Failure scenario:** A signs out while offline, so A's token survives in localStorage. B then signs in
with Google and "Remember me" unchecked. The callback page finds A's live localStorage session first and
saves a device session for A. B is now working as A, and B's sync uses A's team. In the reverse case, the
device record says A while the token is B's. Sync then loads A's snapshot and pushes with B's token, which
fails or writes A-derived state into teams B shares.

**Fix:** In Workspace, require `data.session.user.id === session.account.userId`, else clear and go to
login. In Login's social effect, check `redirectStore()` first and only that store. On sign-out failure,
also delete the SDK's stored session (or retry `signOut` on next load before anything else). Note: confirm
the SDK's storage key and use its local clear API if one exists.

### MD-07: Two tabs share one sync state with no lock; a tab whose store missed another tab's write tombstones that tab's tasks

**Status:** Fixed (4f7855a). Cycles run under a per-account Web Lock and re-read state inside it. A cycle abandons if another tab switched team. CR-01's explicit-delete rule turns a stale tab's missing tasks into a re-pull, never a tombstone. Not done: leader election (each visible tab still polls).

**Files:** `src/lib/cloud/syncRunner.ts:92-100,175`, `src/lib/store.ts:195-200`

**Issue:** Both visible tabs run cycles against the same `deskmind:sync:<uid>` record. The cross-tab
`storage` listener skips reloading while `saver.pending()` is true. So a tab with a pending edit keeps a
task list without the other tab's new task X, then writes its meta over it, while the shared snapshot
(saved by the other tab) contains X. That tab's next push tombstones X if X is older than the cursor
overlap.

**Failure scenario:** The board is open in two windows side by side. The user creates a task in one while
typing in the other. The new task disappears for the whole team a few cycles later.

**Fix:** Run sync in a single leader tab (`navigator.locks.request('deskmind-sync', {ifAvailable:true})`
or a BroadcastChannel leader). Also re-read the snapshot and the store together right before computing
`diffForPush`. The CR-01 circuit breaker also limits the damage.

## Low

### LO-01: Join codes cannot be rotated and are never rate-limited; any member can rename the team

**Status:** Deferred. Product decision (owner-only rename, kick, code rotation). Needs UI and new policies.

**File:** `migrations/20261219092110_create_teams.sql:10,42-44,74-102`

**Issue:** A leaked code works forever, and `join_team` has no attempt limit (40-bit code, so brute force is
impractical but unthrottled). A removed member cannot be kept out once they still know the code, because
there is no kick (members can delete only themselves). `teams_update_member` lets any member rename the team.

**Fix:** Add an owner-only `rotate_join_code(team_id)` and an owner-only remove-member policy. Restrict
`teams` update to `role = 'owner'`. Consider a per-user failure counter in `join_team`.

### LO-02: Preview environment inherits the `http://localhost:5180` trusted origin

**Status:** Fixed (6dd4955). `preview` has its own auth block without the localhost origin.

**File:** `amplify.jsonc:18-23`

**Issue:** `"preview": {}` inherits the base auth block, so the deployed preview backend trusts any page
served from localhost:5180 on a visitor's machine for credentialed auth calls.

**Fix:** Give `preview` the same explicit auth block as `production`, without the localhost origin.

### LO-03: The 5 s cursor overlap assumes commits land within 5 s of `now()`

**Status:** Fixed (ed2fe62). Migration `20261219170518_stamp_rows_at_write_time`: `updated_at := clock_timestamp()`.

**Files:** `src/lib/cloud/merge.ts:65,309-313`, `migrations/20261219092112_create_tasks.sql:9`

**Issue:** `updated_at = now()` is the transaction start time. A write whose transaction commits more than
5 s after it started is never pulled by clients whose cursor already passed it. This is rare with
single-statement upserts, but nothing enforces it.

**Fix:** Use `clock_timestamp()` in `touch_row`, or a server-assigned monotonic `bigserial` version column as
the cursor.

### LO-04: `save()` writes under whatever `userId` is current, not the cycle's user

**Status:** Fixed (42e288d). load/save take the cycle's own user id, and stale() checks it after every await.

**File:** `src/lib/cloud/syncRunner.ts:97-100,232-247`

**Issue:** After the post-pull `userId !== me` check, the push loop awaits several times and calls
`save(s)`. If sign-out and a sign-in as someone else happen in that window, A's state is saved under B's key.

**Fix:** Pass `me` into `save`/`load`, and re-check `userId === me` after every await.

### LO-05: Any `getSession()` error counts as "session alive"

**Status:** Fixed (bde58b9). 401/403 end the session. Other errors (unreachable, 5xx) stay offline, so a server hiccup can't sign a user out.

**File:** `src/app/Workspace.tsx:231`

**Issue:** `if (error || data.session)` keeps a revoked or expired session as signed in when the SDK reports
the revocation as an error (for example 401) instead of a null session. Sync then fails forever in `error`.

**Fix:** Treat only network errors (`status === 0`) as offline. A 401/403 should follow the "session ended"
path.

### LO-06: Scheduler retries after a timeout send duplicate digests

**Status:** Deferred. Needs a sent-log table (or DynamoDB) in the digest stack. The digest is not deployed yet.

**Files:** `infra/digest/lib/digest-stack.ts:52,101`, `infra/digest/src/digest.ts:165-182`

**Issue:** Sends are sequential inside a 60 s timeout, with `maximumRetryAttempts: 2`. A run that times out
after sending some emails is retried from the start, and those users get the digest two or three times.

**Fix:** Record sent `(userId, today)` (for example a DynamoDB conditional put or a `digest_log` table) and
skip ones already sent. Or set retries to 0 and raise the timeout. Also send in bounded parallel batches.

### LO-07: Digest recipients are matched by free-text display name

**Status:** Deferred. Needs an `assignee_user_id` column, client assignment UI and digest routing.

**File:** `infra/digest/src/digest.ts:88-92`

**Issue:** `assignee` is free text, and `display_name` is self-chosen (`join_team` p_display_name,
`team_members_update_self`). Two members with the same name both get each other's tasks. A member can rename
themself to receive a teammate's digest, or assign tasks to a name to make the system email that person.
The exposure is limited to data the member can already see, but it also makes the system's email
user-controlled.

**Fix:** Store an `assignee_user_id` alongside the display text, and route digests by user id.

### LO-08: Digest silently truncates at 100,000 rows

**Status:** Fixed (79ce547). `readAll` logs when it stops at the cap.

**File:** `infra/digest/src/digest.ts:133-141`

**Issue:** `readAll` stops at `max` without signalling, so members or tasks beyond the cap are skipped with
no log entry.

**Fix:** Log or throw when the loop exits because `from >= max`.

### LO-09: Switching teams discards local edits not yet pushed

**Status:** Deferred. Needs a push-before-switch flow. HI-01's epoch makes the switch safe for the team, but unpushed local edits to the old team's tasks are still dropped locally.

**File:** `src/lib/cloud/syncRunner.ts:316-317`

**Issue:** `setActiveTeam` removes every snapshot id locally, including tasks edited since the last push.
Those edits never reach the old team.

**Fix:** Run (and await) one push cycle for the old team before switching, or skip ids whose local fields
differ from the snapshot and push them first.

---

_Reviewed: 2026-12-19_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: deep_
