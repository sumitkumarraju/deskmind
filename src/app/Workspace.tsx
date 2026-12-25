import { Suspense, lazy, useEffect, useRef, useState, type MouseEvent } from 'react';
import { MotionConfig, motion } from 'motion/react';
import {
  ArrowCounterClockwise,
  CaretUpDown,
  DotsThree,
  Kanban,
  MagnifyingGlass,
  Microphone,
  Notepad,
  Scales,
  ShieldCheck,
  SignOut,
  UserCircle,
  UserPlus,
  UsersThree,
  WarningCircle,
  type Icon,
} from '@phosphor-icons/react';
import { Mark } from '../components/Logo.tsx';
import { ThemeToggle } from '../components/ThemeToggle.tsx';
import { Avatar } from '../components/TaskCard.tsx';
import { Button } from '../components/ui/Button.tsx';
import { Dialog } from '../components/ui/Dialog.tsx';
import { IconButton } from '../components/ui/IconButton.tsx';
import { Kbd } from '../components/ui/Kbd.tsx';
import { Menu, MenuItem } from '../components/ui/Menu.tsx';
import { Toaster } from '../components/ui/Toast.tsx';
import { cn } from '../lib/cn.ts';
import { todayIso } from '../engine/dates.ts';
import { boardCount } from '../lib/board.ts';
import { decisionTotal } from '../lib/decisions.ts';
import { isOverdue } from '../lib/format.ts';
import { lastNavigationWasPop, navigate, useRoute } from '../lib/router.ts';
import { formatRoute } from '../lib/routes.ts';
import { clearSession, getSession, loginPath } from '../lib/session.ts';
import { clearSdkSession, getBackend, hasBackend, sessionStoreFor } from '../lib/cloud/backend.ts';
import { sessionVerdict } from '../lib/cloud/sessionCheck.ts';
import { claimAndUpload, keepLocalOnly, setActiveTeam, startSync, stopSync, useSyncStatus, type SyncView } from '../lib/cloud/syncRunner.ts';
import { accountLockName, heldLockNames, holdLock, keepOnDevice, markSessionScope, orphanedEphemeralOwner } from '../lib/accountData.ts';
import {
  clearAccountData,
  createNote,
  dismissStorageIssue,
  getState,
  resetWorkspace,
  restoreDeleted,
  useSaveStatus,
  useWorkspace,
  type Note,
  type StorageIssue,
} from '../lib/store.ts';
import { dismissToast, getToasts, toast } from '../lib/toast.ts';
import { closeRecord, closeSchedule, openPalette, openRecord, requestImport, togglePalette, useUi } from '../lib/ui.ts';
import { BoardView } from './BoardView.tsx';
import { CommandPalette } from './CommandPalette.tsx';
import { CallLauncher } from './CallLauncher.tsx';
import { MeetingStarter } from './MeetingStarter.tsx';
import { DemoLauncher } from './DemoLauncher.tsx';
import { ExtensionSync } from './ExtensionSync.tsx';
import { forgetInExtension } from './extensionHistory.ts';
import { Walkthrough } from './Walkthrough.tsx';
import { DecisionsView } from './DecisionsView.tsx';
import { NoteList } from './NoteList.tsx';
import { requestTitleFocus } from './noteNav.ts';
import { PeopleForm } from './PeopleForm.tsx';
import { NotesView } from './NotesView.tsx';
import { useDecisionPreviews } from './useDecisionPreviews.ts';

// Recording (dialog, speech client, Whisper worker) loads on the first Record press only (D-19).
const RecordDialog = lazy(() => import('./RecordDialog.tsx'));
const ScheduleDialog = lazy(() => import('./ScheduleDialog.tsx'));
// Team panel (create/join/copy code) loads when first opened.
const TeamPanel = lazy(() => import('./TeamPanel.tsx'));
// Profile and meeting history load when first opened.
const ProfileView = lazy(() => import('./ProfileView.tsx'));

type NavId = 'notes' | 'board' | 'decisions';

const NAV: { id: NavId; label: string; href: string; icon: Icon }[] = [
  { id: 'notes', label: 'Notes', href: '/app', icon: Notepad },
  { id: 'board', label: 'Board', href: '/app/board', icon: Kanban },
  { id: 'decisions', label: 'Decisions', href: '/app/decisions', icon: Scales },
];

