# Deskmind: AWS Agent Toolkit and Amplify skill proof (hackathon gate G-1)

This log records how the Deskmind backend and hosting were built with the AWS Agent Toolkit
`aws-amplify` skill (installed in `~/.claude/skills/aws-amplify`) and the Amplify Gen 3 CLI
(`aws amplifygen3`, part of the AWS CLI). Every skill reference file read and every
`aws amplifygen3` command run is listed below, with trimmed output. Secrets, tokens,
passwords and non-local publishable keys are replaced with `<redacted>`.

## Environment

Captured 2026-12-19.

```
$ aws --version
aws-cli/2.44.3 Python/3.15.3 Darwin/27.2.0 source/arm64
```

```
$ ls ~/.claude/skills | grep -E '^aws-|signing-in-to-aws'      (747 skills installed in total)
aws-ai-ml
aws-amplify
aws-app-monetization
aws-auth
aws-billing-and-cost-management
aws-cdk
aws-cdk-blocks
aws-cloudformation
aws-compute
aws-containers
aws-database
aws-deployment
aws-iam
aws-investigation
aws-messaging-and-streaming
aws-networking
aws-observability
aws-sdk-js-v3-usage
aws-sdk-python-usage
aws-sdk-swift-usage
aws-security
aws-serverless
aws-storage
aws-well-architected-review
signing-in-to-aws
```

```
$ head ~/.claude/skills/aws-amplify/SKILL.md   (frontmatter)
name: aws-amplify
version: 3
```

```
$ aws configure agent-toolkit help 2>&1 | head -20
AGENT-TOOLKIT()

NAME
     agent-toolkit -

DESCRIPTION
     Set up AI coding agents with AWS skills and the AWS MCP Server.

     Supported agents are determined by the presence of configuration
     directories, such as ~/.kiro. Skills are installed globally in those
     configuration directories, not per project.

SYNOPSIS

        aws configure agent-toolkit

OPTIONS
     --yes (boolean) Skip all interactive prompts and accept defaults: select
     all detected agents, install default skills, configure the AWS MCP
     server, and enable automatic skill updates.
```

```
$ claude plugin list 2>&1 | head -40
Installed plugins:

  ❯ caveman@caveman
    Version: 2.7.0
    Scope: user
    Status: ✔ enabled
```

(The Amplify skill is installed as an Agent Toolkit skill in `~/.claude/skills`, not as a Claude Code plugin.)

## Reference files used

Plan 04-01, Task 1:

- ~/.claude/skills/aws-amplify/SKILL.md (Gen 3 or Gen 2 decision, Critical Rules, Backend Rules)
- ~/.claude/skills/aws-amplify/references/getting-started.md
- ~/.claude/skills/aws-amplify/references/core-app.md
- ~/.claude/skills/aws-amplify/references/core-routes.md
- ~/.claude/skills/aws-amplify/references/backend-start.md
- ~/.claude/skills/aws-amplify/references/backend-local-setup.md
- ~/.claude/skills/aws-amplify/references/backend-auth-config.md
- ~/.claude/skills/aws-amplify/references/agent-workflows.md

Plan 04-01, Task 2:

- ~/.claude/skills/aws-amplify/references/backend-local-run.md
- ~/.claude/skills/aws-amplify/references/backend-migrations-create.md
- ~/.claude/skills/aws-amplify/references/backend-auth-grants-rls.md
- ~/.claude/skills/aws-amplify/references/backend-auth-policies.md
- ~/.claude/skills/aws-amplify/references/backend-local-dev-server.md

Plan 04-01, Task 3:

- ~/.claude/skills/aws-amplify/references/backend-page-with-login.md (step 6, the check script)
- ~/.claude/skills/aws-amplify/references/backend-sdk-client.md
- ~/.claude/skills/aws-amplify/references/backend-sdk-auth.md
- ~/.claude/skills/aws-amplify/references/backend-auth-policies.md ("Testing policies")
- ~/.claude/skills/aws-amplify/references/backend-auth-data-api.md

