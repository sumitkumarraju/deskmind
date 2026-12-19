import { Suspense, lazy, useEffect, useRef, useState, type MouseEvent } from 'react';
import { MotionConfig, motion } from 'motion/react';
import {
  ArrowCounterClockwise,
  DotsThree,
  Kanban,
  MagnifyingGlass,
  Notepad,
  Scales,
  ShieldCheck,
  SignOut,
  UsersThree,
  WarningCircle,
  type Icon,
} from '@phosphor-icons/react';
import { Mark } from '../components/Logo.tsx';
import { Avatar } from '../components/TaskCard.tsx';
import { Button } from '../components/ui/Button.tsx';
import { Dialog } from '../components/ui/Dialog.tsx';
import { IconButton } from '../components/ui/IconButton.tsx';
import { Kbd } from '../components/ui/Kbd.tsx';
import { Toaster } from '../components/ui/Toast.tsx';
import { cn } from '../lib/cn.ts';
import { boardCount } from '../lib/board.ts';
import { decisionTotal } from '../lib/decisions.ts';
import { lastNavigationWasPop, navigate, useRoute } from '../lib/router.ts';
import { formatRoute } from '../lib/routes.ts';
import { clearSession, getSession, loginPath } from '../lib/session.ts';
import { clearSdkSession, getBackend, sessionStoreFor } from '../lib/cloud/backend.ts';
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
import { closeRecord, openPalette, togglePalette, useUi } from '../lib/ui.ts';
import { BoardView } from './BoardView.tsx';
import { CommandPalette } from './CommandPalette.tsx';
import { DemoLauncher } from './DemoLauncher.tsx';
import { Walkthrough } from './Walkthrough.tsx';
import { DecisionsView } from './DecisionsView.tsx';
import { FolderList } from './FolderList.tsx';
import { NotesView } from './NotesView.tsx';
import { UpNextCard } from './UpNextCard.tsx';
import { useDecisionPreviews } from './useDecisionPreviews.ts';

// Recording (dialog, speech client, Whisper worker) loads on the first Record press only (D-19).
const RecordDialog = lazy(() => import('./RecordDialog.tsx'));
// Team panel (create/join/copy code) loads when first opened.
const TeamPanel = lazy(() => import('./TeamPanel.tsx'));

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

const RESET_TITLE_ID = 'reset-title';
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
  navigate(formatRoute({ view: 'note', id: n.id, decisionStart: null, query: null }));
}

function LogoMark() {
  return (
    <a href="/" aria-label="Deskmind home" className="grid size-11 place-items-center">
      <Mark size={20} className="text-ink" />
    </a>
  );
}

function PrivacyNote({ className }: { className?: string }) {
  return (
    <p className={cn('flex items-start gap-2 rounded-xl border border-line bg-surface p-3 text-[12px] leading-4 text-muted', className)}>
      <ShieldCheck size={16} weight="fill" className="shrink-0 text-accent-text" aria-hidden />
      AI runs on this device. Notes are never sent to an AI provider.
    </p>
  );
}

