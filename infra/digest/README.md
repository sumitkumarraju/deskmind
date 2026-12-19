# Deskmind daily digest (infra/digest)

Once a day, every Deskmind team member gets an email listing their own tasks that are:

- **Slipped:** more than 2 days past their due date. The server keeps no history of due-date changes, so "slipped" is defined by how late the task is.
- **Overdue:** 1 or 2 days past their due date.
- **Blocked:** waiting on another open task of the same team.

A task is matched to a member when its assignee equals the member's display name in that team, ignoring case and surrounding spaces. Members with nothing to report get no email. Each email contains only task titles, due dates and source note titles. Note bodies never reach the server at all.

This is a separate CDK app with its own `package.json`. It is not part of the web app's build, tests or Amplify upload (`infra/` is in `.amplifyignore`). Amplify Gen 3 runs nothing on a schedule, so scheduled work has to run outside the app.

## How it works

```
EventBridge Scheduler (cron(0 13 * * ? *), UTC, flexible window off)
   -> Lambda (Node.js 24, arm64, 256 MB, 60 s timeout; no public endpoint)
        -> Amplify Gen 3 backend Data API as service_role (SigV4 from the function's role, no key)
             reads team_members and open tasks, 1,000 rows per page
        -> backend auth admin: getUser for each member's address (verified addresses only)
        -> Amazon SES v2 SendEmail, one email per member
```

| File | Purpose |
|------|---------|
| `src/digest.ts` | Pure digest builder and run loop (`buildDigests`, `runDigest`, `readAll`) |
| `src/digest.test.ts` | node:test coverage of the rules above, paging, skipping and error handling |
| `src/handler.ts` | Lambda entry: wires the backend client, the auth admin and SES into `runDigest` |
| `lib/digest-stack.ts` | Function, log group (30-day retention), scheduler role, schedule, IAM |
| `bin/digest.ts` | CDK app; reads the context values and checks them |

### Permissions (least privilege)

- Function role: `amplifygen3:Connect` on the Deskmind backend branch ARN only. `ses:SendEmail` only with `ses:FromAddress` equal to the configured sender. Read-only `ses:GetAccount` and `ses:GetEmailIdentity`, used to detect the SES sandbox and skip recipients that are not verified identities. Basic Lambda logging.
- Scheduler role: assumable only by `scheduler.amazonaws.com` from this account, and allowed only `lambda:InvokeFunction` on this function.
- No AWS access key exists in this folder, the app or any environment variable. The function signs with its execution role (`fromNodeProviderChain`).
- Logs contain counts and error names only, never email addresses or task text.

## Cost

All of it runs on services with an AWS free tier or pay-per-use pricing, at one invocation per day. Check the current terms on each pricing page:

- AWS Lambda: https://aws.amazon.com/lambda/pricing/
- Amazon EventBridge Scheduler: https://aws.amazon.com/eventbridge/pricing/
- Amazon SES: https://aws.amazon.com/ses/pricing/
- Amazon CloudWatch Logs: https://aws.amazon.com/cloudwatch/pricing/

SES stays in the sandbox, so it can send only to verified addresses.

## Deploy

Requires Node.js 22 or later and the AWS CLI signed in to the account that owns the backend.

1. Install (inside this folder):

   ```bash
   cd infra/digest
   npm install
   npm test          # digest rules
   npx tsc --noEmit -p .
   ```

2. Verify the SES identities (SES sandbox: the sender and every recipient must be verified):

   ```bash
   aws sesv2 create-email-identity --email-identity <sender address> --region us-east-1
   aws sesv2 create-email-identity --email-identity <recipient address> --region us-east-1
   # click the link AWS emails to each address, then check:
   aws sesv2 get-email-identity --email-identity <address> --region us-east-1   # VerifiedForSendingStatus: true
   ```

3. Find the backend URL and, if you want the tightest scope, the branch ARN:

   ```bash
   aws amplifygen3 backend info -e production --output json   # BackendUrl (use preview if there is no production)
   aws amplifygen3 branch get --name <branch> -e production   # ARN: line
   ```

4. Bootstrap CDK once per account and region, then deploy:

   ```bash
   npx cdk bootstrap aws://002118337836/us-east-1
   npx cdk deploy -c backendUrl=<BackendUrl> -c sender=<sender address> -c env=production [-c backendArn=<branch ARN>]
   ```

   Without `backendArn`, `amplifygen3:Connect` is scoped to every branch of `app/deskmind/environment/<env>` in this account and region. `env` defaults to `preview`.

   To preview the template without deploying: `npx cdk synth -c backendUrl=https://example.invalid -c sender=noreply@example.invalid`.

## Run it once

```bash
aws lambda invoke --function-name <FunctionName from the stack outputs> /tmp/digest.json && cat /tmp/digest.json
# {"digests":1,"sent":1,"noVerifiedEmail":0,"sandboxSkipped":0,"failed":0}
```

Recent log lines: `aws logs tail <LogGroupName from the stack outputs> --since 1h`.

## Remove

Ask the project owner before destroying anything. Then:

```bash
npx cdk destroy
```

This deletes the schedule, function, roles and log group. SES identities are kept; delete them with `aws sesv2 delete-email-identity --email-identity <address>` if they are no longer needed.
