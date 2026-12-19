// Team queries through the Data API (04-02, WS-02). The client is passed in, so this module never
// loads the SDK itself; RLS (migrations/) decides what each user can read and write.
import type { BackendClient } from './backend.ts';
import { normalizeJoinCode } from './joinCode.ts';

export type Team = { id: string; name: string; join_code: string };
export type Member = { user_id: string; display_name: string; role: 'owner' | 'member' };
export type TeamErrorKind = 'invalid-code' | 'offline' | 'failed';
export type Result<T> = { data: T; error: null } | { data: null; error: TeamErrorKind };

type Raw = { data: unknown; error: { code?: string; message?: string } | null; status?: number };

function failKind(r: Raw): TeamErrorKind {
  if (r.status === 0 || (typeof navigator !== 'undefined' && navigator.onLine === false)) return 'offline';
  if (r.error?.code === 'P0002' || /invalid join code/i.test(r.error?.message ?? '')) return 'invalid-code';
  return 'failed';
}

function ok<T>(data: T): Result<T> {
  return { data, error: null };
}

function fail<T>(r: Raw): Result<T> {
  return { data: null, error: failKind(r) };
}

async function safe<T>(fn: () => Promise<Result<T>>): Promise<Result<T>> {
  try {
    return await fn();
  } catch {
    return { data: null, error: typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'failed' };
  }
}

/** The signed-in user's id, or null. */
export async function currentUserId(client: BackendClient): Promise<string | null> {
  const { data } = await client.auth.getSession();
  return data.session?.user.id ?? null;
}

/** Teams this user belongs to (RLS: membership only, MD-04), oldest first. */
export function listMyTeams(client: BackendClient): Promise<Result<Team[]>> {
  return safe(async () => {
    const r = await client.from('teams').select('id, name, join_code').order('created_at').range(0, 99);
    return r.error ? fail(r) : ok((r.data ?? []) as Team[]);
  });
}

/** Creates a team and the creator's owner membership in one transaction (public.create_team, MD-04). */
export function createTeam(client: BackendClient, name: string, displayName: string): Promise<Result<Team>> {
  return safe(async () => {
    const r = await client.rpc('create_team', { p_name: name.trim().slice(0, 200) || 'My team', p_display_name: displayName.slice(0, 80) });
    if (r.error) return fail(r);
    const row = (Array.isArray(r.data) ? r.data[0] : r.data) as Team | undefined;
    return row?.id ? ok({ id: row.id, name: row.name, join_code: row.join_code }) : { data: null, error: 'failed' };
  });
}

/** Joins the team with this code (normalized first). Unknown code -> 'invalid-code'. */
export function joinTeam(client: BackendClient, code: string, displayName: string): Promise<Result<{ id: string; name: string }>> {
  return safe(async () => {
    const r = await client.rpc('join_team', { p_code: normalizeJoinCode(code), p_display_name: displayName.slice(0, 80) });
    if (r.error) return fail(r);
    const row = (Array.isArray(r.data) ? r.data[0] : r.data) as { team_id?: string; team_name?: string } | undefined;
    return row?.team_id ? ok({ id: row.team_id, name: row.team_name ?? '' }) : { data: null, error: 'invalid-code' };
  });
}

export function getTeam(client: BackendClient, teamId: string): Promise<Result<Team | null>> {
  return safe(async () => {
    const r = await client.from('teams').select('id, name, join_code').eq('id', teamId).maybeSingle();
    return r.error ? fail(r) : ok((r.data ?? null) as Team | null);
  });
}

export function listMembers(client: BackendClient, teamId: string): Promise<Result<Member[]>> {
  return safe(async () => {
    const r = await client.from('team_members').select('user_id, display_name, role').eq('team_id', teamId).order('joined_at').range(0, 199);
    return r.error ? fail(r) : ok((r.data ?? []) as Member[]);
  });
}

/** Removes the caller's own membership row. */
export function leaveTeam(client: BackendClient, teamId: string): Promise<Result<true>> {
  return safe(async () => {
    const uid = await currentUserId(client);
    if (!uid) return { data: null, error: 'failed' };
    const r = await client.from('team_members').delete().eq('team_id', teamId).eq('user_id', uid);
    return r.error ? fail(r) : ok(true as const);
  });
}