## Commands run

### Task 1: credentials and name check (getting-started.md Step 1 / Option C)

```
$ aws amplifygen3 app list
The AWS Access Key Id needs a subscription for the service.
(exit 250; debug: GET https://amplifygen3.us-east-1.api.aws/apps -> 403 AccessDeniedException)

$ aws amplifygen3 app get --app deskmind
Failed to check app: The AWS Access Key Id needs a subscription for the service.
(exit 250)

$ aws sts get-caller-identity      -> Account 002118337836 (credentials valid, region us-east-1)
$ aws amplify list-apps --region us-east-1
An error occurred (UnauthorizedException) when calling the ListApps operation:
Please complete sign-up for your AWS Account and ensure a payment method has been added.
```

Result: the credentials work but the account has not finished AWS sign-up (no payment method), so
the Amplify services refuse every cloud call. `aws amplifygen3 create` (which creates the app in the
cloud) is therefore deferred. Per agent-workflows.md "Sequencing Rules", `local init` also writes
`amplify.jsonc` ("a project `local init` set up needs no `create`"), and backend-local-setup.md says
`local init` makes no cloud calls, so the backend is built on the local Docker stack and the cloud
app is created by the first `deploy` once the account is active.

### Task 1: scaffold the Gen 3 app and its backend (backend-start.md "Choosing the app shape")

The Gen 2 scaffold (`amplify/`, `@aws-amplify/backend*`, `aws-cdk-lib`, `constructs`, `aws-amplify`,
`@types/aws-lambda`) was removed first (SKILL.md: "Never mix the two CLIs"). With no
`amplify.jsonc` left, `local backend add` would fail `not_initialized` (backend-local-setup.md), so
the equivalent `local init --type fullstack` was used:

```
$ aws amplifygen3 local init --type fullstack --app deskmind
Installing @aws-amplifygen3/backend-client-js, @aws-amplifygen3/auth-js, @aws-amplifygen3/postgrest-js, @aws-amplifygen3/db-js...
{"ok": true, "data": {"app": "deskmind", "type": "fullstack", "config": "amplify.jsonc (created)",
 "client_sdk": "installed @aws-amplifygen3/backend-client-js, @aws-amplifygen3/auth-js, @aws-amplifygen3/postgrest-js, @aws-amplifygen3/db-js"},
 "next_steps": ["Add SQL files to migrations/", "aws amplifygen3 local run", "aws amplifygen3 deploy"]}
```

It wrote `amplify.jsonc` (deploy: `npm ci` / `npm run build` / `dist`, as Vite's row in
getting-started.md "Framework Adapters"), `migrations/`, `.secrets/db_password` and
`amplify.local.json`, and added `.secrets/` and `/amplify.local.json` to `.gitignore`.

Then `amplify.jsonc` was edited by hand, following the references:

- `"spa_fallback": "/index.html"` at the top level, no `"/*"` route (core-routes.md; `local init`
  drops it on a re-run, so it is put back after any re-run).
- `backend.auth`: `appName` "Deskmind", `"emailAndPassword": {"enabled": true}` (a block replaces the
  defaults whole), `trustedOrigins: ["http://localhost:5180"]` for the dev server `local run` does not
  start (backend-auth-config.md).
- `env.production.backend.auth`: the same block without the localhost origin (backend-local-setup.md).
- No `socialProviders` until client secrets exist (`local run` would fail `missing_client_secret`).

`npm install` and `npm run build` pass with the Gen 2 deps gone.

### Task 2: migrations and the local stack (backend-migrations-create.md, backend-local-run.md)

Each file was created by the CLI (Backend Rule 2; never hand-named), and its SQL written before any
`local run` or `apply` (an empty file would apply and then be uneditable):

