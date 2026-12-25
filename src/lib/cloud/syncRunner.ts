// Team sync loop (04-02, D-3, WS-07, WS-11). For a signed-in account: every 10 s while the tab is
// visible, pull the team's tasks and decisions changed since the cursor, merge them into the local
// store (lib/store applyRemote), then push local changes (upserts; deletes are tombstones). No
// realtime in Gen 3, so this polls. The local store stays the source of truth offline.
// Only merge.ts payloads leave the device (D-1 whitelist): never a note body or task notes.
import { useSyncExternalStore } from 'react';
import { emptyState, SAMPLE_TEAM } from '../sample.ts';
import { applyRemote, deletedTaskIds, forgetDeletedTasks, getState, subscribeWorkspace, untouchedSample, workspaceTrusted } from '../store.ts';
import type { Task } from '../persist.ts';
import { getBackend, type BackendClient, type SessionStoreChoice } from './backend.ts';
import {
  applyDecisionRows,
  claimWorkspace,
  applyPull,
  decisionsFromNotes,
  diffDecisions,
  diffForPush,
  fieldsOf,
  loadSyncState,
  nextCursor,
  ownerOf,
  pullSince,
  saveSyncState,
  type RemoteDecision,
  type RemoteTaskRow,
  type SyncState,
} from './merge.ts';
import { createTeam, listMyTeams } from './teams.ts';

export const SYNC_INTERVAL_MS = 10_000;
export const ERROR_BACKOFF_MS = 30_000;
/** A local edit pushes this soon after it settles, instead of waiting for the next 10 s tick. */
export const LOCAL_EDIT_PUSH_MS = 1_500;
const PAGE = 1000; // the Data API returns at most 1,000 rows per read
const PUSH_CHUNK = 200;
const PATCH_PARALLEL = 8; // concurrent per-task updates (each changed task is its own small write)
const TASK_COLS = 'id, title, status, assignee, due, priority, position, blocked_by, source_note_title, deleted_at, updated_at';
const DECISION_COLS = 'local_key, text, decided_on, note_title, created_by, deleted_at, updated_at';

export type SyncStatus = 'off' | 'syncing' | 'synced' | 'offline' | 'error' | 'paused';
export type SyncView = {
  status: SyncStatus;
  at: number | null;
  teamId: string | null;
  teamName: string | null;
  /** This browser holds another account's workspace; waiting for the user's choice. */
  conflict: boolean;
  remoteDecisions: Record<string, RemoteDecision>;
  members: Record<string, string>;
  titles: Record<string, string>;
};

const OFF: SyncView = { status: 'off', at: null, teamId: null, teamName: null, conflict: false, remoteDecisions: {}, members: {}, titles: {} };

let view: SyncView = OFF;
const listeners = new Set<() => void>();
let userId: string | null = null;
let store: SessionStoreChoice = 'localStorage';
let displayName = '';
let timer: ReturnType<typeof setTimeout> | null = null;
let running = false;
let again = false;
let localOnly = false;
let unsubscribeStore: (() => void) | null = null;
let applying = false;
// Bumped by every team switch and sign-in/out. A cycle that started under another epoch is stale:
// it must not apply, save or push anything (HI-01).
let epoch = 0;
// How the runner gets its client; tests swap in an in-memory one (setBackendForTests).
let connect: (s: SessionStoreChoice) => Promise<BackendClient | null> = getBackend;

let cycles = 0;
/** Finished cycles so far (tests wait on it). */
export function syncCycles(): number {
  return cycles;
}

/** Test seam: replaces the Data API client (null restores the real one). */
export function setBackendForTests(f: ((s: SessionStoreChoice) => Promise<BackendClient | null>) | null): void {
  connect = f ?? getBackend;
}

// Local edits (not our own applyRemote) bring the next cycle forward.
function onLocalChange() {
  if (applying || !userId) return;
  if (running) {
    again = true;
    return;
  }
  if (view.status === 'offline' || view.status === 'error' || view.status === 'paused') return;
  schedule(LOCAL_EDIT_PUSH_MS);
}

function kv(): Storage | null {
  try {
    return localStorage;
  } catch {
    return null;
  }
}

function emit(patch: Partial<SyncView>) {
  view = { ...view, ...patch };
  listeners.forEach((l) => l());
}

function fromState(s: SyncState): Partial<SyncView> {
  return { teamId: s.teamId, teamName: s.teamName, remoteDecisions: s.remoteDecisions, members: s.members, titles: s.titles };
}

// Always the cycle's own user, never whoever is signed in by the time an await returns (LO-04).
function load(id: string | null): SyncState | null {
  const k = kv();
  return k && id ? loadSyncState(k, id) : null;
}

