// The only module that loads the Amplify Gen 3 client SDK (04-02, D-2). The SDK is pulled in with a
// dynamic import() on first use, so the landing page and the first paint of /app never download it.
// URL and publishable key are inlined at build by vite.config.ts `define` (Backend Rule 5); both are
// safe in browser code. Empty values mean "no backend here": cloud features stay off, guest mode works.

export type BackendClient = import('@aws-amplifygen3/backend-client-js').BackendClient;
export type SessionStoreChoice = 'localStorage' | 'sessionStorage';
export type BackendConfig = { url: string; key: string };

/** Null when either value is empty (cloud features off), else the trimmed pair. */
export function backendConfig(url: string | undefined | null, key: string | undefined | null): BackendConfig | null {
  const u = (url ?? '').trim();
  const k = (key ?? '').trim();
  return u && k ? { url: u, key: k } : null;
}

/** "Remember me" keeps the session across browser restarts; unchecked, until the tab closes. */
export function sessionStoreFor(remember: boolean): SessionStoreChoice {
  return remember ? 'localStorage' : 'sessionStorage';
}

function envConfig(): BackendConfig | null {
  try {
    // Exact expressions so Vite's define replaces them (outside Vite, import.meta.env is undefined).
    return backendConfig(import.meta.env.AMPLIFY_BACKEND_URL, import.meta.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY);
  } catch {
    return null;
  }
}

/** True when this build has a backend configured (no SDK load). */
export function hasBackend(): boolean {
  return envConfig() !== null;
}

const clients = new Map<SessionStoreChoice, Promise<BackendClient>>();

/**
 * One client per session store, created on first use. No authMode is passed: the SDK picks cookie
 * mode for the local stack (same host) and token mode for a deployed backend (another host).
 */
export function getBackend(store: SessionStoreChoice): Promise<BackendClient | null> {
  const cfg = envConfig();
  if (!cfg) return Promise.resolve(null);
  let p = clients.get(store);
  if (!p) {
    p = import('@aws-amplifygen3/backend-client-js').then(({ createClient }) =>
      createClient(cfg.url, cfg.key, { auth: { sessionStore: store } }),
    );
    p.catch(() => clients.delete(store)); // a failed chunk load can be retried
    clients.set(store, p);
  }
  return p;
}

// A redirect sign-in (social) is started with the session store picked on the sign-in page; the
// page it returns to reads it back here so the code is exchanged into the same store.
const REDIRECT_STORE_KEY = 'deskmind:auth-store';

export function rememberRedirectStore(store: SessionStoreChoice): void {
  try {
    localStorage.setItem(REDIRECT_STORE_KEY, store);
  } catch {
    // blocked storage: the default store is used
  }
}

export function redirectStore(): SessionStoreChoice {
  try {
    return localStorage.getItem(REDIRECT_STORE_KEY) === 'sessionStorage' ? 'sessionStorage' : 'localStorage';
  } catch {
    return 'localStorage';
  }
}

/**
 * The session store to read after a social redirect: only the one the sign-in page picked, so a
 * token left in the other store can never be taken for the new sign-in (MD-06).
 */
export function socialReturnStores(): SessionStoreChoice[] {
  return [redirectStore()];
}

// auth-js keeps a token-mode session under `<storageKey>:session` (default storageKey).
export const SDK_SESSION_KEY = 'backend-auth-token:session';

/**
 * Drops the SDK's locally stored session from both stores (MD-06). signOut() normally does this, but
 * it can throw before clearing, or the SDK chunk may not load offline; sign-out must not leave a
 * live token behind either way.
 */
export function clearSdkSession(stores: Pick<Storage, 'removeItem'>[] = browserStores()): void {
  for (const s of stores) {
    try {
      s.removeItem(SDK_SESSION_KEY);
    } catch {
      // blocked storage: nothing stored there
    }
  }
}

function browserStores(): Pick<Storage, 'removeItem'>[] {
  const out: Pick<Storage, 'removeItem'>[] = [];
  for (const k of ['localStorage', 'sessionStorage'] as const) {
    try {
      if (typeof globalThis[k] !== 'undefined') out.push(globalThis[k]);
    } catch {
      // access throws when storage is blocked
    }
  }
  return out;
}

/** The SDK's one-time redirect code parameter (auth-js CODE_PARAM). */
export const REDIRECT_CODE_PARAM = 'amplifygen3_code';
