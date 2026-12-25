// Device session for the route guard (quick 260219, accounts in 04-02). The record is a device copy
// of who is signed in: a display name, plus { userId, email } for a real account (guests have none).
// The backend SDK owns the actual token; this record never holds a password or a token.
// Remembered sessions live in localStorage; others in sessionStorage (gone when the tab closes).

export const SESSION_KEY = 'deskmind:session';
const MAX_NAME = 80;
const MAX_USER_ID = 100;
const MAX_EMAIL = 320;

export type Account = { userId: string; email: string };
export type Session = { name: string; createdAt: number; remember: boolean; account?: Account };

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
export type Stores = { local: Store | null; session: Store | null };

function browserStores(): Stores {
  const pick = (k: 'localStorage' | 'sessionStorage'): Store | null => {
    try {
      return typeof globalThis[k] === 'undefined' ? null : globalThis[k];
    } catch {
      return null; // access can throw when storage is blocked
    }
  };
  return { local: pick('localStorage'), session: pick('sessionStorage') };
}

/** First and last name joined into one trimmed display name, capped at 80 characters. */
export function displayName(first: string, last: string): string {
  return `${first.trim()} ${last.trim()}`.trim().replace(/\s+/g, ' ').slice(0, MAX_NAME);
}

/** Parses a stored session; anything malformed counts as signed out. */
export function parseSession(raw: string | null): Session | null {
  if (!raw) return null;
  try {
    const v: unknown = JSON.parse(raw);
    if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
    const { name, createdAt, remember, account } = v as Record<string, unknown>;
    if (typeof name !== 'string' || typeof createdAt !== 'number' || typeof remember !== 'boolean') return null;
    const session: Session = { name: name.trim().slice(0, MAX_NAME), createdAt, remember };
    const acc = parseAccount(account);
    if (acc) session.account = acc;
    return session;
  } catch {
    return null;
  }
}

/** A malformed account reads as no account (the session stays a device session). */
function parseAccount(v: unknown): Account | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const { userId, email } = v as Record<string, unknown>;
  if (typeof userId !== 'string' || typeof email !== 'string') return null;
  if (!userId || userId.length > MAX_USER_ID || email.length > MAX_EMAIL) return null;
  return { userId, email };
}

function read(store: Store | null): Session | null {
  try {
    return store ? parseSession(store.getItem(SESSION_KEY)) : null;
  } catch {
    return null;
  }
}

export function getSession(stores: Stores = browserStores()): Session | null {
  return read(stores.local) ?? read(stores.session);
}

/** The signed-in account on this device, or null for a guest or signed-out browser. */
export function getAccount(stores: Stores = browserStores()): Account | null {
  return getSession(stores)?.account ?? null;
}

export function isSignedIn(stores: Stores = browserStores()): boolean {
  return getSession(stores) !== null;
}

export function clearSession(stores: Stores = browserStores()): void {
  for (const s of [stores.local, stores.session]) {
    try {
      s?.removeItem(SESSION_KEY);
    } catch {
      // blocked storage: nothing to clear
    }
  }
}

/** Stores { name, createdAt, remember } and an account when given. An empty name without an account is a guest session. */
export function saveSession(
  { name, remember, account }: { name: string; remember: boolean; account?: Account },
  stores: Stores = browserStores(),
  now: number = Date.now(),
): Session {
  const session: Session = { name: name.trim().slice(0, MAX_NAME), createdAt: now, remember };
  const acc = parseAccount(account);
  if (acc) session.account = { userId: acc.userId, email: acc.email };
  clearSession(stores);
  const target = remember ? stores.local : stores.session;
  try {
    target?.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    // quota or blocked storage: the workspace still opens for this page view
  }
  return session;
}

/** Only same-origin workspace paths are allowed as a redirect target (no open redirect). */
export function safeNext(raw: string | null | undefined): string {
  if (!raw || raw.length > 2048 || /[\\\s]/.test(raw)) return '/app';
  return /^\/app([/?#]|$)/.test(raw) && !raw.startsWith('/app//') ? raw : '/app';
}

export function loginPath(next: string): string {
  return `/login?next=${encodeURIComponent(safeNext(next))}`;
}

/** Where "Open workspace" goes: straight to /app with an account, else the sign-up page (guests too). */
export function workspaceTarget(hasAccount: boolean): string {
  return hasAccount ? '/app' : loginPath('/app');
}

/**
 * Route guard. Given the current path and query, returns the path to replace the URL with, or
 * null when the location can stay as it is. A guest may open the sign-in page to create an account.
 */
export function guardRedirect(pathname: string, search: string, signedIn: boolean, hasAccount: boolean = signedIn): string | null {
  const inApp = pathname === '/app' || pathname.startsWith('/app/');
  const inLogin = pathname === '/login' || pathname === '/login/';
  if (inApp && !signedIn) return loginPath(pathname + search);
  const params = new URLSearchParams(search);
  // An emailed password link must open even where someone is already signed in.
  const resetting = params.get('reset') === '1' && params.has('token');
  if (inLogin && signedIn && hasAccount && !resetting) return safeNext(params.get('next'));
  return null;
}

/**
 * For a site without accounts: opening the workspace or the sign-in page starts a remembered guest
 * session, so guardRedirect then sends /login on to the workspace. An existing session is kept.
 */
export function openAsGuest(pathname: string, stores: Stores = browserStores()): void {
  if (/^\/(app|login)(\/|$)/.test(pathname) && !isSignedIn(stores)) saveSession({ name: '', remember: true }, stores);
}
