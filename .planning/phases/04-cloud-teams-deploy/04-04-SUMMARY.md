---
phase: 04-cloud-teams-deploy
plan: 04
subsystem: speech-hosting, digest-infra
status: partial (code complete; cloud steps pending AWS account activation)
tags: [d-5, d-4, whisper, supply-chain, cdk, eventbridge-scheduler, lambda, ses]
requires: [04-02 local Gen 3 backend and schema; 04-03 deploy (not yet live, account not activated)]
provides:
  - scripts/whisper-manifest.json (pinned revision, 7 files, sha256 + size)
  - scripts/fetch-whisper.mjs (build-time fetch, hash check, fails the build on mismatch)
  - whisper.worker.ts loads weights only from /models/ on our own origin
  - infra/digest CDK app (Scheduler -> Lambda -> Data API as service_role -> SES), synthesizes, not deployed
affects: [04-03 deploy (build now runs fetch-whisper first; ~43 MB more in dist/)]
tech-stack:
  added: [infra/digest only: aws-cdk-lib, constructs, @aws-amplifygen3/backend-client-js, @aws-amplifygen3/auth-js, @aws-sdk/client-sesv2, @aws-sdk/credential-providers; dev aws-cdk, typescript, esbuild, @types/node]
  patterns: [build-time fetch with committed hash manifest, weights gitignored and never uploaded, pure digest builder with injected run deps, CDK app run by Node's built-in TS support]
key-files:
  created: [scripts/fetch-whisper.mjs, scripts/whisper-manifest.json, scripts/whisper-manifest.test.ts, .amplifyignore, infra/digest/package.json, infra/digest/package-lock.json, infra/digest/tsconfig.json, infra/digest/cdk.json, infra/digest/bin/digest.ts, infra/digest/lib/digest-stack.ts, infra/digest/src/handler.ts, infra/digest/src/digest.ts, infra/digest/src/digest.test.ts, infra/digest/README.md]
  modified: [src/speech/whisper.worker.ts, package.json, amplify.jsonc, .gitignore, README.md, THIRD_PARTY_NOTICES.md, docs/proof/agent-toolkit-log.md]
key-decisions:
  - "Whisper weights are fetched at build from revision 794207fe and checked against a committed sha256 manifest; public/models/ is gitignored, so it is neither committed nor uploaded, and the Amplify build fetches it"
  - "Digest categories do not overlap for lateness: overdue = 1-2 days late, slipped = more than 2 days late; blocked is listed separately and can overlap"
  - "One digest email per user across all their teams; logs carry counts and error names only"
  - "ses:SendEmail is granted on the account's identities with ses:FromAddress pinned to the sender, because the SES sandbox also authorizes each recipient identity"
  - "amplifygen3:Connect defaults to app/deskmind/environment/<env>/branch/* (no CLI access to read the exact branch ARN); -c backendArn narrows it"
requirements-completed: []
duration: 40min
completed: 2026-12-19
---

# Phase 4 Plan 04: Whisper weights from our own origin, and the digest stack (deploy pending) Summary

**The Whisper tiny.en weights now come only from Deskmind's own origin. They are fetched at build time from a pinned revision and checked against a committed sha256 manifest, and a headless recording on :5180 made zero requests to huggingface.co. The daily digest (EventBridge Scheduler, Lambda, backend Data API as service_role, SES) is written, tested and synthesizes in `infra/digest/`. It is NOT deployed, because AWS account 002118337836 is not activated yet.**

## Accomplishments

- **D-5 manifest:** I logged a q8 pipeline load to get the exact file list: 7 files (`config.json`, `generation_config.json`, `preprocessor_config.json`, `tokenizer.json`, `tokenizer_config.json`, `onnx/encoder_model_quantized.onnx`, `onnx/decoder_model_merged_quantized.onnx`, 43.5 MB in total). The sha256 of each file is in `scripts/whisper-manifest.json`. The two ONNX hashes match Hugging Face's LFS sha256 for that revision.
- **fetch-whisper:** has no dependencies. It skips files that already verify and downloads the rest from `huggingface.co/<model>/resolve/<revision>/<path>` (3 attempts). It writes through `.part` and rename. A hash or size mismatch, an HTTP error or an unsafe path throws, and the CLI exits 1. `npm run fetch-whisper` is the alias, and `amplify.jsonc` `deploy.build` is `node scripts/fetch-whisper.mjs && npm run build`.
- **Worker:** sets `allowRemoteModels = false`, `allowLocalModels = true` and `localModelPath = '/models/'`. transformers 4.3.2 requests `/models/onnx-community/whisper-tiny.en/<file>` (the revision is not part of the local path). The browser Cache API keys on the local path.
- **Local smoke** (headless Chrome, :5180, fake mic WAV, `--disable-features=AudioServiceOutOfProcess,AudioServiceSandbox`): all model requests went to `http://127.0.0.1:5180/models/...` and returned 200. There were 0 requests to huggingface.co and no 404s for optional files. The recording was transcribed and found 3 tasks and 1 decision. The only other host was the local backend `localhost:3001/auth/methods`.
- **D-4 digest:** `src/digest.ts` holds the pure `buildDigests`, `readAll` (1,000-row pages) and `runDigest` (injected deps; a failure for one member is counted and does not stop the run; recipients without a verified address are skipped; in the SES sandbox, recipients that are not verified identities are skipped). `src/handler.ts` wires `createClient(BACKEND_URL, { awsCredentialsProvider: fromNodeProviderChain() })`, `createServerAdmin(.../auth).getUser` and SESv2. The stack has a Node 24 arm64 Lambda (256 MB, 60 s, ESM bundle including the SDK, 30-day log group), a scheduler role that can only `lambda:InvokeFunction` this function, and a `CfnSchedule` running `cron(0 13 * * ? *)` UTC with the flexible window OFF. The stack outputs FunctionName, ScheduleName and LogGroupName.
- **Local end-to-end read:** the bundled handler ran against the local backend as service_role and read `team_members` and `tasks` without error. Both tables were empty, so it made no SES call.

## Task Commits

1. Task 1, Whisper weights from our own origin, pinned and hash-checked: `c03d434`
2. Task 2, digest CDK stack with tested digest logic: `97f7b9b`
3. Task 3 (checkpoint: SES identities, deploy, test email): **pending**, not started

## Pending (needs the AWS account activated; every service currently returns SubscriptionRequired)

1. **Task 1 step 7:** redeploy preview (`aws amplifygen3 deploy --app deskmind`). Then repeat the network check on the live Visit URL: model files from the site origin, 0 requests to huggingface.co. This also depends on 04-03 deploying in the first place. A production redeploy needs a fresh yes from the user.
2. **Task 3 (human-action checkpoint):** the user provides the sender and recipient addresses. Then `aws sesv2 create-email-identity` for each, the user clicks the verification links, and `get-email-identity` should show VerifiedForSendingStatus true. Next: `npx cdk bootstrap aws://002118337836/us-east-1`, `npx cdk deploy -c backendUrl=<backend info BackendUrl> -c sender=<sender> -c env=<production|preview> [-c backendArn=<branch ARN>]`, one overdue test task for a verified member, `aws lambda invoke`, and the user confirms the email arrived. Afterwards, delete the test task and user and log the stack outputs (no addresses) in docs/proof/agent-toolkit-log.md. If the user says "skip digest", record that instead.
3. Requirements SHIP-01 and WS-07 are not marked complete by this plan (both depend on the live deploy).

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Correctness] SES sandbox recipient authorization**
- Found during: Task 2
- Issue: in the SES sandbox, IAM authorizes `ses:SendEmail` against the recipient identity as well, so a grant on the sender identity alone would refuse every send.
- Fix: grant on the sender identity plus `identity/*`, with the condition `ses:FromAddress = sender`. Add read-only `ses:GetAccount` and `ses:GetEmailIdentity` so the handler can detect the sandbox and skip recipients that are not verified.
- Commit: 97f7b9b

