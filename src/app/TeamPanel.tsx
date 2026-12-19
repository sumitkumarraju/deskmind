// Team panel (04-02, WS-02): the active team, its join code (copy), members, join another team by
// code, leave. Lazy-loaded from Workspace so it stays out of the initial /app chunk.
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Copy, UsersThree } from '@phosphor-icons/react';
import { Avatar } from '../components/TaskCard.tsx';
import { Button } from '../components/ui/Button.tsx';
import { Dialog } from '../components/ui/Dialog.tsx';
import { getBackend, sessionStoreFor, type BackendClient } from '../lib/cloud/backend.ts';
import { formatJoinCode, isValidJoinCode } from '../lib/cloud/joinCode.ts';
import { createTeam, getTeam, joinTeam, leaveTeam, listMembers, type Member, type Team } from '../lib/cloud/teams.ts';
import { navigate } from '../lib/router.ts';
import { clearSession, getSession, loginPath } from '../lib/session.ts';
import { toast } from '../lib/toast.ts';

const TITLE_ID = 'team-title';

type Props = {
  open: boolean;
  onClose: () => void;
  /** The team this browser syncs with (null: none yet). */
  activeTeamId: string | null;
  /** Called after create/join/leave with the new active team (null after leaving). */
  onActiveTeam: (teamId: string | null, teamName: string | null) => void;
};

type Load = { state: 'loading' } | { state: 'ready'; team: Team | null; members: Member[]; userId: string | null } | { state: 'offline' };

const ERRORS = {
  'invalid-code': 'No team uses that code.',
  offline: "Can't reach the server. Try again when you're online.",
  failed: 'Something went wrong. Try again.',
} as const;