function save(id: string, s: SyncState) {
  const k = kv();
  if (k) saveSyncState(k, id, s);
}

function withSyncLock(id: string, fn: () => Promise<void>): Promise<void> {
  const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
  return locks ? locks.request(`deskmind-sync:${id}`, fn).then(() => undefined) : fn();
}

function schedule(ms: number) {
  if (timer !== null) clearTimeout(timer);
  timer = null;
  if (!userId || document.visibilityState !== 'visible') return;
  timer = setTimeout(() => void cycle(), ms);
}

const offlineNow = () => typeof navigator !== 'undefined' && navigator.onLine === false;

class SyncError extends Error {
  offline: boolean;
  constructor(message: string, offline: boolean) {
    super(message);
    this.offline = offline;
  }
}

function check<T>(label: string, r: { data: T; error: { message?: string } | null; status?: number }): T {
  if (r.error) throw new SyncError(`${label}: ${r.error.message ?? 'failed'}`, r.status === 0 || offlineNow());
  return r.data;
}

async function readAll(client: BackendClient, table: 'tasks' | 'decisions', cols: string, teamId: string, since: string | null): Promise<Record<string, unknown>[]> {
  const out: Record<string, unknown>[] = [];
  for (let from = 0; ; from += PAGE) {
    let q = client.from(table).select(cols).eq('team_id', teamId);
    if (since) q = q.gt('updated_at', since);
    const rows = check(`pull ${table}`, await q.order('updated_at').order(table === 'tasks' ? 'id' : 'local_key').range(from, from + PAGE - 1)) as unknown as Record<string, unknown>[] | null;
    out.push(...(rows ?? []));
    if (!rows || rows.length < PAGE) return out;
  }
}

/** Picks or creates the team on the first cycle for this user (WS-11). */
async function ensureTeam(client: BackendClient, s: SyncState): Promise<SyncState> {
  if (s.teamId) return withoutSampleName(client, s);
  const teams = await listMyTeams(client);
  if (teams.error) throw new SyncError('list teams', teams.error === 'offline');
  let team = teams.data[0] ?? null;
  if (!team) {
    const created = await createTeam(client, getState().teamName === SAMPLE_TEAM ? '' : getState().teamName, displayName);
    if (created.error) throw new SyncError('create team', created.error === 'offline');
    team = created.data;
  }
  return withoutSampleName(client, { ...s, teamId: team.id, teamName: team.name });
}

/** Older builds named every new team after the sample one. Best effort: the next cycle tries again. */
async function withoutSampleName(client: BackendClient, s: SyncState): Promise<SyncState> {
  if (!s.teamId || s.teamName !== SAMPLE_TEAM) return s;
  const name = emptyState().teamName;
  const r = await client.from('teams').update({ name }).eq('id', s.teamId).eq('name', SAMPLE_TEAM);
  return r.error ? s : { ...s, teamName: name };
}

function sourceTitleFor(s: SyncState) {
  const notes = new Map(getState().notes.map((n) => [n.id, n.title]));
  return (t: Task) => (t.sourceNoteId && notes.get(t.sourceNoteId)) || s.titles[t.id] || null;
}