**2. [Rule 2 - Security] Plain-text sanitizing of email content**
- Titles and note titles lose control characters and line breaks and are capped at 200 characters, so a task title cannot inject extra lines that look like headers. Logs carry counts and error names only, never addresses or error messages (an SES error message can contain an address).

**3. [Rule 3 - Blocking] No tsx dependency**
- The aws-cdk skill suggests `npx tsx bin/app.ts`, but tsx is not in the plan's dependency list. `cdk.json` runs `node bin/digest.ts` (Node 22.18+ strips TypeScript natively, with `erasableSyntaxOnly` in tsconfig).

**4. [Rule 2] README install step**
- `npm run fetch-whisper` is added to the README Install section, because recording does not work locally without the weights. Everything else works without them.

**5. Scope of amplifygen3:Connect**
- The plan asked for the backend ARN from `aws amplifygen3 app get`, which is unavailable right now. The default is scoped to `arn:aws:amplifygen3:<region>:<account>:app/deskmind/environment/<env>/branch/*` (tighter than account-wide), and `-c backendArn` narrows it at deploy.

**6. `.amplifyignore` created**
- It did not exist before. It contains only `infra/`.

## Verification

- `node --test scripts/whisper-manifest.test.ts`: 8/8. `node --test src/speech/boundary.test.ts`: pass.
- Root `npm test`: 532/532, bundle budget 192.9 KB gzip (unchanged). One earlier full run had 1 failure that did not reproduce on 2 reruns; it looks like a pre-existing timing-sensitive test.
- `npx tsc -b`: 0. `npx vite build`: 0 (dist/models is 44 MB). `npm run lint`: 0 (only pre-existing warnings in src/components/ui).
- `git check-ignore public/models/x`: ignored. `git ls-files | grep -c '\.onnx$'`: 0.
- infra/digest: `node --test src/digest.test.ts` 13/13, `npx tsc --noEmit -p .` 0, and `npx cdk synth -c backendUrl=https://example.invalid -c sender=noreply@example.invalid` 0. The template has AWS::Scheduler::Schedule, AWS::Lambda::Function, and IAM policies with `amplifygen3:Connect`, `ses:SendEmail` and `lambda:InvokeFunction`.
- `grep -rn "AKIA\|aws_secret_access_key" infra/ --exclude-dir=node_modules --exclude-dir=cdk.out`: nothing. Without the excludes, the AWS SDK sources in the gitignored node_modules mention `aws_secret_access_key` as a config key name; no key exists.
- No AWS cloud call was made: synth ran with the AWS config files pointed at /dev/null.

## Known Stubs

None. The digest is complete code. Only its deployment is pending.

## Threat Flags

None beyond the plan's register. T-04-19 (manifest + fail on mismatch), T-04-20 (scoped IAM, no public trigger, scheduler role limited to invoking this one function), T-04-21 (whitelisted email text, verified own address, no addresses in logs) and T-04-22 (execution role, no keys) are implemented. T-04-23 is accepted, and the destroy steps are documented.

## Self-Check: PASSED
