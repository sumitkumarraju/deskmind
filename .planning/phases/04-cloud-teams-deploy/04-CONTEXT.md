# Phase 4: Cloud Teams & Deploy - Context

**Gathered:** 2026-12-19
**Source:** user decision. The hackathon gates must be cleared first (disqualification risk), before Phase 3.2 polish. Rules reviewed 2026-12-19; projects are due January 15, 2027.

## Hackathon gates this phase must satisfy (locked)
- G-1 Agent Toolkit proof: the Amplify plugin (`aws-amplify@agent-plugins-for-aws`, from the awslabs/agent-plugins marketplace) and the Agent Toolkit (`aws configure agent-toolkit`, AWS CLI >= 2.35, installed: 2.44.3) are installed and USED to build the backend. Capture proof: terminal logs and screenshots in `docs/proof/` (plugin list, skill invocations, generated backend).
- G-2 Built on Amplify (Gen 3, user choice) within the AWS free tier (the rules only require "Amplify free tier"); document the running cost in the README (target $0/month at hackathon scale).
- G-3 Live public URL on Amplify Hosting; SPA deep-link rewrites (`/app/*`, `/login`) return index.html; the app works for anonymous judges.
- G-4 Public GitHub repo with a README that lets someone else run it. The push happens only after the user's explicit go-ahead.

## Design (locked, Amplify Gen 3 chosen by user 2026-12-19)
Build with the AWS Agent Toolkit `aws-amplify` skill at ~/.claude/skills/aws-amplify. Executors READ its SKILL.md and the relevant references/*.md files and follow them exactly (Gen 3 Critical Rules and Backend Rules). Log every reference file used and every `aws amplifygen3` command run in docs/proof/agent-toolkit-log.md (the hackathon proof).
- D-0 Replace the unused Gen 2 scaffold: delete `amplify/` (backend.ts, auth, data, functions) and remove the `@aws-amplify/backend*`, `aws-cdk-lib`, `constructs` and `aws-amplify` deps (Gen 2/Gen 1 client libs). Never mix CLIs. Then `aws amplifygen3 create --name deskmind` (Vite SPA, keep the existing build), then `local init`/`local backend add` for the fullstack backend.
- D-1 Meeting audio and transcripts NEVER leave the device (unchanged). Only structured outcomes sync: teams, memberships, tasks (title, owner, due, priority, status, blockedBy, sourceNoteTitle, never the note body), decisions (text, date, note title) and commitment links. Note bodies stay local.
- D-2 Sign-in: the Gen 3 backend auth (`amplify.jsonc` backend.auth) with email+password, Google and GitHub social providers (`${env:...}` secrets via `aws amplifygen3 var set --secret`). Client: `@aws-amplifygen3/backend-client-js` `createClient` with the injected publishable key. Replace the local stub in src/lib/session.ts, keeping its API (`isSignedIn`, `getSession`, sign out), the route guard, "Remember me" and guest mode. Login page buttons become real. Google/GitHub need client IDs from the user: build it so the app works with email only until the secrets exist, and buttons show "Coming soon" when the provider is not configured.
- D-3 Data: Postgres via `migrations/` (`local migration create`), tables in `public`, each with grants + RLS + policies using `(select auth.uid())`. Tables: teams, team_members (join code), tasks, decisions. Team members read/write their team's rows only. Sync: local store stays the source of truth offline; a sync module pushes/pulls outcomes for signed-in users, polling every ~10 s while visible (no realtime in Gen 3). Guest-to-account migration uploads local outcomes on first sign-in (WS-11).
- D-4 Accountability digest (OTHER AWS services, judges' "unexpected mix"): EventBridge Scheduler (daily) triggers a Lambda that queries the backend Data API with a server-side key and emails each member their slipped or overdue promises and blocked tasks via Amazon SES (sandbox, verified addresses). Deploy it with a small CDK or SAM stack in `infra/digest/`, free tier. Only if time allows after D-0..D-3 and hosting are live; keep it a separate plan.
- D-5 Whisper model weights: serve from our own Amplify-hosted origin (public/ or the s3 integration) instead of huggingface.co, pinned revision with hashes. Separate, lower-priority plan.
- D-6 Hosting: `aws amplifygen3 deploy` to `preview`; SPA routes (/app/*, /login) fall back to index.html (core-routes.md). A production deploy only after the user says yes (Critical Rule 3). Free (Basic) plan only.

## Needs from the user (blocking)
1. An AWS account (with a builder.aws.com profile; confirm country eligibility in the Rules).
2. Sign the AWS CLI in (`aws configure sso` or `aws login`) in their own terminal.
3. DONE: the Agent Toolkit skills (incl. aws-amplify) are installed in ~/.claude/skills; AWS CLI is signed in (account 002118337836, us-east-1); Docker is running.
4. Google OAuth client ID and secret (Google Cloud console) for Cognito Google sign-in.
5. Approval to create a public GitHub repo and push.