async function cycle(): Promise<void> {
  if (!userId) return;
  if (running) {
    again = true;
    return;
  }
  if (timer !== null) clearTimeout(timer);
  timer = null;
  running = true;
  const me = userId;
  const myEpoch = epoch;
  // Set once the cycle knows its team: another tab switching team makes this cycle stale too.
  let myTeam: string | undefined;
  const stale = () => userId !== me || epoch !== myEpoch || (myTeam !== undefined && load(me)?.teamId !== myTeam);
  let next = SYNC_INTERVAL_MS;
  try {
    if (offlineNow()) {
      emit({ status: 'offline' });
      return;
    }
    // CR-01: never sync from a workspace that was not loaded from this browser's storage (a failed
    // migration shows an empty workspace in memory): its missing tasks are not deletions.
    if (!workspaceTrusted()) {
      emit({ status: 'paused' });
      return;
    }
    const client = await connect(store).catch(() => null);
    if (stale()) return;
    if (!client) {
      emit({ status: offlineNow() ? 'offline' : 'off' });
      return;
    }
    // One cycle at a time per account across this browser's tabs: both share one sync state (MD-07).
    await withSyncLock(me, async () => {
      if (stale()) return; // switched team or account while waiting for the lock
      let s = load(me);
      if (!s) return;

      // Whose local workspace is this? Unclaimed: claim it, and every local task and decision uploads.
      const k = kv();
      const owner = k ? ownerOf(k, me) : 'mine';
      // Owned by another account (shared browser): never auto-upload, wait for the banner choice (T-04-12).
      if (owner === 'other') {
        emit({ status: 'paused', conflict: !localOnly, ...fromState(s) });
        return;
      }
      if (owner === 'unclaimed' && k) {
        // Nobody's yet (fresh browser, guest work, after a sign-out cleared it): claim it and start a
        // fresh merge base. Blocked storage claims again next time.
        if (!claimWorkspace(k, me)) return;
        s = load(me) ?? s;
      }
      if (!view.conflict) emit({ status: view.status === 'synced' ? 'synced' : 'syncing' });

      const picked = await ensureTeam(client, s);
      if (stale()) return;
      const current = load(me);
      if (current && current.teamId !== s.teamId) {
        // Another tab switched team meanwhile: show it, and sync with it right after this.
        emit(fromState(current));
        again = true;
        return;
      }
      s = { ...picked, claimed: true };
      const teamId = s.teamId!;
      if (current?.teamId !== teamId) save(me, s); // a team picked or created just now
      myTeam = teamId;

      // Pull first, so a push never overwrites a teammate's newer field with a stale value.
      const since = pullSince(s.cursor);
      const [taskRows, decisionRows, memberRows] = await Promise.all([
        readAll(client, 'tasks', TASK_COLS, teamId, since),
        readAll(client, 'decisions', DECISION_COLS, teamId, since),
        client.from('team_members').select('user_id, display_name').eq('team_id', teamId).range(0, 199),
      ]);
      if (stale()) return; // signed out or switched team meanwhile
      const members = { ...s.members };
      for (const m of (check('members', memberRows) ?? []) as { user_id: string; display_name: string }[]) {
        if (typeof m.user_id === 'string' && typeof m.display_name === 'string') members[m.user_id] = m.display_name.slice(0, 80);
      }
      const pulled = applyPull(getState().tasks, s, taskRows);
      applying = true;
      try {
        applyRemote({ upserts: pulled.upserts, removeIds: pulled.removeIds, members: Object.values(members).filter(Boolean) });
      } finally {
        applying = false;
      }
      s = {
        ...s,
        snapshot: pulled.snapshot,
        titles: pulled.titles,
        members,
        remoteDecisions: applyDecisionRows(s.remoteDecisions, decisionRows),
        cursor: nextCursor([...taskRows, ...decisionRows], s.cursor),
      };
      save(me, s);

      // Push local changes since the snapshot (upserts need select+insert+update policies: 04-01).
      // Only tasks deleted here become tombstones; anything else missing is pulled again (CR-01).
      const deleted = deletedTaskIds();
      // The seeded sample stays local until the user changes it (MD-05); once synced it syncs as usual.
      const sample = untouchedSample();
      const snap = s.snapshot;
      const ownTasks = getState().tasks.filter((t) => !sample.taskIds.has(t.id) || t.id in snap);
      const plan = diffForPush(ownTasks, s.snapshot, teamId, sourceTitleFor(s), { deleted });
      if (plan.lost.length) {
        for (const id of plan.lost) delete s.snapshot[id];
        s.cursor = null; // the next pull is a full one and brings them back
        save(me, s);
      }
      const local = new Map(getState().tasks.map((t) => [t.id, t]));
      const pushed = (id: string, gone: boolean) => {
        const t = local.get(id);
        if (gone || !t) delete s.snapshot[id];
        else s.snapshot[id] = fieldsOf(t);
      };
      // New tasks go in whole (upserts need select+insert+update policies: 04-01).
      for (let i = 0; i < plan.upserts.length; i += PUSH_CHUNK) {
        const chunk = plan.upserts.slice(i, i + PUSH_CHUNK);
        check('push tasks', await client.from('tasks').upsert(chunk, { onConflict: 'team_id,id' }));
        if (stale()) return;
        for (const r of chunk) pushed(r.id, false);
        save(me, s);
      }
      // Tasks the team has: only the changed columns (MD-01), and a delete sets only deleted_at.
      const writes = [
        ...plan.patches.map((p) => ({ id: p.id, patch: p.patch as Record<string, unknown>, row: p.row as RemoteTaskRow | null })),
        ...plan.tombstones.map((t) => ({ id: t.id, patch: { deleted_at: t.deleted_at } as Record<string, unknown>, row: null })),
      ];
      for (let i = 0; i < writes.length; i += PATCH_PARALLEL) {
        const batch = writes.slice(i, i + PATCH_PARALLEL);
        const results = await Promise.all(
          batch.map((w) => client.from('tasks').update(w.patch).eq('team_id', teamId).eq('id', w.id).select('id')),
        );
        if (stale()) return;
        for (const [j, r] of results.entries()) {
          const rows = check('push tasks', r) as unknown[] | null;
          const w = batch[j];
          // Not on the team (never arrived, or it went with a team reset): send the whole row.
          if (w.row && (!rows || rows.length === 0)) {
            check('push tasks', await client.from('tasks').upsert([w.row], { onConflict: 'team_id,id' }));
            if (stale()) return;
          }
          pushed(w.id, !w.row);
        }
        save(me, s);
      }
      // Tombstones are on the team now; ids that were never synced from here need none.
      const present = new Set(getState().tasks.map((t) => t.id));
      forgetDeletedTasks([...deleted].filter((id) => !(id in s.snapshot) || present.has(id)));
      const decisions = diffDecisions(decisionsFromNotes(getState().notes.filter((n) => !sample.noteIds.has(n.id))), s.decisionsPushed, teamId);
      for (let i = 0; i < decisions.rows.length; i += PUSH_CHUNK) {
        check('push decisions', await client.from('decisions').upsert(decisions.rows.slice(i, i + PUSH_CHUNK), { onConflict: 'team_id,local_key' }));
        if (stale()) return;
      }
      s.decisionsPushed = decisions.pushed;
      save(me, s);
      emit({ status: 'synced', at: Date.now(), conflict: false, ...fromState(s) });
    });
  } catch (e) {
    const offline = (e instanceof SyncError && e.offline) || offlineNow();
    emit({ status: offline ? 'offline' : 'error' });
    next = ERROR_BACKOFF_MS;
  } finally {
    running = false;
    cycles++;
    // A request that arrived meanwhile (a team switch, or another account's first cycle) runs now.
    if (userId && again) {
      again = false;
      schedule(0);
    } else if (userId === me) schedule(next);
  }
}

