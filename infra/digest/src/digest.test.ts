import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildDigests, daysBetween, readAll, runDigest, utcToday, type DigestMember, type DigestTask, type RunDeps } from './digest.ts';

const TODAY = '2026-12-19';
const T1 = 'team-1';
const T2 = 'team-2';

function task(p: Partial<DigestTask> & { id: string }): DigestTask {
  return { team_id: T1, title: `Task ${p.id}`, status: 'todo', assignee: null, due: null, blocked_by: [], source_note_title: null, deleted_at: null, ...p };
}

const members: DigestMember[] = [
  { team_id: T1, user_id: 'u-priya', display_name: 'Priya' },
  { team_id: T1, user_id: 'u-tomas', display_name: ' Tomas ' },
  { team_id: T1, user_id: 'u-empty', display_name: '' },
  { team_id: T2, user_id: 'u-priya', display_name: 'priya' },
];

test('daysBetween and utcToday', () => {
  assert.equal(daysBetween('2026-12-18', TODAY), 1);
  assert.equal(daysBetween('2026-11-30', TODAY), 19);
  assert.equal(daysBetween('2026-12-20', TODAY), -1);
  assert.equal(daysBetween(null, TODAY), null);
  assert.equal(daysBetween('soon', TODAY), null);
  assert.equal(utcToday(new Date('2026-12-19T23:30:00Z')), '2026-12-19');
});

test('overdue up to 2 days late, slipped beyond, nothing for today or later', () => {
  const tasks = [
    task({ id: 'a', assignee: 'Priya', due: '2026-12-18' }), // 1 day: overdue
    task({ id: 'b', assignee: 'Priya', due: '2026-12-17' }), // 2 days: overdue
    task({ id: 'c', assignee: 'Priya', due: '2026-12-16' }), // 3 days: slipped
    task({ id: 'd', assignee: 'Priya', due: TODAY }), // due today: nothing
    task({ id: 'e', assignee: 'Priya', due: '2026-12-25' }),
    task({ id: 'f', assignee: 'Priya' }), // no due date
  ];
  const [d] = buildDigests(tasks, members, TODAY);
  assert.equal(d.userId, 'u-priya');
  assert.equal(d.subject, 'Deskmind: 1 slipped, 2 overdue');
  assert.match(d.text, /Slipped \(more than 2 days past due\):\n- Task c \(due 2026-12-16\)/);
  assert.match(d.text, /Overdue:\n- Task b \(due 2026-12-17\)\n- Task a \(due 2026-12-18\)/);
  assert.ok(!/Task [def]\b/.test(d.text));
});

test('done and deleted tasks are ignored', () => {
  const tasks = [
    task({ id: 'a', assignee: 'Priya', due: '2026-12-01', status: 'done' }),
    task({ id: 'b', assignee: 'Priya', due: '2026-12-01', deleted_at: '2026-12-18T10:00:00Z' }),
  ];
  assert.deepEqual(buildDigests(tasks, members, TODAY), []);
});

test('assignee matches display_name trimmed and case-insensitively, only within the same team', () => {
  const tasks = [
    task({ id: 'a', assignee: '  TOMAS', due: '2026-12-18' }),
    task({ id: 'b', team_id: 'team-other', assignee: 'Tomas', due: '2026-12-18' }), // Tomas is not in team-other
    task({ id: 'c', assignee: '', due: '2026-12-18' }), // never matches the empty display name
  ];
  const out = buildDigests(tasks, members, TODAY);
  assert.deepEqual(out.map((d) => d.userId), ['u-tomas']);
  assert.match(out[0].text, /Task a/);
  assert.ok(!out[0].text.includes('Task b'));
});

test('blocked when blocked_by names an open task of the same team', () => {
  const tasks = [
    task({ id: 'fix', title: 'Fix the CSV import crash', assignee: 'Tomas', due: '2026-12-30', status: 'doing' }),
    task({ id: 'demo', title: 'Record the product demo', assignee: 'Priya', due: '2026-12-28', blocked_by: ['fix'], source_note_title: 'Weekly product sync' }),
    task({ id: 'old', assignee: 'Priya', status: 'done' }),
    task({ id: 'w1', assignee: 'Priya', blocked_by: ['old'] }), // blocker done: not blocked
    task({ id: 'w2', assignee: 'Priya', blocked_by: ['missing'] }), // unknown id
    task({ id: 'w3', team_id: T2, assignee: 'Priya', blocked_by: ['fix'] }), // 'fix' is in another team
    task({ id: 'w4', assignee: 'Priya', blocked_by: ['w4'] }), // self-reference
  ];
  const [d] = buildDigests(tasks, members, TODAY);
  assert.equal(d.subject, 'Deskmind: 1 blocked');
  assert.match(d.text, /Blocked:\n- Record the product demo \(due 2026-12-28, from "Weekly product sync"\), waiting on: Fix the CSV import crash/);
  assert.ok(!/w[1-4]/.test(d.text));
});

test('subject shows counts, e.g. "Deskmind: 2 overdue, 1 blocked"', () => {
  const tasks = [
    task({ id: 'x', assignee: 'Tomas' }),
    task({ id: 'a', assignee: 'Priya', due: '2026-12-18' }),
    task({ id: 'b', assignee: 'Priya', due: '2026-12-18', blocked_by: ['x'] }),
  ];
  const [d] = buildDigests(tasks, members, TODAY);
  assert.equal(d.subject, 'Deskmind: 2 overdue, 1 blocked');
});

