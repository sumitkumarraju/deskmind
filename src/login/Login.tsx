import { useEffect, useState, useSyncExternalStore, type FormEvent, type MouseEvent, type ReactNode } from 'react';
import { useReducedMotion } from 'motion/react';
import { IconBrandGithub, IconBrandGoogle } from '@tabler/icons-react';
import { Logo } from '../components/Logo.tsx';
import { CloudShader } from '../components/ui/cloud-shader.tsx';
import { Input } from '../components/ui/input.tsx';
import { Label } from '../components/ui/label.tsx';
import { TypewriterEffectSmooth } from '../components/ui/typewriter-effect.tsx';
import { cn } from '../lib/utils.ts';
import { Glass } from '../landing/Glass.tsx';
import { navigate } from '../lib/router.ts';
import { displayName, safeNext, saveSession } from '../lib/session.ts';
import {
  getBackend,
  hasBackend,
  rememberRedirectStore,
  sessionStoreFor,
  socialReturnStores,
  type BackendClient,
} from '../lib/cloud/backend.ts';

// Dark theme sky: a warm dusk instead of the source's daytime blue (light theme keeps the source defaults).
const DUSK = { skyTopColor: '#1a1420', skyBottomColor: '#6b3a24', cloudColor: '#f2d9c4' } as const;

const DARK_QUERY = '(prefers-color-scheme: dark)';
function subscribeScheme(onChange: () => void) {
  const mq = window.matchMedia(DARK_QUERY);
  mq.addEventListener('change', onChange);
  return () => mq.removeEventListener('change', onChange);
}
const prefersDark = () => window.matchMedia(DARK_QUERY).matches;

const HEADING = [
  { text: 'Start' },
  { text: 'with' },
  { text: 'Deskmind.', className: 'text-accent-text dark:text-accent-text' },
];
const WORD_SIZE = 'text-2xl sm:text-3xl';

type Mode = 'sign-up' | 'sign-in';
type Provider = 'github' | 'google';

// Set after the first successful account sign-in in this browser, so the page opens on "Sign in".
const USED_KEY = 'deskmind:account-used';

function accountUsedHere(): boolean {
  try {
    return localStorage.getItem(USED_KEY) === '1';
  } catch {
    return false;
  }
}

function markAccountUsed() {
  try {
    localStorage.setItem(USED_KEY, '1');
  } catch {
    // blocked storage: the page just opens on "Create account" next time
  }
}

// One-time note left by the workspace when the backend ended the session.
function takeAuthNotice(): string | null {
  try {
    const v = sessionStorage.getItem('deskmind:auth-notice');
    sessionStorage.removeItem('deskmind:auth-notice');
    return v;
  } catch {
    return null;
  }
}

type AuthErr = { code?: string; status?: number } | null | undefined;

/** Plain sentences for SDK auth errors (backend-sdk-auth.md error codes; status 0 = unreachable). */
function authMessage(err: AuthErr): string {
  if (err?.status === 0) return "Can't reach the server. Check your connection or continue without an account.";
  switch (err?.code) {
    case 'PASSWORD_TOO_SHORT':
      return 'Use at least 8 characters.';
    case 'INVALID_EMAIL_OR_PASSWORD':
      return "That email and password don't match.";
    case 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL':
      return 'An account with that email exists. Sign in instead.';
    default:
      return 'Something went wrong. Try again.';
  }
}

/** Saves the device copy of the signed-in account and opens `next`. False when there is no session. */
async function finishSignIn(client: BackendClient, fallbackName: string, email: string, remember: boolean, next: string): Promise<boolean> {
  const { data } = await client.auth.getSession();
  const user = data.session?.user;
  if (!user) return false;
  saveSession({ name: user.name || fallbackName, remember, account: { userId: user.id, email: user.email || email } });
  markAccountUsed();
  navigate(next, { replace: true });
  return true;
}