function StorageBanner({ issue }: { issue: StorageIssue }) {
  if (!issue) return null;
  let heading: string;
  let body: string | null = null;
  let actions;
  if (issue === 'migration-failed') {
    heading = 'Could not upgrade your saved workspace';
    body = 'Your old data is kept in this browser. Start from the sample workspace or try reloading.';
    actions = (
      <>
        <Button size="sm" onClick={() => location.reload()}>
          Reload
        </Button>
        <Button size="sm" variant="ghost" onClick={() => resetWorkspace()}>
          Use sample workspace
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
  const [menuOpen, setMenuOpen] = useState(false);
  const [teamOpen, setTeamOpen] = useState(false);
  const sync = useSyncStatus();
  const activeTeam = sync.teamId ? { id: sync.teamId, name: sync.teamName ?? '' } : null;
  const mainRef = useRef<HTMLElement>(null);
  const keepRef = useRef<HTMLButtonElement>(null);
  const removeRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  // Same count as the board's "All" chip (every card), so the two never disagree.
  const boardTotal = boardCount(tasks);
  // Real from the first load: never-extracted notes are counted in the background.
  const decisionPreviews = useDecisionPreviews(notes, members);
  const decisionCount = decisionTotal(notes, decisionPreviews);
  const activeNav: NavId = route.view === 'board' ? 'board' : route.view === 'decisions' ? 'decisions' : 'notes';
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

  // Mobile overflow menu: close on outside pointer or Esc.
  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const currentNote = route.view === 'note' ? notes.find((n) => n.id === route.id) : null;
  const docTitle =
    route.view === 'board'
      ? 'Board · Deskmind'
      : route.view === 'decisions'
        ? 'Decisions · Deskmind'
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

  return (
    <MotionConfig reducedMotion="user" transition={{ ease: [0.23, 1, 0.32, 1], duration: 0.2 }}>
      <title>{docTitle}</title>
      {/* Desktop (>= 1024px): the app sits in a window-like frame on a sunken backdrop (P-01). Below lg nothing changes. */}
      <div className="flex h-[100dvh] flex-col overflow-hidden lg:bg-sunken lg:p-2 xl:p-3">
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden lg:rounded-2xl lg:border lg:border-line lg:bg-bg lg:shadow-[0_1px_0_var(--color-line),0_24px_48px_-24px_rgb(0_0_0/0.25)]">
          {/* Frame title bar (>= 1024px) */}
          <div className="hidden h-10 shrink-0 items-center gap-2 border-b border-line px-2 lg:flex">
            <a href="/" aria-label="Deskmind home" className="grid size-8 place-items-center rounded-lg">
              <Mark size={16} className="text-ink" />
            </a>
            <span className="min-w-0 truncate text-[13px] leading-4 text-muted">{teamName}</span>
            <button
              type="button"
              onClick={() => openPalette()}
              className="press ml-auto flex h-7 w-64 items-center gap-2 rounded-lg border border-line bg-surface px-2.5 text-[13px] leading-4 text-muted transition-colors duration-[120ms] hover:text-ink"
            >
              <MagnifyingGlass size={14} aria-hidden />
              Search meetings
              <span className="ml-auto">
                <Kbd keys="mod K" />
              </span>
            </button>
          </div>
          <div className="flex min-h-0 flex-1 flex-col md:flex-row">
            {/* Desktop sidebar (>= 1024px) */}
            <nav aria-label="Workspace" className="hidden w-[232px] shrink-0 flex-col gap-1 overflow-y-auto border-r border-line bg-bg p-3 lg:flex">
              <div className="flex items-center gap-2 px-2 py-1.5">
                {profileName ? (
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate text-[14px] font-medium leading-5">{profileName}</span>
                    <span className="truncate text-[12px] leading-4 text-muted">{activeTeam?.name ?? teamName}</span>
                  </span>
                ) : (
                  <span className="min-w-0 truncate text-[14px] font-medium leading-5">{teamName}</span>
                )}
                <span aria-hidden className="ml-auto flex shrink-0 -space-x-2">
                  {members.slice(0, 4).map((m) => (
                    <span key={m} className="rounded-full ring-2 ring-bg">
                      <Avatar name={m} />
                    </span>
                  ))}
                </span>
                <span className="sr-only">Members: {members.join(', ')}</span>
              </div>
              <ul className="mt-2 flex flex-col gap-0.5">
                {NAV.map(({ id, label, href, icon: NavIcon }) => {
                  const on = activeNav === id;
                  const c = count(id);
                  return (
                    <li key={id}>
                      <a
                        href={href}
                        data-tour={id === 'board' ? 'board' : undefined}
                        onClick={(e) => onNavClick(e, href)}
                        aria-current={on ? 'page' : undefined}
                        className={cn(
                          'press relative flex h-8 items-center gap-2 rounded-lg px-3 text-[14px] leading-5 transition-colors duration-[120ms]',
                          on ? 'text-ink' : 'text-muted hover:text-ink',
                        )}
                      >
                        {/* Shared-layout pill adapted from https://ui.aceternity.com/components/tabs */}
                        {on && (
                          <motion.span
                            layoutId="nav-pill"
                            aria-hidden
                            className="absolute inset-0 rounded-lg bg-sunken"
                            transition={{ duration: 0.2, ease: [0.77, 0, 0.175, 1] }}
                          />
                        )}
                        <NavIcon size={16} weight={on ? 'fill' : 'regular'} aria-hidden className="relative" />
                        <span className="relative">{label}</span>
                        {c !== null && (
                          <span className="relative ml-auto font-mono text-[12px] tabular-nums leading-4 text-muted">
                            <BumpCount value={c} />
                          </span>
                        )}
                      </a>
                    </li>
                  );
                })}
              </ul>
              <FolderList notes={notes} onPick={onFolderPick} className="mt-5" />
              <div className="mt-auto flex flex-col gap-1 pt-5">
                <UpNextCard tasks={tasks} notes={notes} className="mb-1" />
                <PrivacyNote />
                <button
                  type="button"
                  onClick={() => setTeamOpen(true)}
                  className="press flex h-7 items-center gap-2 rounded-lg px-2 text-[12px] leading-4 text-muted hover:text-ink"
                >
                  <UsersThree size={14} aria-hidden /> Team{activeTeam ? `: ${activeTeam.name}` : ''}
                </button>
                <button
                  type="button"
                  onClick={() => setResetOpen(true)}
                  className="press flex h-7 items-center gap-2 rounded-lg px-2 text-[12px] leading-4 text-muted hover:text-ink"
                >
                  <ArrowCounterClockwise size={14} aria-hidden /> Reset sample workspace
                </button>
                <button
                  type="button"
                  onClick={signOut}
                  className="press flex h-7 items-center gap-2 rounded-lg px-2 text-[12px] leading-4 text-muted hover:text-ink"
                >
                  <SignOut size={14} aria-hidden /> Sign out
                </button>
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
                    className={cn(on && 'bg-sunken text-ink')}
                  >
                    <NavIcon size={16} weight={on ? 'fill' : 'regular'} aria-hidden />
                  </IconButton>
                );
              })}
              <IconButton label="Team" onClick={() => setTeamOpen(true)} className="mt-auto">
                <UsersThree size={16} aria-hidden />
              </IconButton>
              <IconButton label="Reset sample workspace" onClick={() => setResetOpen(true)}>
                <ArrowCounterClockwise size={16} aria-hidden />
              </IconButton>
              <IconButton label="Sign out" onClick={signOut}>
                <SignOut size={16} aria-hidden />
              </IconButton>
            </nav>

            {/* Mobile top bar (< 768px), hidden on note detail (NotesView renders its own) */}
            {!onDetail && (
              <header className="flex shrink-0 items-center gap-2 border-b border-line bg-bg px-2 pt-[env(safe-area-inset-top)] md:hidden">
                <div className="flex h-14 min-w-0 flex-1 items-center gap-2">
                  <LogoMark />
                  <span className="min-w-0 flex-1 truncate text-[14px] font-medium leading-5">{profileName ?? teamName}</span>
                  <IconButton label="Search" tooltip={false} onClick={() => openPalette()} className="size-11">
                    <MagnifyingGlass size={16} aria-hidden />
                  </IconButton>
                  <div ref={menuRef} className="relative">
                    <IconButton
                      label="More"
                      tooltip={false}
                      aria-expanded={menuOpen}
                      aria-controls="mobile-menu"
                      onClick={() => setMenuOpen((o) => !o)}
                      className="size-11"
                    >
                      <DotsThree size={20} aria-hidden />
                    </IconButton>
                    {menuOpen && (
                      <div
                        id="mobile-menu"
                        className="absolute right-0 top-full z-50 mt-1 flex w-[280px] flex-col gap-2 rounded-xl bg-surface p-2 shadow-popover"
                      >
                        <PrivacyNote className="border-0 bg-sunken" />
                        <button
                          type="button"
                          onClick={() => {
                            setMenuOpen(false);
                            setTeamOpen(true);
                          }}
                          className="press flex h-11 items-center gap-2 rounded-lg px-3 text-[14px] text-ink hover:bg-sunken"
                        >
                          <UsersThree size={16} aria-hidden /> Team
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setMenuOpen(false);
                            setResetOpen(true);
                          }}
                          className="press flex h-11 items-center gap-2 rounded-lg px-3 text-[14px] text-ink hover:bg-sunken"
                        >
                          <ArrowCounterClockwise size={16} aria-hidden /> Reset sample workspace
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setMenuOpen(false);
                            signOut();
                          }}
                          className="press flex h-11 items-center gap-2 rounded-lg px-3 text-[14px] text-ink hover:bg-sunken"
                        >
                          <SignOut size={16} aria-hidden /> Sign out
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </header>
            )}

            <main ref={mainRef} className="flex min-h-0 min-w-0 flex-1 flex-col overflow-x-hidden">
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
                ) : (
                  <NotesView onOpenBoard={() => navigate('/app/board')} />
                )}
              </motion.div>
            </main>

            {/* Mobile bottom tab bar, hidden on note detail */}
            {!onDetail && (
              <nav aria-label="Workspace tabs" data-toast-avoid className="shrink-0 border-t border-line bg-bg pb-[env(safe-area-inset-bottom)] md:hidden">
                <ul className="grid h-14 grid-cols-4">
                  {NAV.map(({ id, label, href, icon: NavIcon }) => {
                    const on = activeNav === id;
                    return (
                      <li key={id} className="flex">
                        <a
                          href={href}
                          data-tour={id === 'board' ? 'board' : undefined}
                          onClick={(e) => onNavClick(e, href)}
                          aria-current={on ? 'page' : undefined}
                          className={cn(
                            'press flex min-h-11 flex-1 flex-col items-center justify-center gap-1 text-[12px] leading-4',
                            on ? 'text-ink' : 'text-muted',
                          )}
                        >
                          <NavIcon size={20} weight={on ? 'fill' : 'regular'} aria-hidden />
                          {label}
                        </a>
                      </li>
                    );
                  })}
                  <li className="flex">
                    <button
                      type="button"
                      onClick={() => openPalette()}
                      className="press flex min-h-11 flex-1 flex-col items-center justify-center gap-1 text-[12px] leading-4 text-muted"
                    >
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
      <Walkthrough />
      <Toaster />
      {ui.recordOpen && (
        <Suspense fallback={null}>
          <RecordDialog onClose={closeRecord} />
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

      <Dialog open={resetOpen} onClose={() => setResetOpen(false)} labelledBy={RESET_TITLE_ID} size="sm" initialFocusRef={keepRef}>
        <h2 id={RESET_TITLE_ID} className="text-[20px] font-medium leading-6 tracking-[-0.01em] text-ink">
          Reset to the sample workspace?
        </h2>
        <p className="mt-2 text-[14px] leading-5 text-muted">
          This replaces every note and task in this browser with the sample team. This cannot be undone.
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
            Reset workspace
          </Button>
        </div>
      </Dialog>
    </MotionConfig>
  );
}