export default function TeamPanel({ open, onClose, activeTeamId, onActiveTeam }: Props) {
  const session = getSession();
  const account = session?.account ?? null;
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [code, setCode] = useState('');
  const [joinError, setJoinError] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [reload, setReload] = useState(0);
  const closeRef = useRef<HTMLButtonElement>(null);

  const client = (): Promise<BackendClient | null> => getBackend(sessionStoreFor(session?.remember ?? true));

  useEffect(() => {
    if (!open || !account) return;
    let live = true;
    void (async () => {
      const c = await client().catch(() => null);
      if (!c) {
        if (live) setLoad({ state: 'offline' });
        return;
      }
      const t = activeTeamId ? await getTeam(c, activeTeamId) : { data: null, error: null };
      if (!live) return;
      if (t.error) {
        setLoad({ state: 'offline' });
        return;
      }
      const m = t.data ? await listMembers(c, t.data.id) : { data: [] as Member[], error: null };
      if (live) setLoad({ state: 'ready', team: t.data, members: m.data ?? [], userId: account.userId });
    })();
    return () => {
      live = false;
    };
    // client() reads the session each time; reload re-runs after create/join/leave
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, activeTeamId, account?.userId, reload]);

  const copyCode = async (joinCode: string) => {
    try {
      await navigator.clipboard.writeText(joinCode);
      toast({ text: 'Join code copied' });
    } catch {
      toast({ text: "Couldn't copy. Select the code and copy it yourself.", tone: 'error' });
    }
  };

  const onJoin = async (e: FormEvent) => {
    e.preventDefault();
    if (!isValidJoinCode(code)) {
      setJoinError("That code isn't valid.");
      return;
    }
    setBusy(true);
    setJoinError(null);
    const c = await client().catch(() => null);
    const r = c ? await joinTeam(c, code, session?.name ?? '') : ({ data: null, error: 'offline' } as const);
    setBusy(false);
    if (r.error) {
      setJoinError(ERRORS[r.error]);
      return;
    }
    setCode('');
    toast({ text: `You joined ${r.data.name || 'the team'}` });
    onActiveTeam(r.data.id, r.data.name);
    setReload((n) => n + 1);
  };

  const onCreate = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const c = await client().catch(() => null);
    const r = c ? await createTeam(c, newName || 'My team', session?.name ?? '') : ({ data: null, error: 'offline' } as const);
    setBusy(false);
    if (r.error) {
      toast({ text: ERRORS[r.error], tone: 'error' });
      return;
    }
    setNewName('');
    onActiveTeam(r.data.id, r.data.name);
    setReload((n) => n + 1);
  };

  const onLeave = async (team: Team) => {
    setBusy(true);
    const c = await client().catch(() => null);
    const r = c ? await leaveTeam(c, team.id) : ({ data: null, error: 'offline' } as const);
    setBusy(false);
    setConfirmLeave(false);
    if (r.error) {
      toast({ text: ERRORS[r.error], tone: 'error' });
      return;
    }
    toast({ text: `You left ${team.name}` });
    onActiveTeam(null, null);
    setReload((n) => n + 1);
  };

  // A guest leaves the device session (notes and tasks stay) to reach the sign-in page.
  const goSignIn = () => {
    clearSession();
    navigate(loginPath('/app'));
  };

  return (
    <Dialog open={open} onClose={onClose} labelledBy={TITLE_ID} size="md" initialFocusRef={closeRef}>
      <div className="flex items-center gap-2">
        <UsersThree size={20} aria-hidden className="text-accent-text" />
        <h2 id={TITLE_ID} className="text-[20px] font-medium leading-6 tracking-[-0.01em] text-ink">
          Team
        </h2>
      </div>

      {!account ? (
        <div className="mt-3">
          <p className="text-[14px] leading-5 text-muted">
            Sign in to share this workspace with your team. Your notes and tasks stay; only tasks and decisions sync.
          </p>
          <div className="mt-6 flex flex-wrap justify-end gap-2">
            <Button ref={closeRef} variant="secondary" onClick={onClose}>
              Not now
            </Button>
            <Button variant="ink" onClick={goSignIn}>
              Sign in or create account
            </Button>
          </div>
        </div>
      ) : load.state === 'loading' ? (
        <p className="mt-3 text-[14px] leading-5 text-muted" role="status">
          Loading your team…
        </p>
      ) : load.state === 'offline' ? (
        <p className="mt-3 text-[14px] leading-5 text-muted" role="status">
          {ERRORS.offline} Your changes are saved in this browser.
        </p>
      ) : (
        <div className="mt-3 flex flex-col gap-5">
          {load.team ? (
            <section aria-label="Active team">
              <p className="text-[16px] font-medium leading-6 text-ink">{load.team.name}</p>
              <p className="mt-1 text-[13px] leading-5 text-muted">Share this code so teammates can join.</p>
              <div className="mt-2 flex items-center gap-2">
                <code className="rounded-lg border border-line bg-sunken px-3 py-1.5 font-mono text-[15px] tracking-wider text-ink" aria-label="Join code">
                  {formatJoinCode(load.team.join_code)}
                </code>
                <Button size="sm" icon={<Copy size={14} aria-hidden />} onClick={() => void copyCode(load.team!.join_code)}>
                  Copy
                </Button>
              </div>
              <h3 className="mt-4 text-[13px] font-medium leading-5 text-muted">Members</h3>
              <ul className="mt-1 flex flex-col gap-1">
                {load.members.map((m) => (
                  <li key={m.user_id} className="flex items-center gap-2 text-[14px] leading-5 text-ink">
                    <Avatar name={m.display_name || '?'} />
                    <span>
                      {m.display_name || 'Teammate'}
                      {m.user_id === load.userId && <span className="text-muted"> (you)</span>}
                      {m.role === 'owner' && <span className="text-muted"> · owner</span>}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ) : (
            <form onSubmit={onCreate} className="flex flex-col gap-2">
              <label htmlFor="team-name" className="text-[13px] font-medium leading-5 text-ink">
                Create a team
              </label>
              <div className="flex gap-2">
                <input
                  id="team-name"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  maxLength={200}
                  placeholder="My team"
                  className="h-9 min-w-0 flex-1 rounded-lg border border-line-strong bg-surface px-3 text-[14px] text-ink"
                />
                <Button type="submit" variant="ink" disabled={busy}>
                  Create
                </Button>
              </div>
            </form>
          )}

          <form onSubmit={onJoin} className="flex flex-col gap-2" noValidate>
            <label htmlFor="join-code" className="text-[13px] font-medium leading-5 text-ink">
              {load.team ? 'Join another team' : 'Join a team'}
            </label>
            <div className="flex gap-2">
              <input
                id="join-code"
                value={code}
                onChange={(e) => {
                  setCode(e.target.value);
                  setJoinError(null);
                }}
                maxLength={20}
                autoComplete="off"
                spellCheck={false}
                placeholder="AB12-CD34-EF"
                aria-invalid={joinError ? true : undefined}
                aria-describedby={joinError ? 'join-error' : undefined}
                className="h-9 min-w-0 flex-1 rounded-lg border border-line-strong bg-surface px-3 font-mono text-[14px] uppercase text-ink"
              />
              <Button type="submit" disabled={busy}>
                Join
              </Button>
            </div>
            {joinError && (
              <p id="join-error" role="alert" className="text-[13px] leading-5 text-danger">
                {joinError}
              </p>
            )}
          </form>

          <div className="flex flex-wrap items-center justify-between gap-2">
            {load.team ? (
              confirmLeave ? (
                <span className="flex items-center gap-2 text-[13px] text-ink">
                  Leave {load.team.name}?
                  <Button size="sm" variant="danger" disabled={busy} onClick={() => void onLeave(load.team!)}>
                    Leave team
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setConfirmLeave(false)}>
                    Cancel
                  </Button>
                </span>
              ) : (
                <Button size="sm" variant="danger-ghost" onClick={() => setConfirmLeave(true)}>
                  Leave team
                </Button>
              )
            ) : (
              <span />
            )}
            <Button ref={closeRef} variant="secondary" onClick={onClose}>
              Done
            </Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}
