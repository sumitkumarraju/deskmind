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