/** A nav count that gives a small bump each time it grows (tasks added to the board), never on mount. */
function BumpCount({ value }: { value: number }) {
  const [prev, setPrev] = useState(value);
  const [bump, setBump] = useState(0);
  if (prev !== value) {
    setPrev(value);
    if (value > prev) setBump((b) => b + 1);
  }
  return (
    <span key={bump} className={bump > 0 ? 'count-bump' : undefined}>
      {value}
    </span>
  );
}

const PHONE_TAB = 'press relative flex h-14 min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-full text-[11px] leading-4';

function PhoneTab({ id, label, href, icon: TabIcon, on, alert }: (typeof NAV)[number] & { on: boolean; alert?: string | null }) {
  return (
    <li className="flex">
      <a
        href={href}
        data-tour={id === 'board' ? 'board' : undefined}
        onClick={(e) => onNavClick(e, href)}
        aria-current={on ? 'page' : undefined}
        className={cn(PHONE_TAB, on ? 'font-medium text-ink' : 'text-muted')}
      >
        <span className="relative">
          <TabIcon size={20} weight={on ? 'fill' : 'regular'} aria-hidden />
          {alert && <span aria-hidden className="absolute -right-1 -top-0.5 size-2 rounded-full bg-danger" />}
        </span>
        {label}
        {alert && <span className="sr-only">, {alert}</span>}
      </a>
    </li>
  );
}

const RESET_TITLE_ID = 'reset-title';
const PEOPLE_TITLE_ID = 'people-title';
const SIGN_OUT_TITLE_ID = 'sign-out-title';

function localKv(): Storage | null {
  try {
    return localStorage;
  } catch {
    return null;
  }
}
const AUTH_NOTICE_KEY = 'deskmind:auth-notice';

function mostRecent(notes: readonly Note[]): Note | null {
  let best: Note | null = null;
  for (const n of notes) if (!best || n.updatedAt > best.updatedAt) best = n;
  return best;
}

function isDesktopish(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(min-width: 768px)').matches;
}

