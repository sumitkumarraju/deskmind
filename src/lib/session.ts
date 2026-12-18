// Device session for the route guard (quick 260219). Until real accounts arrive in Phase 4 a
// "session" is only a display name on this device. It never holds an email or a password.
// Remembered sessions live in localStorage; others in sessionStorage (gone when the tab closes).

export const SESSION_KEY = 'deskmind:session';
const MAX_NAME = 80;

export type Session = { name: string; createdAt: number; remember: boolean };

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
    const { name, createdAt, remember } = v as Record<string, unknown>;
    if (typeof name !== 'string' || typeof createdAt !== 'number' || typeof remember !== 'boolean') return null;
    return { name: name.trim().slice(0, MAX_NAME), createdAt, remember };
  } catch {
    return null;
  }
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

/** Stores { name, createdAt, remember } only. An empty name is a guest session. */
export function saveSession(
  { name, remember }: { name: string; remember: boolean },
  stores: Stores = browserStores(),
  now: number = Date.now(),
): Session {
  const session: Session = { name: name.trim().slice(0, MAX_NAME), createdAt: now, remember };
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

/** Where "Open workspace" goes: straight to /app when signed in, else the sign-in page. */
export function workspaceTarget(signedIn: boolean): string {
  return signedIn ? '/app' : loginPath('/app');
}

/**
 * Route guard. Given the current path and query, returns the path to replace the URL with, or
 * null when the location can stay as it is.
 */
export function guardRedirect(pathname: string, search: string, signedIn: boolean): string | null {
  const inApp = pathname === '/app' || pathname.startsWith('/app/');
  const inLogin = pathname === '/login' || pathname === '/login/';
  if (inApp && !signedIn) return loginPath(pathname + search);
  if (inLogin && signedIn) return safeNext(new URLSearchParams(search).get('next'));
  return null;
}
