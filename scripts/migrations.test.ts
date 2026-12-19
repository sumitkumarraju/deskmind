// Static checks on migrations/ (04 review MD-02..MD-04). The live proof is scripts/check-teams.mjs
// against the local stack; these keep the rules from being dropped by a later migration.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const DIR = join(import.meta.dirname, '..', 'migrations');
const files = readdirSync(DIR).filter((f) => f.endsWith('.sql')).sort();
const sql = (f: string) => readFileSync(join(DIR, f), 'utf8');
const all = files.map(sql).join('\n');
// SQL with comments stripped, lower case, one space between tokens.
const flat = all.replace(/--[^\n]*/g, '').replace(/\s+/g, ' ').toLowerCase();

test('migration file names are 14-digit timestamps, in order', () => {
  for (const f of files) assert.match(f, /^\d{14}_[a-z0-9_]+\.sql$/);
});

test('RLS stays on for every table', () => {
  for (const t of ['teams', 'team_members', 'tasks', 'decisions']) assert.ok(flat.includes(`alter table public.${t} enable row level security`), t);
  assert.ok(!flat.includes('disable row level security'));
});

test('MD-02: team grants are revoked before the column grants, and ownership columns are guarded', () => {
  const i = flat.lastIndexOf('revoke all on public.teams, public.team_members from anon, authenticated');
  assert.ok(i >= 0, 'explicit revoke');
  const after = flat.slice(i);
  assert.ok(after.includes('grant insert (name), update (name) on public.teams to authenticated'));
  assert.ok(after.includes('update (display_name) on public.team_members to authenticated'));
  assert.ok(flat.includes('before update on public.teams for each row execute function private.teams_guard()'));
  assert.ok(flat.includes('before update on public.team_members for each row execute function private.team_members_guard()'));
  for (const col of ['created_by', 'join_code']) assert.ok(/new\.created_by is distinct from old\.created_by/.test(flat) && flat.includes(`new.${col} is distinct from old.${col}`), col);
  assert.ok(flat.includes('new.role is distinct from old.role'));
});