// Sign-in page (quick 260219, real accounts in 04-02). Email and password go only to the Gen 3
// backend through the SDK (lib/cloud/backend.ts); the device session keeps the display name and the
// account id for the route guard. "Continue without an account" keeps the guest workspace.
export function Login() {
  const dark = useSyncExternalStore(subscribeScheme, prefersDark, () => false);
  const reduce = useReducedMotion();

  const params = new URLSearchParams(window.location.search);
  const next = safeNext(params.get('next'));
  const [mode, setMode] = useState<Mode>(() => (accountUsedHere() ? 'sign-in' : 'sign-up'));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(takeAuthNotice);
  const [providers, setProviders] = useState<Set<string>>(() => new Set());

  // Social buttons light up only for providers the backend serves (auth.getMethods()).
  useEffect(() => {
    if (!hasBackend()) return;
    let live = true;
    void getBackend('localStorage')
      .then((c) => c?.auth.getMethods())
      .then((r) => {
        if (live && r?.data) setProviders(new Set(r.data.social.map((p) => p.id)));
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  // Back from a social sign-in: the SDK has the session; save the device copy and go on.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('social') !== '1' || !hasBackend()) return;
    let live = true;
    void (async () => {
      // Only the store the sign-in page picked: a token left in the other one must not win (MD-06).
      for (const store of socialReturnStores()) {
        const client = await getBackend(store).catch(() => null);
        if (!live || !client) return;
        if (await finishSignIn(client, '', '', store === 'localStorage', next)) return;
      }
    })();
    return () => {
      live = false;
    };
  }, [next]);

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (pending) return;
    const data = new FormData(e.currentTarget);
    const email = String(data.get('email') ?? '').trim();
    const password = String(data.get('password') ?? '');
    const remember = data.get('remember') === 'on';
    const typed = displayName(String(data.get('firstname') ?? ''), String(data.get('lastname') ?? ''));
    const name = typed || email.split('@')[0].slice(0, 80);
    setError(null);
    setNotice(null);
    setPending(true);
    try {
      const client = await getBackend(sessionStoreFor(remember)).catch(() => null);
      if (!client) {
        setError(
          hasBackend()
            ? "Can't reach the server. Check your connection or continue without an account."
            : 'Accounts are unavailable here. Continue without an account below.',
        );
        return;
      }
      if (mode === 'sign-up') {
        const r = await client.auth.signUp.email({
          email,
          password,
          name,
          callbackURL: `${location.origin}/login?next=${encodeURIComponent(next)}`,
        });
        if (r.error) {
          setError(authMessage(r.error));
          if (r.error.code === 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL') setMode('sign-in');
          return;
        }
        if (!r.data?.session) {
          setNotice('Check your email to confirm your account, then sign in.');
          setMode('sign-in');
          return;
        }
      } else {
        const r = await client.auth.signIn.email({ email, password });
        if (r.error) {
          setError(authMessage(r.error));
          return;
        }
      }
      if (!(await finishSignIn(client, name, email, remember, next))) setError('Something went wrong. Try again.');
    } catch {
      setError('Something went wrong. Try again.');
    } finally {
      setPending(false);
    }
  };

  const startSocial = async (provider: Provider, remember: boolean) => {
    setError(null);
    const store = sessionStoreFor(remember);
    const client = await getBackend(store).catch(() => null);
    if (!client) {
      setError("Can't reach the server. Check your connection or continue without an account.");
      return;
    }
    rememberRedirectStore(store);
    const r = await client.auth.signIn.social({
      provider,
      callbackURL: `${location.origin}/login?social=1&next=${encodeURIComponent(next)}`,
    });
    if (r.error || !r.data?.url) {
      setError(authMessage(r.error));
      return;
    }
    location.assign(r.data.url);
  };

  const rememberChecked = () => (document.getElementById('remember') as HTMLInputElement | null)?.checked ?? true;

  // Guest session, remembered on this device so the sign-in page is not shown again.
  const continueAsGuest = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    saveSession({ name: '', remember: true });
    navigate(next, { replace: true });
  };

  const signUp = mode === 'sign-up';

  return (
    <div className="relative min-h-svh">
      <title>Sign in to Deskmind</title>
      <div aria-hidden className="fixed inset-0">
        <CloudShader className="h-full min-h-0" {...(dark ? DUSK : {})} />
      </div>

      <Glass as="header" className="fixed left-3 top-3 z-20 rounded-full pt-[env(safe-area-inset-top)]">
        <div className="flex h-12 items-center px-4">
          <Logo className="min-h-11" />
        </div>
      </Glass>

      <main className="relative z-10 flex min-h-svh items-center justify-center py-20 md:px-4">
        <div className="shadow-input mx-auto w-full max-w-md rounded-none bg-white p-4 md:rounded-2xl md:p-8 dark:bg-black">
          <h1 className="sr-only">Start with Deskmind.</h1>
          <div aria-hidden>
            {reduce ? (
              <div className="flex">
                <div className="whitespace-nowrap pb-2 font-bold">
                  {HEADING.map((w) => (
                    <span key={w.text} className={cn('text-black dark:text-white', w.className, WORD_SIZE)}>
                      {w.text}{' '}
                    </span>
                  ))}
                </div>
              </div>
            ) : (
              <TypewriterEffectSmooth
                words={HEADING.map((w) => ({ ...w, className: cn(w.className, WORD_SIZE) }))}
                className="my-0"
                cursorClassName="h-7 sm:h-8 bg-accent"
              />
            )}
          </div>
          <p className="mt-2 max-w-sm text-sm text-neutral-600 dark:text-neutral-300">
            {signUp
              ? 'Create an account to share tasks and decisions with your team.'
              : 'Welcome back. Sign in to open your workspace.'}
          </p>

          <form className="my-8" onSubmit={handleSubmit} aria-busy={pending}>
            {signUp && (
              <div className="mb-4 flex flex-col space-y-2 md:flex-row md:space-y-0 md:space-x-2">
                <LabelInputContainer>
                  <Label htmlFor="firstname">First name</Label>
                  <Input id="firstname" name="firstname" placeholder="Priya" type="text" autoComplete="given-name" maxLength={40} />
                </LabelInputContainer>
                <LabelInputContainer>
                  <Label htmlFor="lastname">Last name</Label>
                  <Input id="lastname" name="lastname" placeholder="Shah" type="text" autoComplete="family-name" maxLength={40} />
                </LabelInputContainer>
              </div>
            )}
            <LabelInputContainer className="mb-4">
              <Label htmlFor="email">Email address</Label>
              {/* Sent only to the backend through the SDK; never stored by the app. */}
              <Input id="email" name="email" placeholder="priya@company.com" type="email" autoComplete="email" required maxLength={320} />
            </LabelInputContainer>
            <LabelInputContainer className="mb-4">
              <Label htmlFor="password">Password</Label>
              <Input
                id="password"
                name="password"
                placeholder="••••••••"
                type="password"
                autoComplete={signUp ? 'new-password' : 'current-password'}
                required
                maxLength={128}
                aria-describedby="password-note"
              />
              <p id="password-note" className="text-xs text-neutral-600 dark:text-neutral-300">
                Your notes stay in this browser. Only tasks and decisions sync to your team.
              </p>
            </LabelInputContainer>
            <label htmlFor="remember" className="mb-6 flex min-h-11 cursor-pointer items-center gap-3 text-sm text-neutral-700 dark:text-neutral-300">
              <input
                id="remember"
                name="remember"
                type="checkbox"
                defaultChecked
                className="size-4 shrink-0 cursor-pointer rounded accent-[var(--accent-text)]"
              />
              Remember me on this device
            </label>

            {error && (
              <p role="alert" className="mb-4 text-sm text-red-700 dark:text-red-300">
                {error}
              </p>
            )}
            {notice && (
              <p role="status" className="mb-4 text-sm text-neutral-700 dark:text-neutral-200">
                {notice}
              </p>
            )}

            <button
              className="group/btn relative block h-10 w-full rounded-md bg-gradient-to-br from-black to-neutral-600 font-medium text-white shadow-[0px_1px_0px_0px_#ffffff40_inset,0px_-1px_0px_0px_#ffffff40_inset] dark:bg-zinc-800 dark:from-zinc-900 dark:to-zinc-900 dark:shadow-[0px_1px_0px_0px_#27272a_inset,0px_-1px_0px_0px_#27272a_inset]"
              type="submit"
              disabled={pending}
            >
              {pending ? (signUp ? 'Creating account…' : 'Signing in…') : signUp ? 'Create account →' : 'Sign in →'}
              <BottomGradient />
            </button>

            <p className="mt-4 text-center text-sm text-neutral-700 dark:text-neutral-300">
              {signUp ? 'Already have an account?' : 'New to Deskmind?'}{' '}
              <button
                type="button"
                onClick={() => {
                  setMode(signUp ? 'sign-in' : 'sign-up');
                  setError(null);
                  setNotice(null);
                }}
                className="inline-flex min-h-11 items-center font-medium text-black underline underline-offset-4 dark:text-white"
              >
                {signUp ? 'Sign in' : 'Create account'}
              </button>
            </p>

            <div className="my-8 h-[1px] w-full bg-gradient-to-r from-transparent via-neutral-300 to-transparent dark:via-neutral-700" />

            <div className="flex flex-col space-y-4">
              <SocialButton
                icon={<IconBrandGithub className="h-4 w-4 text-neutral-800 dark:text-neutral-300" />}
                label="GitHub"
                onClick={providers.has('github') ? () => void startSocial('github', rememberChecked()) : undefined}
              />
              <SocialButton
                icon={<IconBrandGoogle className="h-4 w-4 text-neutral-800 dark:text-neutral-300" />}
                label="Google"
                onClick={providers.has('google') ? () => void startSocial('google', rememberChecked()) : undefined}
              />
            </div>

            <div className="mt-6 flex justify-center">
              <a
                href={next}
                onClick={continueAsGuest}
                className="inline-flex min-h-11 items-center px-2 text-sm font-medium text-neutral-700 underline underline-offset-4 hover:text-black dark:text-neutral-300 dark:hover:text-white"
              >
                Continue without an account
              </a>
            </div>
          </form>
        </div>
      </main>
    </div>
  );
}

// Source GitHub/Google button: enabled when the backend serves the provider, else disabled with a
// visible "Coming soon" note.
function SocialButton({ icon, label, onClick }: { icon: ReactNode; label: string; onClick?: () => void }) {
  return (
    <button
      className="group/btn shadow-input relative flex h-10 w-full items-center justify-start space-x-2 rounded-md bg-gray-50 px-4 font-medium text-black disabled:cursor-not-allowed dark:bg-zinc-900 dark:shadow-[0px_0px_1px_1px_#262626]"
      type="button"
      disabled={!onClick}
      onClick={onClick}
    >
      {icon}
      <span className="text-sm text-neutral-700 dark:text-neutral-300">{onClick ? `Continue with ${label}` : label}</span>
      {!onClick && <span className="ml-auto text-xs text-neutral-600 dark:text-neutral-400">Coming soon</span>}
      <BottomGradient />
    </button>
  );
}

const BottomGradient = () => {
  return (
    <>
      <span className="absolute inset-x-0 -bottom-px block h-px w-full bg-gradient-to-r from-transparent via-cyan-500 to-transparent opacity-0 transition duration-500 group-hover/btn:opacity-100" />
      <span className="absolute inset-x-10 -bottom-px mx-auto block h-px w-1/2 bg-gradient-to-r from-transparent via-indigo-500 to-transparent opacity-0 blur-sm transition duration-500 group-hover/btn:opacity-100" />
    </>
  );
};

const LabelInputContainer = ({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) => {
  return (
    <div className={cn("flex w-full flex-col space-y-2", className)}>
      {children}
    </div>
  );
};