function isTextField(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  if (t.isContentEditable) return true;
  const tag = t.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

/** Plain left click → client-side navigation; modified clicks keep the browser default (new tab etc.). */
function onNavClick(e: MouseEvent<HTMLAnchorElement>, href: string) {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  navigate(href);
}

function newNote() {
  const n = createNote('Untitled note', '');
  requestTitleFocus(n.id);
  navigate(formatRoute({ view: 'note', id: n.id, decisionStart: null, query: null }));
}

function LogoMark() {
  return (
    <a href="/" aria-label="Deskmind home" className="grid size-11 place-items-center">
      <Mark size={20} className="text-ink" />
    </a>
  );
}

const PRIVACY = 'AI runs on this device. Notes are never sent to an AI provider.';

/** Everything about the workspace itself: who is in it, the privacy promise, team, reset, sign out. */
function AccountMenuItems({ members, onPeople, onTeam, onReset, onSignOut }: { members: readonly string[]; onPeople(): void; onTeam(): void; onReset(): void; onSignOut(): void }) {
  // Without an account backend there is no team to open and nothing to sign out of.
  const accounts = hasBackend();
  return (
    <>
      <div role="presentation" className="flex flex-col gap-2 px-2.5 pb-2.5 pt-2">
        {members.length > 0 && <span className="flex items-center gap-2">
          <span aria-hidden className="flex shrink-0 -space-x-2">
            {members.slice(0, 5).map((m) => (
              <span key={m} className="rounded-full ring-2 ring-surface">
                <Avatar name={m} />
              </span>
            ))}
          </span>
          <span className="text-[12px] leading-4 text-muted">
            {members.length} {members.length === 1 ? 'person' : 'people'}
          </span>
          <span className="sr-only">People: {members.join(', ')}</span>
        </span>}
        <span className="flex items-start gap-2 text-[12px] leading-4 text-muted">
          <ShieldCheck size={14} weight="fill" className="mt-px shrink-0" aria-hidden />
          {PRIVACY}
        </span>
      </div>
      <div role="separator" className="mx-2.5 mb-1 border-t border-line" />
      <MenuItem icon={<UserCircle size={16} aria-hidden />} onSelect={() => navigate('/app/profile')}>
        Profile and history
      </MenuItem>
      <MenuItem icon={<UserPlus size={16} aria-hidden />} onSelect={onPeople}>
        People
      </MenuItem>
      {accounts && (
        <MenuItem icon={<UsersThree size={16} aria-hidden />} onSelect={onTeam}>
          Team
        </MenuItem>
      )}
      <MenuItem icon={<ArrowCounterClockwise size={16} aria-hidden />} onSelect={onReset}>
        Clear workspace
      </MenuItem>
      {accounts && (
        <MenuItem icon={<SignOut size={16} aria-hidden />} onSelect={onSignOut}>
          Sign out
        </MenuItem>
      )}
    </>
  );
}

function StorageBanner({ issue }: { issue: StorageIssue }) {
  if (!issue) return null;
  let heading: string;
  let body: string | null = null;
  let actions;
  if (issue === 'migration-failed') {
    heading = 'Could not upgrade your saved workspace';
    body = 'Your old data is kept in this browser. Try reloading, or start with an empty workspace.';
    actions = (
      <>
        <Button size="sm" onClick={() => location.reload()}>
          Reload
        </Button>
        <Button size="sm" variant="ghost" onClick={() => resetWorkspace()}>
          Start empty
        </Button>
      </>
    );
  } else {
    heading =
      issue === 'quota'
        ? 'Storage is full. Recent changes are kept in this tab but not saved.'
        : 'This browser is blocking storage. Changes last until you close the tab.';
    if (issue === 'quota') body = 'Delete notes you no longer need, then keep editing.';
    actions = (
      <Button size="sm" variant="ghost" onClick={() => dismissStorageIssue()}>
        Dismiss
      </Button>
    );
  }
  return (
    <div role="alert" className="m-4 mb-0 flex shrink-0 flex-wrap items-start gap-3 rounded-xl bg-danger-soft p-3 md:m-6 md:mb-0">
      <span className="flex h-5 shrink-0 items-center">
        <WarningCircle size={16} aria-hidden className="text-danger" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[14px] font-medium leading-5 text-ink">{heading}</p>
        {body && <p className="text-[14px] leading-5 text-muted">{body}</p>}
      </div>
      <div className="flex shrink-0 gap-2">{actions}</div>
    </div>
  );
}

const SYNC_LABEL: Record<SyncView['status'], string> = {
  off: '',
  syncing: 'Syncing…',
  synced: 'Synced',
  offline: 'Offline, changes saved here',
  error: 'Sync paused, retrying',
  paused: 'Sync paused',
};

function SyncChip({ sync, onOpen }: { sync: SyncView; onOpen: () => void }) {
  const dot = sync.status === 'synced' ? 'bg-accent' : sync.status === 'syncing' ? 'bg-muted' : 'bg-danger';
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`${SYNC_LABEL[sync.status]}${sync.teamName ? `, team ${sync.teamName}` : ''}. Open team`}
      className="press inline-flex h-7 items-center gap-2 rounded-full border border-line bg-surface px-3 text-[12px] leading-4 text-muted hover:text-ink"
    >
      <span aria-hidden className={cn('size-2 rounded-full', dot)} />
      <span role="status">{SYNC_LABEL[sync.status]}</span>
    </button>
  );
}

function ClaimBanner() {
  return (
    <div role="alert" className="m-4 mb-0 flex shrink-0 flex-wrap items-start gap-3 rounded-xl border border-line bg-surface p-3 md:m-6 md:mb-0">
      <span className="flex h-5 shrink-0 items-center">
        <WarningCircle size={16} aria-hidden className="text-accent-text" />
      </span>
      <p className="min-w-0 flex-1 text-[14px] leading-5 text-ink">
        This browser holds another account's workspace. Upload its tasks and decisions to your team, or keep them here only.
      </p>
      <div className="flex shrink-0 gap-2">
        <Button size="sm" variant="ink" onClick={() => claimAndUpload()}>
          Upload to my team
        </Button>
        <Button size="sm" variant="ghost" onClick={() => keepLocalOnly()}>
          Keep local only
        </Button>
      </div>
    </div>
  );
}