```
$ aws amplifygen3 local migration create --description "create teams"
{"ok": true, "data": {"filename": "20261219092110_create_teams.sql"}, "next_steps": ["Edit migrations/20261219092110_create_teams.sql with your SQL", "aws amplifygen3 local migration apply"]}
$ aws amplifygen3 local migration create --description "create tasks"
{"ok": true, "data": {"filename": "20261219092112_create_tasks.sql"}, ...}
$ aws amplifygen3 local migration create --description "create decisions"
{"ok": true, "data": {"filename": "20261219092114_create_decisions.sql"}, ...}
```

```
$ nohup aws amplifygen3 local run > local-run.log 2>&1 &      (background, as backend-local-run.md says for agents)
{"ok": true, "info": "Pulling the local backend image..."}
{"ok": true, "info": "Verified the local backend image 1.2.1 (sha256:760a68b2...)", "data": {"image": {"version": "1.2.1", "revocation_checked": true, "source": "public.ecr.aws/k2e6k2x7/local"}}}
{"ok": true, "info": "Pulling the Mailpit image..."}
{"ok": true, "info": "Starting the local backend (deskmind-f0be21)..."}
{"ok": true, "info": "Applied 3 pending migrations"}
{"ok": true, "info": "Local backend is running", "data": {"endpoint": "http://localhost:3001", "publishable_key": "hpk_v1.local", "db_url": "postgresql://amplify_admin@localhost:5433/amplify", "gui_url": "http://localhost:54323", "container": "amplify_deskmind-f0be21", "mail": {"status": "running", "ui": "http://localhost:8025"}, "migrations_applied": 3}}
{"ok": true, "info": "Starting frontend dev server on port 5173: npm run dev -- --port 5173 --strictPort", ...}
error when starting dev server: Plugin: vite:command-lock
  Error: Found another Vite dev process for this project at http://localhost:5180/
```

The backend stayed up. The second Vite was refused because the project's own dev server already
runs on :5180 (not started by `local run`), which is why `backend.auth.trustedOrigins` lists
`http://localhost:5180` (backend-auth-config.md). Preflight check from backend-local-dev-server.md:

```
$ curl -si -X OPTIONS -H 'Origin: http://localhost:5180' -H 'Access-Control-Request-Method: GET' http://localhost:3001/auth/get-session
HTTP/1.1 200 OK
access-control-allow-origin: http://localhost:5180
```

```
$ aws amplifygen3 local migration list
applied: 20261219092110_create_teams, 20261219092112_create_tasks, 20261219092114_create_decisions; pending: []  (drift: null for each)

$ aws amplifygen3 local db lint --level error --fail-on error
[]      (exit 0)

$ aws amplifygen3 local db lint --schema public,private
[]      (exit 0: no function_search_path_mutable warning for the private helpers)

$ aws amplifygen3 local db query "select relname, relrowsecurity from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r'"
[{"relname": "tasks", "relrowsecurity": "t"}, {"relname": "teams", "relrowsecurity": "t"}, {"relname": "team_members", "relrowsecurity": "t"}, {"relname": "decisions", "relrowsecurity": "t"}]

$ aws amplifygen3 local status --output json
{"ok": true, "data": {"project": "deskmind-f0be21", "local": "running", "endpoint": "http://localhost:3001", "publishable_key": "hpk_v1.local", "services": {"gateway": "healthy", "db": "healthy", "auth": "healthy"}, "mail": {"status": "running", "ui": "http://localhost:8025"}}}
```

### Task 3: SDK policy check (backend-auth-policies.md "Testing policies")

`scripts/check-teams.mjs` follows the shape of backend-page-with-login.md step 6: SDK only
(`createClientFromEnv()`, one client per user, no raw `fetch`), password from `CHECK_LOGIN_PASSWORD`
(a fresh `openssl rand` value per run, never written down). The user approved throwaway
`check-*@example.com` users on 2026-12-19 (recorded in STATE.md).

