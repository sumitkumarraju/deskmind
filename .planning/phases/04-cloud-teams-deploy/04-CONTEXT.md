# Phase 4: Cloud Teams & Deploy - Context

**Gathered:** 2026-12-19
**Source:** user decision. The hackathon gates must be cleared first (disqualification risk), before Phase 3.2 polish. Rules reviewed 2026-12-19; projects are due January 15, 2027.

## Hackathon gates this phase must satisfy (locked)
- G-1 Agent Toolkit proof: the Amplify plugin (`aws-amplify@agent-plugins-for-aws`, from the awslabs/agent-plugins marketplace) and the Agent Toolkit (`aws configure agent-toolkit`, AWS CLI >= 2.35, installed: 2.44.3) are installed and USED to build the backend. Capture proof: terminal logs and screenshots in `docs/proof/` (plugin list, skill invocations, generated backend).
- G-2 Built on Amplify Gen 2 within the AWS free tier; document the running cost in the README (target $0/month at hackathon scale).
- G-3 Live public URL on Amplify Hosting; SPA deep-link rewrites (`/app/*`, `/login`) return index.html; the app works for anonymous judges.
- G-4 Public GitHub repo with a README that lets someone else run it. The push happens only after the user's explicit go-ahead.

## Design (locked): privacy-preserving team sync, AWS-native
- D-1 Meeting audio and transcripts NEVER leave the device (unchanged promise). Only structured outcomes sync: tasks, decisions, commitment threads, blockers, owners and dates. Note bodies stay local unless the user explicitly shares a note.
- D-2 Auth: Amplify Auth (Cognito) with Google sign-in plus email. Replaces the local session stub in src/lib/session.ts while keeping the same API. "Remember me on this device" maps to Cognito refresh tokens; guest mode stays available.
- D-3 Data: Amplify Data (AppSync + DynamoDB) with owner/team authorization. Team, Membership (join code), Task, Decision, CommitmentThread. Real-time subscriptions update the board live for teammates. Guest-to-account migration uploads local outcomes on first sign-in (WS-11).
- D-4 Accountability digest: an Amplify Function (Lambda) on an EventBridge schedule (daily) emails each member their slipped or overdue promises, newly blocked tasks and decisions that drifted, via Amazon SES (sandbox for verified addresses at hackathon scale). Unsubscribe toggle in settings.
- D-5 The Whisper model weights are served from our own Amplify Hosting/S3 + CloudFront instead of huggingface.co, so recording makes no third-party requests at all. Keep the pinned revision and verify file hashes.
- D-6 Everything stays inside the free tier; no Bedrock or other paid AI.

## Needs from the user (blocking)
1. An AWS account (with a builder.aws.com profile; confirm country eligibility in the Rules).
2. Sign the AWS CLI in (`aws configure sso` or `aws login`) in their own terminal.
3. In Claude Code: `/plugin marketplace add awslabs/agent-plugins`, then `/plugin install aws-amplify@agent-plugins-for-aws`.
4. Google OAuth client ID and secret (Google Cloud console) for Cognito Google sign-in.
5. Approval to create a public GitHub repo and push.
