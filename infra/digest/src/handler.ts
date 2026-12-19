// Lambda entry of the daily digest (D-4), invoked only by EventBridge Scheduler (no public endpoint).
// Reads team data as service_role: a SigV4 signature from this function's execution role
// (amplifygen3:Connect on the backend), no key. Server-side only; nothing here reaches a browser,
// and no AWS access key exists anywhere (fromNodeProviderChain uses the Lambda role, T-04-22).
import { createClient } from '@aws-amplifygen3/backend-client-js';
import { createServerAdmin } from '@aws-amplifygen3/auth-js/server';
import { GetAccountCommand, GetEmailIdentityCommand, SendEmailCommand, SESv2Client } from '@aws-sdk/client-sesv2';
import { fromNodeProviderChain } from '@aws-sdk/credential-providers';
import { readAll, runDigest, utcToday, type DigestMember, type DigestTask, type RunResult } from './digest.ts';

function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set`);
  return v;
}

export async function handler(): Promise<RunResult> {
  const backendUrl = required('BACKEND_URL').replace(/\/+$/, '');
  const sender = required('SENDER');
  const credentials = fromNodeProviderChain();
  const db = createClient(backendUrl, { awsCredentialsProvider: credentials });
  const admin = createServerAdmin({ baseUrl: `${backendUrl}/auth`, awsCredentialsProvider: credentials });
  const ses = new SESv2Client({});

  return runDigest({
    today: utcToday(),
    log: (msg) => console.log(msg),
    listMembers: () =>
      readAll<DigestMember>(async (from, to) => {
        const { data, error } = await db
          .from('team_members')
          .select('team_id,user_id,display_name')
          .order('team_id')
          .order('user_id')
          .range(from, to);
        if (error) throw new Error(`team_members read failed: ${error.code ?? ''} ${error.message}`);
        return (data ?? []) as DigestMember[];
      }),
    listOpenTasks: () =>
      readAll<DigestTask>(async (from, to) => {
        const { data, error } = await db
          .from('tasks')
          .select('team_id,id,title,status,assignee,due,blocked_by,source_note_title,deleted_at')
          .neq('status', 'done')
          .is('deleted_at', null)
          .order('team_id')
          .order('id')
          .range(from, to);
        if (error) throw new Error(`tasks read failed: ${error.code ?? ''} ${error.message}`);
        return (data ?? []) as DigestTask[];
      }),
    verifiedEmail: async (userId) => {
      const { data, error } = await admin.getUser({ id: userId });
      if (error) throw new Error(`getUser failed: ${error.code ?? 'unknown'}`);
      const user = data.user;
      return user?.email && user.emailVerified === true ? user.email : null;
    },
    sesSandbox: async () => {
      const account = await ses.send(new GetAccountCommand({}));
      return account.ProductionAccessEnabled !== true;
    },
    sesVerified: async (email) => {
      try {
        const id = await ses.send(new GetEmailIdentityCommand({ EmailIdentity: email }));
        return id.VerifiedForSendingStatus === true;
      } catch (e) {
        if (e instanceof Error && e.name === 'NotFoundException') return false;
        throw e;
      }
    },
    send: async (to, d) => {
      await ses.send(
        new SendEmailCommand({
          FromEmailAddress: sender,
          Destination: { ToAddresses: [to] },
          Content: {
            Simple: {
              Subject: { Data: d.subject, Charset: 'UTF-8' },
              Body: { Text: { Data: d.text, Charset: 'UTF-8' } },
            },
          },
        }),
      );
    },
  });
}