```
$ AMPLIFY_BACKEND_URL=$(jq -r .local.endpoint amplify.local.json) AMPLIFY_BACKEND_PUBLISHABLE_KEY=hpk_v1.local \
  CHECK_LOGIN_PASSWORD (a fresh openssl rand value, not logged) node scripts/check-teams.mjs
test user: check-a-1797672277461@example.com
test user: check-b-1797672277461@example.com
{
  bTasksBefore: 0,
  bTeamsBefore: 0,
  bWriteBefore: 'WRITE_CONFLICT',
  badJoin: 'P0002',
  bTasksAfter: 1,
  decisions: 1,
  bMembers: 2,
  anonTasks: '42501',
  anonJoin: '42501'
} OK
(exit 0; a second run for the plan's verify step also printed OK, users check-*-1797672295050@example.com)

$ aws amplifygen3 local backend user delete --email check-a-1797672277461@example.com --yes
✓ Deleted sign-in user check-a-1797672277461@example.com from the local stack at http://localhost:3001
$ aws amplifygen3 local backend user get --email check-a-1797672277461@example.com
No sign-in user has the email 'check-a-1797672277461@example.com'.   (exit 249)
$ aws amplifygen3 local backend user delete --email check-b-1797672277461@example.com --yes
✓ Deleted sign-in user check-b-1797672277461@example.com from the local stack at http://localhost:3001
$ aws amplifygen3 local backend user get --email check-b-1797672277461@example.com
No sign-in user has the email 'check-b-1797672277461@example.com'.   (exit 249)
$ aws amplifygen3 local backend user delete --email check-a-1797672295050@example.com --yes   -> Deleted
$ aws amplifygen3 local backend user delete --email check-b-1797672295050@example.com --yes   -> Deleted

$ aws amplifygen3 local db query "select (select count(*) from public.teams) teams, (select count(*) from public.tasks) tasks, ..."
[{"teams": "0", "tasks": "0", "decisions": "0", "members": "0"}]     (the script deletes its team; rows cascade)

$ aws amplifygen3 local db lint --level performance
[]      (no auth_rls_initplan or multiple_permissive_policies findings)
```

## Backend built with the skill

Migrations (all created with `local migration create`, applied by `local run`):

| File | What it holds |
|------|---------------|
| `migrations/20261219092110_create_teams.sql` | schema `private`; `teams`, `team_members`; `private.my_team_ids()`; `public.join_team(text, text)` |
| `migrations/20261219092112_create_tasks.sql` | `private.touch_row()` trigger; `tasks` (team-scoped key, tombstones) |
| `migrations/20261219092114_create_decisions.sql` | `decisions` (unique `team_id, local_key` for upserts) |

Which skill rule each choice follows:

- **Backend Rule 2** (schema changes are new files): every file named by `local migration create`;
  SQL written before the first `local run`; applied files are never edited (a fix would be a new file).
- **Backend Rule 3** (tables in `public`): all four tables are in `public`; helpers that the Data API
  must not serve are in a `private` schema of our own (backend-migrations-create.md rule 8).
