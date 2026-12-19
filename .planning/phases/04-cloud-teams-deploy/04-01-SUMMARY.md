---
phase: 04-cloud-teams-deploy
plan: 01
subsystem: backend
tags: [amplify-gen3, postgres, rls, auth, migrations, hackathon-proof]
requires: []
provides:
  - amplify.jsonc (Gen 3 app deskmind, Vite deploy block, spa_fallback, backend.auth)
  - migrations/ teams, team_members, tasks, decisions with grants, RLS and policies
  - public.join_team(p_code, p_display_name) RPC
  - scripts/check-teams.mjs SDK policy check
  - docs/proof/agent-toolkit-log.md (G-1 proof log)
affects: [04-02 sync + session, 04-03 deploy + README]
tech-stack:
  added: ["@aws-amplifygen3/backend-client-js", "@aws-amplifygen3/auth-js", "@aws-amplifygen3/postgrest-js", "@aws-amplifygen3/db-js"]
  removed: [aws-amplify, "@aws-amplify/backend", "@aws-amplify/backend-cli", aws-cdk-lib, constructs, "@types/aws-lambda"]
  patterns: [private.my_team_ids() SECURITY DEFINER membership helper, column grants, tombstone deletes, team-scoped composite keys]
key-files:
  created: [amplify.jsonc, migrations/20261219092110_create_teams.sql, migrations/20261219092112_create_tasks.sql, migrations/20261219092114_create_decisions.sql, scripts/check-teams.mjs, docs/proof/agent-toolkit-log.md]
  modified: [package.json, package-lock.json, .gitignore, src/lib/store.ts]
  deleted: [amplify/]
key-decisions:
  - "Gen 3 scaffolded with `local init --type fullstack --app deskmind` because the cloud `create` is refused (AWS account sign-up incomplete); the first `deploy` will create the cloud app"
  - "join_team uses `#variable_conflict use_column` and `on conflict on constraint team_members_pkey` to avoid the plpgsql OUT-column name clash with team_members.team_id"
  - "private.my_team_ids() also has execute revoked from public before the grant to authenticated"
requirements-completed: [WS-01, WS-02]
duration: 35min
completed: 2026-12-19
---

# Phase 4 Plan 01: Gen 3 backend on the local stack Summary

**Amplify Gen 3 replaces the Gen 2 scaffold. A local Docker backend has email+password sign-in, four RLS-protected tables (teams, team_members, tasks, decisions) and a `join_team` RPC that takes a join code. An SDK check run as two users and as a signed-out caller proves the isolation rules.**

## Performance

- Duration: about 35 min
- Tasks: 3/3
- Files: 6 created, 4 modified, the 7-file amplify/ folder deleted

## Accomplishments