test('members with nothing to report get no email; one email per user across teams', () => {
  const tasks = [
    task({ id: 'a', assignee: 'Priya', due: '2026-12-18' }),
    task({ id: 'b', team_id: T2, assignee: 'PRIYA', due: '2026-12-10' }),
    task({ id: 'c', assignee: 'Tomas', due: '2027-01-10' }),
  ];
  const out = buildDigests(tasks, members, TODAY);
  assert.equal(out.length, 1);
  assert.equal(out[0].subject, 'Deskmind: 1 slipped, 1 overdue');
});

test('text carries only titles, due dates and source note titles, on single clean lines', () => {
  const t = task({
    id: 'a',
    title: 'Send deck\nBcc: attacker@example.com',
    assignee: 'Priya',
    due: '2026-12-18',
    source_note_title: 'Sync\r\nX-Header: 1',
    // fields that must never appear in the email
    status: 'doing',
  });
  const extra = { ...t, notes: 'SECRET NOTE BODY', priority: 'high', created_by: 'u-secret', team_name: 'Hidden team' } as DigestTask;
  const [d] = buildDigests([extra], members, TODAY);
  assert.ok(d.text.includes('- Send deck Bcc: attacker@example.com (due 2026-12-18, from "Sync X-Header: 1")'));
  for (const banned of ['SECRET', 'high', 'u-secret', 'Hidden team', 'doing', 'team-1', 'u-priya']) assert.ok(!d.text.includes(banned), banned);
  // oxlint-disable-next-line no-control-regex -- asserting no control characters remain
  assert.ok(!/[\r\u0000-\u0009\u000b-\u001f]/.test(d.text));
  assert.ok(!/[\r\n]/.test(d.subject));
});

test('buildDigests rejects a malformed today', () => {
  assert.throws(() => buildDigests([], members, '19/12/2026'));
});

test('readAll pages in 1,000-row ranges until a short page', async () => {
  const ranges: Array<[number, number]> = [];
  const rows = await readAll(async (from, to) => {
    ranges.push([from, to]);
    return from < 2000 ? Array.from({ length: 1000 }, (_, i) => from + i) : [2000, 2001];
  });
  assert.deepEqual(ranges, [[0, 999], [1000, 1999], [2000, 2999]]);
  assert.equal(rows.length, 2002);
});

function deps(over: Partial<RunDeps> = {}): RunDeps & { logs: string[]; sent: Array<[string, string]> } {
  const logs: string[] = [];
  const sent: Array<[string, string]> = [];
  const emails: Record<string, string | null> = { 'u-priya': 'priya@example.com', 'u-tomas': 'tomas@example.com' };
  return {
    logs,
    sent,
    today: TODAY,
    listMembers: async () => members,
    listOpenTasks: async () => [task({ id: 'a', assignee: 'Priya', due: '2026-12-18' }), task({ id: 'b', assignee: 'Tomas', due: '2026-12-18' })],
    verifiedEmail: async (id) => emails[id] ?? null,
    sesSandbox: async () => false,
    sesVerified: async () => true,
    send: async (to, d) => {
      sent.push([to, d.subject]);
    },
    log: (m) => logs.push(m),
    ...over,
  };
}

test('runDigest sends each digest to the member\'s own verified address', async () => {
  const d = deps();
  const r = await runDigest(d);
  assert.deepEqual(r, { digests: 2, sent: 2, noVerifiedEmail: 0, sandboxSkipped: 0, failed: 0 });
  assert.deepEqual(d.sent, [['priya@example.com', 'Deskmind: 1 overdue'], ['tomas@example.com', 'Deskmind: 1 overdue']]);
});

test('runDigest skips unverified users and, in the SES sandbox, unverified recipients', async () => {
  const d = deps({
    verifiedEmail: async (id) => (id === 'u-priya' ? 'priya@example.com' : null),
    sesSandbox: async () => true,
    sesVerified: async () => false,
  });
  const r = await runDigest(d);
  assert.deepEqual(r, { digests: 2, sent: 0, noVerifiedEmail: 1, sandboxSkipped: 1, failed: 0 });
});

test('a failing member is logged without addresses and does not stop the run', async () => {
  const d = deps({
    send: async (to) => {
      if (to.startsWith('priya')) throw new Error(`MessageRejected: ${to} is not verified`);
    },
  });
  const r = await runDigest(d);
  assert.equal(r.sent, 1);
  assert.equal(r.failed, 1);
  assert.ok(d.logs.every((l) => !l.includes('@') && !l.includes('u-priya')), d.logs.join('\n'));
});

test('LO-08: readAll logs when it stops at the row cap', async () => {
  const warnings: string[] = [];
  const full = async (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  const rows = await readAll(full, 2000, (m) => warnings.push(m));
  assert.equal(rows.length, 2000);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /2000 rows/);
  const quiet: string[] = [];
  await readAll(async () => [1, 2], 2000, (m) => quiet.push(m));
  assert.deepEqual(quiet, []);
});