- **Backend Rule 4** (grants + RLS + policies in the table's migration): each file grants its table,
  runs `enable row level security` and adds one policy per operation `to authenticated`, all using
  `(select auth.uid())`. No `using (true)`, no RLS disabled, nothing granted to `anon`. Lint at
  `--level error` and `--level performance` is clean, and `relrowsecurity` is `t` on all four tables.
- **"Members who see each other" pattern** (backend-auth-policies.md): a policy on `team_members`
  that reads `team_members` would recurse (`42P17`), so every membership check goes through
  `private.my_team_ids()`, a `security definer` SQL function with `set search_path = ''` that returns
  only the caller's own team ids, with `usage` on `private` and `execute` granted to `authenticated`.
- **"Public counts" definer in `public`** (backend-auth-policies.md, backend-auth-grants-rls.md
  SECURITY DEFINER bullet): `public.join_team` checks `auth.uid()`, normalizes the code, returns only
  the team's id and name, has `search_path = ''`, and is revoked from `public, anon` and granted to
  `authenticated` only. The check shows anon gets `42501` and an unknown code gets `P0002`.
- **Column grants** (backend-auth-grants-rls.md, first bullet): `grant insert (name), update (name)`
  on `teams` and `insert (team_id, display_name, role), update (display_name)` on `team_members`, so
  a client never picks a team's `id`, `join_code` or `created_by`, or changes its own `role`. Tasks use
  `(team_id, id)` as the key so a write can't probe another team's task ids.
- **Owner columns** (backend-migrations-create.md rule 10): `text not null default auth.uid()`,
  referencing `auth."user"(id) on delete cascade` where a row belongs to the user, with an index.
- **Testing policies** (backend-auth-policies.md): two users and signed out, through the SDK; test
  rows deleted by key (the team, whose rows cascade), test users deleted by email afterwards.
- **D-1**: no column holds a meeting note's text, a transcript, audio or task free-text notes; tasks
  keep only `source_note_title` and decisions only `note_title`.
- **Backend Rule 5 / Security**: `.secrets/` and `amplify.local.json` are gitignored; the only key in
  this log is the local stack's fixed `hpk_v1.local`.


## Plan 04-02: client sign-in, teams and sync (2026-12-19)

### Task 1: lazy backend client, account sessions, real Login

References read (skill root `~/.claude/skills/aws-amplify`):
- `SKILL.md` (Gen 3 Critical Rules and Backend Rules; Rule 5 publishable key in client code)
- `references/backend-page-with-login.md` steps 3-5 (Vite `define` for `AMPLIFY_BACKEND_URL` /
  `AMPLIFY_BACKEND_PUBLISHABLE_KEY`, no `server.port`, one lazy client, `getSession` on load)
- `references/backend-sdk-client.md` (`createClient(url, key)`, `{ data, error }`, error codes)
- `references/backend-sdk-auth.md` (`signUp.email` / `signIn.email` / `getSession` / `signOut`,
  `sessionStore`, cookie vs token mode, redirect code at the origin root, error codes, status 0)
- `references/backend-auth-signin.md` (`signIn.social`, `PROVIDER_NOT_FOUND`, `auth.getMethods()`)
- SDK types: `@aws-amplifygen3/auth-js` `AuthMethods.social: { id, name }[]`, `signIn.social`
  returns `{ data: { provider, url } }`, redirect code parameter `amplifygen3_code`.

Commands:
- `aws amplifygen3 local status` (stack `deskmind-f0be21` running, gateway/db/auth healthy)

What follows the skill: the SDK is created once per session store in `src/lib/cloud/backend.ts`
(the only importer, via `import()`), with no `authMode` so the local stack uses cookie mode and a
deployment token mode; `vite.config.ts` inlines only the URL and publishable key, falling back to
`amplify.local.json` for the dev server only; `main.tsx` creates the client at the root when the
redirect code is present.

### Task 2: teams (create, join by code, copy code, members, leave)

References read: `references/backend-sdk-client.md` (`from().insert().select().single()`, `rpc`,
`P0002` / `WRITE_CONFLICT` codes, `[]` is not an error), `references/backend-auth-data-api.md`
(query patterns). `src/lib/cloud/teams.ts` takes the client as a parameter, inserts only the
granted columns (`teams.name`; `team_members.team_id, display_name, role`) and joins through
`rpc('join_team')`, as the 04-01 policies require.

### Task 3: sync, guest-to-account migration, team decisions

References read: `references/backend-sdk-client.md` (`upsert(rows, { onConflict })`, at most
1,000 rows per read so pulls page with `order` + `range`, `[]` from a policy is not an error),
`references/backend-auth-data-api.md` ("Upsert" needs SELECT + INSERT + UPDATE grants and
policies, which the 04-01 migrations give `tasks` and `decisions`; no DELETE, so deletes are
tombstones), `references/backend-page-with-login.md` step 6 (check the page in a headless browser
with throwaway users, delete each one afterwards), `references/backend-auth-users.md` (user delete).

Commands:
- `aws amplifygen3 local status`
- `aws amplifygen3 local db query "select ... from public.tasks ..."` (debugging the browser check)
- `aws amplifygen3 local db query "select email from auth.\"user\" where email like 'check-%@example.com'"`
- `aws amplifygen3 local backend user delete --email check-{a,b}-<stamp>@example.com --yes` (14 users,
  7 runs of the two-browser check; all deleted, then `teams`, `team_members`, `tasks`, `decisions`
  all 0 rows)

Two-browser check (headless Chrome, two separate contexts, :5180 dev server against the local
stack): 15/15 passed. Guest keeps 2 notes and 8 tasks after sign-up; team auto-created; join code
copied from the Team panel; invalid and unknown codes rejected inline; B joins; A's former guest tasks
reach B; A's new task appears in B's Doing column in 10.5 s without a reload and B's move to Done reaches A
in 11.6 s; B's on-device extraction decision shows on A's Decisions page under "From your team";
session survives reload; 83 backend requests checked and none carried a note body, task notes or
an extraction; the password went only to `/auth`.

## Plan 04-04: Whisper weights from our own origin (D-5) and the accountability digest (D-4)

### Task 1: Whisper weights served from Deskmind's own origin, pinned and hash-checked

References read: `references/deployment-deploy.md` (the upload skips `.gitignore` paths, so the
gitignored `public/models/` is never uploaded and the build service fetches it; `deploy.build` runs
server-side), `references/troubleshooting-runtime.md` ("Deployment Limits": build time 15 to 60
minutes, the ~41 MB fetch takes under a minute), `references/core-app.md` (the `deploy` block).

`amplify.jsonc` `deploy.build` is now `node scripts/fetch-whisper.mjs && npm run build`. The file
list was taken from a logged load of the q8 pipeline (7 files); the two ONNX hashes were
cross-checked against the Hugging Face LFS sha256 for revision 794207fe. Local headless Chrome
recording on :5180: every model request went to `http://127.0.0.1:5180/models/onnx-community/whisper-tiny.en/...`
(all 200), zero requests to huggingface.co, 3 tasks and 1 decision found.

No `aws amplifygen3` command ran: the AWS account is not activated yet (every service returns
SubscriptionRequired), so the preview redeploy and the live network check are pending.

### Task 2: digest stack in infra/digest (EventBridge Scheduler, Lambda, SES)

References read: `aws-amplify/references/backend-sdk-admin.md` (service_role via
`createClient(url, { awsCredentialsProvider })`, `createServerAdmin({ baseUrl: <url>/auth })`
`getUser`, `emailVerified`, SigV4 region from `AWS_REGION`, `amplifygen3:Connect`),
`aws-amplify/references/backend-auth-data-api.md` ("Calling as service_role"; reads cap at 1,000
rows, so the handler pages with `order` + `range`), `aws-amplify/references/backend-endpoint.md`,
`aws-amplify/references/troubleshooting-runtime.md` (nothing invokes the app on a schedule; run
scheduled work from outside), `aws-amplify/references/logs.md` and `integration-custom.md` (branch
ARN format `arn:aws:amplifygen3:<region>:<account>:app/<app>/environment/<env>/branch/<name>`),
`aws-cdk/SKILL.md` and `aws-cdk/references/bootstrap-and-project-setup.md` (TypeScript app,
`cdk.json` `app`, bootstrap per account and region; `cdk.json` runs `node bin/digest.ts` with
Node's built-in TypeScript support instead of tsx, so no extra dependency).

Checks: 13 node tests pass, `npx tsc --noEmit -p .` and `npx cdk synth` pass (run with AWS config
files pointed at /dev/null so no AWS call was made). The template has AWS::Scheduler::Schedule
(`cron(0 13 * * ? *)` UTC, flexible window OFF), AWS::Lambda::Function (nodejs24.x, 256 MB, 60 s)
and IAM policies with `amplifygen3:Connect` and `ses:SendEmail`. The bundled handler ran once
against the local backend (`http://localhost:3001`, service_role with placeholder signing) and
read `team_members` and `tasks` without error (0 rows, so no SES call).

Not run: `cdk bootstrap`, `cdk deploy`, `aws sesv2 create-email-identity` (account not activated).

## Agent Toolkit for AWS setup (2026-12-19)
Followed https://raw.githubusercontent.com/aws/agent-toolkit-for-aws/refs/heads/main/setup-instructions/setup.md:
- Prerequisites: uv present (~/.local/bin/uv); AWS CLI aws-cli/2.44.3.
- Login: `aws login --region us-east-1` (profile default); `aws sts get-caller-identity` returns account 002118337836.
- Toolkit: `aws agent-toolkit list-available-skills --region us-east-1 --profile default` returns the skill catalog (incl. aws-amplify); skills installed in ~/.claude/skills.
- MCP: the aws-mcp server (`uvx mcp-proxy-for-aws-cli@latest https://aws-mcp.us-east-1.api.aws/mcp`) is configured for Claude Code, with env `AWS_MCP_PROXY_PROFILES=default` added as the guide requires.
- Rules: the AWS agent rules were appended to CLAUDE.md between the BEGIN/END AWS Agent Toolkit markers.

## First deployment to AWS (2026-12-24)
Account 002118337836, region us-east-1, Free account plan, Amplify Basic plan. References read:
`aws-amplify/SKILL.md`, `backend-deploy.md`, `core-routes.md`, `domains.md`, `backend-auth-users.md`,
`backend-auth-signup-email.md`.

```
$ aws amplifygen3 deploy --env preview
✓ Migrations applied in 23s (7 applied)
✓ Deployment succeeded! (1m 02s)
✓ Backend READY on branch source-upload: 7 migrations applied; /health answers 200 after 1s
$ aws amplifygen3 db lint --env preview
(0 rows)
```

Checks against the deployed backend, with throwaway `check-*@example.com` users made by
`aws amplifygen3 backend user create` and deleted afterwards:
- `scripts/check-teams.mjs`: OK. A second user sees 0 tasks before joining the team and 1 after; writes
  from outside the team, forged authors, a changed join code and signed-out reads are all refused.
- In a browser: sign in, close and reopen (still signed in), sign out, wrong password refused, sign in
  again (same account), sign in from a second browser (the task arrives from the database).
- Sign-up asks for email confirmation before the first sign-in.
- `aws amplifygen3 var set DESKMIND_ORIGIN ... --env preview`, redeployed: the extension download is
  built for the deployed address.

## Production launch (2026-12-25)
```
$ aws amplifygen3 var set DESKMIND_ORIGIN https://deskmind.amplify.app --env production
$ aws amplifygen3 deploy --env production
✓ Migrations applied in 23s (7 applied)
✓ Deployment succeeded! (54s)
✓ Backend READY on branch production: 7 migrations applied; /health answers 200 after 1s
✓ https://deskmind.amplify.app answers 200 after 3s
$ aws amplifygen3 db lint --env production
(0 rows)
```

Checked on https://deskmind.amplify.app with throwaway `check-*@example.com` users, deleted afterwards:
sign in, close and reopen, sign out, wrong password refused, sign in again, and a task made in one
browser arriving in a second one 3 to 4 seconds after signing in there. The first sign-in right after the launch, with
other checks running at the same time, took longer than 12 seconds; later ones took about 5.
