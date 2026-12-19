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

test('MD-03: created_by is server-set and kept on update; clients write only whitelisted columns', () => {
  const i = flat.lastIndexOf('create or replace function private.touch_row()');
  assert.ok(i >= 0, 'touch_row redefined');
  const body = flat.slice(i, flat.indexOf('$$;', i));
  assert.ok(body.includes("set search_path = ''"), 'keeps its search_path');
  assert.ok(body.includes('new.created_by := coalesce((select auth.uid()), new.created_by)'));
  assert.ok(body.includes('new.created_by := old.created_by'));
  const j = flat.lastIndexOf('revoke all on public.tasks, public.decisions from anon, authenticated');
  assert.ok(j >= 0, 'table-level grants revoked');
  const grants = flat.slice(j);
  for (const t of ['tasks', 'decisions']) {
    const m = grants.match(new RegExp(`grant insert \\(([^)]*)\\), update \\(([^)]*)\\) on public\\.${t} to authenticated`));
    assert.ok(m, t);
    for (const cols of [m![1], m![2]]) for (const bad of ['created_by', 'updated_by', 'created_at', 'updated_at']) assert.ok(!cols.includes(bad), `${t}: ${bad}`);
  }
  assert.ok(flat.includes('create policy "decisions_update_author"'));
});

test('MD-04: create_team is a definer function; teams are visible and creatable through membership only', () => {
  assert.ok(flat.includes('create function public.create_team(p_name text, p_display_name text)'));
  const i = flat.indexOf('create function public.create_team');
  const body = flat.slice(i, flat.indexOf('$$;', i));
  assert.ok(body.includes("security definer set search_path = ''"));
  assert.ok(body.includes('if v_uid is null then'));
  assert.ok(flat.includes('revoke execute on function public.create_team(text, text) from public, anon'));
  const sel = flat.lastIndexOf('create policy "teams_select_member"');
  assert.ok(flat.slice(sel, flat.indexOf(';', sel)).includes('using (id in (select private.my_team_ids()))'));
  assert.ok(!flat.slice(sel, flat.indexOf(';', sel)).includes('created_by'));
  assert.ok(flat.includes('drop policy "teams_insert_own"') && flat.includes('drop policy "team_members_insert_creator"'));
});

test('LO-03: the sync cursor column is stamped with the write time', () => {
  const i = flat.lastIndexOf('create or replace function private.touch_row()');
  const body = flat.slice(i, flat.indexOf('$$;', i));
  assert.ok(body.includes('new.updated_at := clock_timestamp()'));
  assert.ok(body.includes('new.created_by := old.created_by'), 'MD-03 rule kept');
  assert.ok(body.includes("set search_path = ''"));
});