- Gen 2 is gone: `amplify/` deleted. `aws-amplify`, `@aws-amplify/backend*`, `aws-cdk-lib`, `constructs` and `@types/aws-lambda` uninstalled (nothing in src/ or scripts/ imported them). The Gen 3 SDK is installed by the CLI.
- `amplify.jsonc`: name `deskmind`, deploy `npm ci` / `npm run build` / `dist`, top-level `"spa_fallback": "/index.html"` (no `"/*"` route), `backend.auth` with appName Deskmind, email+password and trusted origin `http://localhost:5180`. `env.production.backend.auth` has the same settings without localhost. No socialProviders yet.
- Three migrations: schema `private`, `private.my_team_ids()` (definer, `search_path = ''`), column grants on teams/team_members, a team-scoped `(team_id, id)` key on tasks, tombstone-only tasks and decisions (no delete grant), a `touch_row` trigger for updated_at/updated_by, and `public.join_team` (definer, revoked from public/anon). No body/transcript/audio/notes columns (D-1).
- Local stack `deskmind-f0be21` running (gateway http://localhost:3001, db 5433, console 54323, Mailpit 8025). 3 migrations applied, 0 pending. `db lint` at error, performance and `--schema public,private` levels all `[]`. RLS `t` on all four tables. Preflight from `http://localhost:5180` returns `access-control-allow-origin`.
- `scripts/check-teams.mjs` prints OK. Before joining, B sees 0 tasks and 0 teams, and both B's task insert and B adding itself directly fail with `WRITE_CONFLICT`. A messy-cased code with spaces joins, and an unknown code gets `P0002`. After joining, B sees 1 task, updates it (updated_by changes), cannot hard-delete it, and the decision upsert updates the row instead of duplicating it. B sees 2 members. Anon gets `42501` on tasks and on join_team. All 4 test users (2 runs) deleted and confirmed not found. Tables are back to 0 rows.
- Proof log started with environment, references per task, every `aws amplifygen3` command and a "Backend built with the skill" section. No secret values (the secret grep prints nothing).

## Task Commits

1. Task 1, replace Gen 2 with the Gen 3 app: `0f94f2e` (feat)
2. Task 2, migrations, RLS, join_team, local stack: `82ec33b` (feat)
3. Task 3, SDK policy check and proof log: `0dea898` (test)

## Deviations from Plan

### Auth gate (not a code deviation)

**AWS account cannot use Amplify yet.** `aws amplifygen3 app list` and `app get --app deskmind` fail with "The AWS Access Key Id needs a subscription for the service" (403). `aws amplify list-apps` says "Please complete sign-up for your AWS Account and ensure a payment method has been added." The STS credentials are valid (account 002118337836). So `aws amplifygen3 create --name deskmind` could not run, the app-name collision check could not run, and **no Gen 3 app exists in the account yet**. Everything else in this plan is local and was done. The user must finish AWS account sign-up (add a payment method; the free tier still applies) before 04-03 can deploy. Then run `aws amplifygen3 app list` and `aws amplifygen3 app get --app deskmind` before the first deploy.

### Auto-fixed Issues

**1. [Rule 3 - Blocking] `local init --type fullstack` instead of `create` + `local backend add`**
- Found during: Task 1
- Issue: `create` needs the cloud (blocked, see above), and `local backend add` fails `not_initialized` with no amplify.jsonc.
- Fix: `aws amplifygen3 local init --type fullstack --app deskmind`. The skill says this is the same as `local backend add` and that a project set up with `local init` needs no `create`. It writes the same deploy block. amplify.jsonc was then edited as the plan specifies.
- Commit: 0f94f2e

**2. [Rule 1 - Bug prevention] join_team plpgsql name clash**
- Found during: Task 2
- Issue: the `returns table (team_id ...)` output column would clash with `team_members.team_id` in `on conflict (team_id, user_id)`, which plpgsql rejects as an ambiguous reference.
- Fix: `#variable_conflict use_column` plus `on conflict on constraint team_members_pkey`. Behaviour is the same as the plan's.
- Commit: 82ec33b

**3. [Rule 2 - Hardening] Extra checks in the policy script**
- B adding itself to team_members directly is refused, a B hard delete on tasks is refused, and join_team returns only `team_id,team_name`. The script also checks it deleted its team.

### Notes

- `.gitignore`: removed `amplify_outputs*` and `amplifyconfiguration*`. Kept `.amplify` and added `.secrets/` and `/amplify.local.json` once each (init's anchored form; `git check-ignore` prints both).
- `local run` also tried to start its own Vite on 5173. Vite's command lock refused it because the orchestrator's Vite already runs on :5180. The backend kept running. Nothing on :5180 was touched, and the backend trusts :5180 through `trustedOrigins`.
- The local stack is left running for 04-02. `local stop` keeps its data. No reset or destroy was run.

## Verification

- `npm test`: 498/498 pass (includes bundle budget: 186.9 KB gzip of 250 KB)
- `npx tsc -b`: 0. `npx vite build`: 0. `npm run lint`: 0 (warnings only, all pre-existing in src/components/ui)
- Plan Task 1/2/3 automated verify commands pass

## Known Stubs

None.

## Threat Flags

None beyond the plan's threat model (T-04-01..06 mitigations are in place and verified by the check script and lint).

## Self-Check: PASSED