function onVisibility() {
  if (document.visibilityState === 'visible') void cycle();
  else if (timer !== null) {
    clearTimeout(timer);
    timer = null;
  }
}

function onOnline() {
  void cycle();
}

/** Starts syncing for this account (idempotent per user). */
export function startSync(id: string, sessionStore: SessionStoreChoice, name: string): void {
  if (userId === id) return;
  stopSync();
  epoch++;
  userId = id;
  store = sessionStore;
  displayName = name;
  localOnly = false;
  const s = load(id);
  view = { ...OFF, status: 'syncing', ...(s ? fromState(s) : {}) };
  listeners.forEach((l) => l());
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('online', onOnline);
  unsubscribeStore = subscribeWorkspace(onLocalChange);
  void cycle();
}

export function stopSync(): void {
  if (timer !== null) clearTimeout(timer);
  timer = null;
  userId = null;
  epoch++;
  unsubscribeStore?.();
  unsubscribeStore = null;
  document.removeEventListener('visibilitychange', onVisibility);
  window.removeEventListener('online', onOnline);
  view = OFF;
  listeners.forEach((l) => l());
}

export function syncNow(): void {
  void cycle();
}

/**
 * Switches the team this browser syncs with. Tasks the snapshot says came from the old team leave
 * this browser (they stay in that team); unsynced local tasks push to the new team.
 */
export function setActiveTeam(teamId: string | null, teamName: string | null = null): void {
  const me = userId;
  const s = load(me);
  if (!me || !s || s.teamId === teamId) return;
  epoch++; // a cycle in flight for the old team is abandoned at its next await (HI-01)
  const oldIds = Object.keys(s.snapshot);
  if (s.teamId && oldIds.length) applyRemote({ upserts: [], removeIds: oldIds, members: [] });
  const next: SyncState = {
    ...s,
    teamId,
    teamName,
    cursor: null,
    snapshot: {},
    decisionsPushed: {},
    remoteDecisions: {},
    titles: {},
    members: {},
  };
  save(me, next);
  emit(fromState(next));
  syncNow();
}

/** The banner's "Upload to my team": claim this browser's workspace for the account and push it. */
export function claimAndUpload(): void {
  const k = kv();
  const me = userId;
  if (!k || !me) return;
  const claim = claimWorkspace(k, me);
  if (!claim) return;
  // Tasks the previous account pulled from its team stay with that team (HI-03).
  if (claim.foreignTaskIds.length) {
    applying = true;
    try {
      applyRemote({ upserts: [], removeIds: claim.foreignTaskIds, members: [] });
    } finally {
      applying = false;
    }
  }
  epoch++;
  emit({ conflict: false });
  syncNow();
}

/** The banner's "Keep local only": nothing uploads; sync stays paused for this browser session. */
export function keepLocalOnly(): void {
  localOnly = true;
  emit({ conflict: false, status: 'paused' });
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function useSyncStatus(): SyncView {
  return useSyncExternalStore(subscribe, () => view, () => view);
}

export function getSyncView(): SyncView {
  return view;
}