export function Workspace() {
  const { teamName, members, tasks, notes } = useWorkspace();
  // Display name from the device session (empty for guests); falls back to the team name.
  const [profileName] = useState(() => getSession()?.name || null);
  const [signOutOpen, setSignOutOpen] = useState(false);
  // Guests just leave the device session. An account chooses whether its workspace stays (HI-02).
  const signOut = () => {
    if (getSession()?.account) setSignOutOpen(true);
    else void finishSignOut(true);
  };
  const finishSignOut = async (keep: boolean) => {
    const session = getSession();
    setSignOutOpen(false);
    forgetInExtension(keep);
    stopSync();
    if (session?.account) {
      try {
        await (await getBackend(sessionStoreFor(session.remember)))?.auth.signOut();
      } catch {
        // offline: the local copy is cleared anyway
      }
      clearSdkSession(); // never leave a live token behind, even if signOut threw (MD-06)
      const k = localKv();
      if (keep) {
        if (k) keepOnDevice(k);
      } else clearAccountData();
    }
    clearSession();
    navigate('/');
  };

  // Account sessions: ask the backend whether the session is still alive. A clear "signed out"
  // ends the device session; an unreachable backend keeps the workspace working offline (T-04-09).
  // First, a not-remembered account's workspace never reaches the next person here (HI-02).
  useEffect(() => {
    const session = getSession();
    let live = true;
    let release: (() => void) | null = null;
    void (async () => {
      const k = localKv();
      const held = await heldLockNames();
      if (!live) return;
      if (k && orphanedEphemeralOwner(k, session?.account?.userId ?? null, held)) clearAccountData();
      if (!session?.account) return;
      if (k) markSessionScope(k, session.account.userId, session.remember);
      release = holdLock(accountLockName(session.account.userId));
      try {
        const client = await getBackend(sessionStoreFor(session.remember));
        if (!client || !live) return;
        const verdict = sessionVerdict(session.account.userId, await client.auth.getSession());
        if (!live) return;
        if (verdict === 'alive' || verdict === 'offline') {
          // Alive, or unreachable (keep working offline): sync runs and retries on its own.
          startSync(session.account.userId, sessionStoreFor(session.remember), session.name);
          return;
        }
        if (verdict === 'mismatch') {
          // The SDK holds another account's token: never sync as either one; sign in again (MD-06).
          try {
            await client.auth.signOut();
          } catch {
            // cleared below
          }
          clearSdkSession();
        }
        // Ended by the backend. A tab-scoped (not remembered) account's workspace goes with it.
        forgetInExtension(session.remember);
        if (!session.remember) clearAccountData();
        clearSession();
        try {
          sessionStorage.setItem(AUTH_NOTICE_KEY, 'Your session ended. Sign in again.');
        } catch {
          // blocked storage: the sign-in page opens without the note
        }
        toast({ text: 'Your session ended. Sign in again.' });
        navigate(loginPath('/app'), { replace: true });
      } catch {
        // SDK chunk failed to load (offline): keep working locally
      }
    })();
    return () => {
      live = false;
      release?.();
      stopSync();
    };
  }, []);
  const { issue } = useSaveStatus();
  const ui = useUi();
  const route = useRoute();
  const [resetOpen, setResetOpen] = useState(false);
  const [teamOpen, setTeamOpen] = useState(false);
  const [peopleOpen, setPeopleOpen] = useState(false);
  const sync = useSyncStatus();
  const activeTeam = sync.teamId ? { id: sync.teamId, name: sync.teamName ?? '' } : null;
  const mainRef = useRef<HTMLElement>(null);
  const keepRef = useRef<HTMLButtonElement>(null);
  const removeRef = useRef<HTMLButtonElement>(null);

  // Same count as the board's "All" chip (every card), so the two never disagree.
  const boardTotal = boardCount(tasks);
  const today = todayIso();
  const overdue = tasks.filter((t) => isOverdue(t.due, today, t.status === 'done')).length;
  // Real from the first load: never-extracted notes are counted in the background.
  const decisionPreviews = useDecisionPreviews(notes, members);
  const decisionCount = decisionTotal(notes, decisionPreviews);
  const activeNav: NavId | 'profile' = route.view === 'board' || route.view === 'decisions' || route.view === 'profile' ? route.view : 'notes';
  const viewKey = activeNav;
  const pageKey = route.view === 'note' ? `note:${route.id}` : route.view;

  // /app opens the most recent note on tablet/desktop; unknown paths go back to /app.
  useEffect(() => {
    if (route.view === 'not-found') {
      navigate('/app', { replace: true });
      return;
    }
    if (route.view === 'home' && isDesktopish()) {
      const recent = mostRecent(getState().notes);
      if (recent) navigate(formatRoute({ view: 'note', id: recent.id, decisionStart: null, query: null }), { replace: true });
    }
  }, [route]);

  // Route change (not the first render, not the /app redirect): focus the view heading, reset scroll.
  const prevPage = useRef<string | null>(null);
  useEffect(() => {
    const prev = prevPage.current;
    prevPage.current = pageKey;
    if (prev === null || prev === pageKey || pageKey === 'home' || pageKey === 'not-found') return;
    if (prev === 'home' && isDesktopish()) return;
    const main = mainRef.current;
    if (!main) return;
    main.querySelector<HTMLElement>('h1[tabindex="-1"]')?.focus({ preventScroll: true });
    if (!lastNavigationWasPop()) main.scrollTo({ top: 0 });
  }, [pageKey]);

  // Global keyboard map (one listener).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();
      if (mod && !e.altKey && !e.shiftKey && key === 'k') {
        e.preventDefault();
        togglePalette();
        return;
      }
      if (isTextField(e.target)) return;
      if (e.key === '/' && !mod && !e.altKey) {
        e.preventDefault();
        openPalette();
        return;
      }
      if (mod && !e.altKey && !e.shiftKey && key === 'z') {
        const undo = getToasts().filter((t) => t.action?.label === 'Undo');
        if (!undo.length) return;
        e.preventDefault();
        if (restoreDeleted()) {
          undo.forEach((t) => dismissToast(t.id));
          toast({ text: 'Restored' });
        }
        return;
      }
      if (e.altKey && !mod && e.code === 'KeyN') {
        e.preventDefault();
        newNote();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const currentNote = route.view === 'note' ? notes.find((n) => n.id === route.id) : null;
  const docTitle =
    route.view === 'board'
      ? 'Board · Deskmind'
      : route.view === 'decisions'
        ? 'Decisions · Deskmind'
        : route.view === 'profile'
          ? 'Profile · Deskmind'
        : currentNote
          ? `${currentNote.title || 'Untitled note'} · Deskmind`
          : 'Notes · Deskmind';

  const count = (id: NavId) => (id === 'board' ? boardTotal : id === 'decisions' ? decisionCount : notes.length);
  const onDetail = route.view === 'note';

  // Folder picked in the sidebar: stay on the open note if it is in the folder, else open the folder's most recent note.
  const onFolderPick = (tag: string | null) => {
    const pool = tag ? notes.filter((n) => n.tags.includes(tag)) : notes;
    if (currentNote && pool.includes(currentNote)) return;
    const recent = mostRecent(pool);
    navigate(recent ? formatRoute({ view: 'note', id: recent.id, decisionStart: null, query: null }) : '/app');
  };

  /** The hidden file input lives in the notes view, which consumes the request (also right after navigation). */
  const importNote = () => {
    if (activeNav !== 'notes') navigate('/app');
    requestImport();
  };

  const workspaceName = activeTeam?.name || teamName;
  const accountItems = <AccountMenuItems members={members} onPeople={() => setPeopleOpen(true)} onTeam={() => setTeamOpen(true)} onReset={() => setResetOpen(true)} onSignOut={signOut} />;

  return (
    <MotionConfig reducedMotion="user" transition={{ ease: [0.23, 1, 0.32, 1], duration: 0.2 }}>
      <title>{docTitle}</title>
      {/* Desktop (>= 1024px): a quiet sidebar on the sunken backdrop, with the content on one raised sheet. */}
      <div className="flex h-[100dvh] flex-col overflow-hidden lg:sidebar-light">
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex min-h-0 flex-1 flex-col md:flex-row">
            {/* Desktop sidebar (>= 1024px): name, search, views, notes, account */}
            <nav aria-label="Workspace" className="hidden w-[248px] shrink-0 flex-col px-3 pb-2 pt-3 lg:flex xl:w-[264px]">
              <div className="flex h-9 items-center gap-1">
                <a href="/" aria-label="Deskmind home" className="grid size-9 shrink-0 place-items-center rounded-lg">
                  <Mark size={18} className="text-ink" />
                </a>
                <span className="min-w-0 truncate text-[14px] font-semibold leading-5 tracking-[-0.01em]">{workspaceName}</span>
              </div>
              <Button
                variant="accent"
                size="lg"
                data-tour="capture"
                icon={<Microphone size={16} weight="fill" aria-hidden />}
                onClick={openRecord}
                className="mt-3 w-full shrink-0"
              >
                Record a meeting
              </Button>
              <button
                type="button"
                onClick={() => openPalette()}
                className="press mt-3 flex h-10 shrink-0 items-center gap-2.5 rounded-full px-3.5 text-[14px] leading-5 text-muted hover:bg-ink/5 hover:text-ink"
              >
                <MagnifyingGlass size={16} aria-hidden />
                Search meetings
                <span className="ml-auto">
                  <Kbd keys="mod K" />
                </span>
              </button>
              <ul className="mt-2 flex flex-col gap-0.5">
                {NAV.map(({ id, label, href, icon: NavIcon }) => {
                  const on = activeNav === id;
                  return (
                    <li key={id}>
                      <a
                        href={href}
                        data-tour={id === 'board' ? 'board' : undefined}
                        onClick={(e) => onNavClick(e, href)}
                        aria-current={on ? 'page' : undefined}
                        className={cn(
                          'press relative flex h-10 items-center gap-2.5 rounded-full px-3.5 text-[14px] leading-5 transition-colors duration-[120ms]',
                          on ? 'font-medium text-ink' : 'text-muted hover:text-ink',
                        )}
                      >
                        {/* Shared-layout pill adapted from https://ui.aceternity.com/components/tabs */}
                        {on && (
                          <motion.span
                            layoutId="nav-pill"
                            aria-hidden
                            className="liquid absolute inset-0 rounded-full"
                            transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                          />
                        )}
                        <NavIcon size={16} weight={on ? 'fill' : 'regular'} aria-hidden className="relative" />
                        <span className="relative">{label}</span>
                        {id === 'board' && overdue > 0 && (
                          <span className="relative ml-auto text-[12px] font-normal leading-4 text-danger">{overdue} overdue</span>
                        )}
                        <span className={cn('relative font-mono text-[12px] font-normal tabular-nums leading-4 text-muted', !(id === 'board' && overdue > 0) && 'ml-auto')}>
                          <BumpCount value={count(id)} />
                        </span>
                      </a>
                    </li>
                  );
                })}
              </ul>
              <NoteList
                sidebar
                notes={notes}
                activeId={route.view === 'note' ? route.id : null}
                onNew={newNote}
                onImport={importNote}
                onRecord={openRecord}
                onFolderPick={onFolderPick}
                className="mt-6 flex-1"
              />
              {/* The menu opens across the whole row, so the row is its anchor. */}
              <div className="relative flex items-center gap-1">
                <Menu
                  label="Account"
                  className="static min-w-0 flex-1"
                  panelClassName="inset-x-0 bottom-full mb-1"
                  trigger={(t) => (
                    <button
                      {...t}
                      type="button"
                      aria-label={`Account and workspace: ${profileName ?? 'Guest'}`}
                      className="press flex h-11 w-full items-center gap-2.5 rounded-full px-2 text-left hover:bg-ink/5"
                    >
                      <Avatar name={profileName || null} />
                      <span className="min-w-0 flex-1 truncate text-[14px] leading-5 text-ink">{profileName ?? 'Guest'}</span>
                      <CaretUpDown size={14} aria-hidden className="mr-1 shrink-0 text-muted" />
                    </button>
                  )}
                >
                  {accountItems}
                </Menu>
                <ThemeToggle tooltip={false} className="size-9 rounded-full" />
              </div>
            </nav>

            {/* Tablet icon rail (768-1023px) */}
            <nav aria-label="Workspace" className="hidden w-16 shrink-0 flex-col items-center gap-2 border-r border-line bg-bg py-3 md:flex lg:hidden">
              <LogoMark />
              <IconButton label="Search" onClick={() => openPalette()} className="mt-2">
                <MagnifyingGlass size={16} aria-hidden />
              </IconButton>
              {NAV.map(({ id, label, href, icon: NavIcon }) => {
                const on = activeNav === id;
                return (
                  <IconButton
                    key={id}
                    label={label}
                    data-tour={id === 'board' ? 'board' : undefined}
                    aria-current={on ? 'page' : undefined}
                    onClick={() => navigate(href)}
                    className={cn('rounded-full', on && 'liquid text-ink')}
                  >
                    <NavIcon size={16} weight={on ? 'fill' : 'regular'} aria-hidden />
                  </IconButton>
                );
              })}
              <ThemeToggle className="mt-auto rounded-full" />
              <Menu
                label="Account"
                panelClassName="bottom-0 left-full ml-2 w-64"
                trigger={(t) => (
                  <IconButton {...t} label="Account and workspace" tooltip={false}>
                    <Avatar name={profileName || null} />
                  </IconButton>
                )}
              >
                {accountItems}
              </Menu>
            </nav>

            {/* Mobile top bar (< 768px), hidden on note detail (NotesView renders its own) */}
            {!onDetail && (
              <header className="flex shrink-0 items-center gap-2 bg-bg px-2 pt-[env(safe-area-inset-top)] md:hidden">
                <div className="flex h-14 min-w-0 flex-1 items-center gap-2">
                  <LogoMark />
                  <span className="min-w-0 flex-1 truncate text-[14px] font-medium leading-5">{workspaceName}</span>
                  <ThemeToggle tooltip={false} className="size-11" />
                  <Menu
                    label="Account"
                    panelClassName="right-0 top-full mt-1 w-[280px]"
                    trigger={(t) => (
                      <IconButton {...t} label="Account and workspace" tooltip={false} className="size-11">
                        <DotsThree size={20} aria-hidden />
                      </IconButton>
                    )}
                  >
                    {accountItems}
                  </Menu>
                </div>
              </header>
            )}

            <main ref={mainRef} className="flex min-h-0 min-w-0 flex-1 flex-col overflow-x-hidden lg:my-2 lg:mr-2 lg:rounded-2xl lg:border lg:border-line lg:bg-bg lg:shadow-card">
              <StorageBanner issue={issue} />
              {sync.conflict && <ClaimBanner />}
              {sync.status !== 'off' && (
                <div className="flex shrink-0 justify-end px-4 pt-2 md:px-6">
                  <SyncChip sync={sync} onOpen={() => setTeamOpen(true)} />
                </div>
              )}
              <motion.div
                key={viewKey}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.15 }}
                className="flex min-h-0 min-w-0 flex-1 flex-col"
              >
                {viewKey === 'board' ? (
                  <BoardView />
                ) : viewKey === 'decisions' ? (
                  <DecisionsView />
                ) : viewKey === 'profile' ? (
                  <Suspense fallback={null}>
                    <ProfileView onTeam={() => setTeamOpen(true)} />
                  </Suspense>
                ) : (
                  <NotesView onOpenBoard={() => navigate('/app/board')} />
                )}
              </motion.div>
            </main>

            {/* Phone tab bar: a glass capsule in thumb reach with Record in the middle. Hidden on note detail. */}
            {!onDetail && (
              <nav aria-label="Workspace tabs" data-toast-avoid className="shrink-0 bg-bg px-3 pb-[max(8px,env(safe-area-inset-bottom))] pt-1 md:hidden">
                <ul className="glass-bar grid h-16 grid-cols-5 items-center rounded-full px-2">
                  <PhoneTab {...NAV[0]} on={activeNav === 'notes'} />
                  <PhoneTab {...NAV[1]} on={activeNav === 'board'} alert={overdue > 0 ? `${overdue} overdue` : null} />
                  <li className="grid place-items-center">
                    <button type="button" data-tour="capture" aria-label="Record a meeting" onClick={openRecord} className="accent-glass grid size-13 place-items-center">
                      <Microphone size={22} weight="fill" aria-hidden />
                    </button>
                  </li>
                  <PhoneTab {...NAV[2]} on={activeNav === 'decisions'} />
                  <li className="flex">
                    <button type="button" onClick={() => openPalette()} className={cn(PHONE_TAB, 'text-muted')}>
                      <MagnifyingGlass size={20} aria-hidden />
                      Search
                    </button>
                  </li>
                </ul>
              </nav>
            )}
          </div>
        </div>
      </div>

      <CommandPalette />
      <DemoLauncher />
      <CallLauncher />
      <MeetingStarter />
      <ExtensionSync />
      <Walkthrough />
      <Toaster />
      {ui.recordOpen && (
        <Suspense fallback={null}>
          <RecordDialog onClose={closeRecord} callCode={ui.recordCall} meeting={ui.recordMeeting} />
        </Suspense>
      )}
      {ui.scheduleOpen && (
        <Suspense fallback={null}>
          <ScheduleDialog onClose={closeSchedule} />
        </Suspense>
      )}

      {teamOpen && (
        <Suspense fallback={null}>
          <TeamPanel
            open={teamOpen}
            onClose={() => setTeamOpen(false)}
            activeTeamId={activeTeam?.id ?? null}
            onActiveTeam={(id, name) => setActiveTeam(id, name)}
          />
        </Suspense>
      )}

      <Dialog open={signOutOpen} onClose={() => setSignOutOpen(false)} labelledBy={SIGN_OUT_TITLE_ID} size="sm" initialFocusRef={removeRef}>
        <h2 id={SIGN_OUT_TITLE_ID} className="text-[20px] font-medium leading-6 tracking-[-0.01em] text-ink">
          Sign out of Deskmind?
        </h2>
        <p className="mt-2 text-[14px] leading-5 text-muted">
          Your team keeps its tasks and decisions. Notes are stored only in this browser: remove them on a shared computer, keep them on your own.
        </p>
        <div className="mt-6 flex flex-wrap justify-end gap-2">
          <Button variant="secondary" onClick={() => setSignOutOpen(false)}>
            Cancel
          </Button>
          <Button variant="secondary" onClick={() => void finishSignOut(true)}>
            Keep on this device
          </Button>
          <Button ref={removeRef} variant="danger" onClick={() => void finishSignOut(false)}>
            Remove and sign out
          </Button>
        </div>
      </Dialog>

      <Dialog open={peopleOpen} onClose={() => setPeopleOpen(false)} labelledBy={PEOPLE_TITLE_ID} size="sm">
        <h2 id={PEOPLE_TITLE_ID} className="text-[20px] font-medium leading-6 tracking-[-0.01em] text-ink">
          People
        </h2>
        <p className="mb-4 mt-2 text-[14px] leading-5 text-muted">
          Deskmind matches these names when someone takes a task in a meeting.{hasBackend() ? ' To share the board with them, open Team.' : ''}
        </p>
        <PeopleForm />
        <div className="mt-6 flex justify-end">
          <Button onClick={() => setPeopleOpen(false)}>Done</Button>
        </div>
      </Dialog>

      <Dialog open={resetOpen} onClose={() => setResetOpen(false)} labelledBy={RESET_TITLE_ID} size="sm" initialFocusRef={keepRef}>
        <h2 id={RESET_TITLE_ID} className="text-[20px] font-medium leading-6 tracking-[-0.01em] text-ink">
          Clear this workspace?
        </h2>
        <p className="mt-2 text-[14px] leading-5 text-muted">
          Every note, task and person in this browser is removed. This cannot be undone.{activeTeam ? ' Tasks already shared with your team stay there and come back here.' : ''}
        </p>
        <div className="mt-6 flex flex-wrap justify-end gap-2">
          <Button ref={keepRef} variant="secondary" onClick={() => setResetOpen(false)}>
            Keep my workspace
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              resetWorkspace();
              setResetOpen(false);
              navigate('/app');
            }}
          >
            Clear workspace
          </Button>
        </div>
      </Dialog>
    </MotionConfig>
  );
}
