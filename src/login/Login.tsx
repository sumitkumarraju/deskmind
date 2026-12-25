import { useEffect, useState, type FormEvent, type MouseEvent, type ReactNode } from 'react';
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
import { displayName, loginPath, safeNext, saveSession } from '../lib/session.ts';
import {
  getBackend,
  hasBackend,
  rememberRedirectStore,
  sessionStoreFor,
  socialReturnStores,
  type BackendClient,
} from '../lib/cloud/backend.ts';
import { useDark } from '../lib/theme.ts';
import { EmailVerified } from './EmailVerified.tsx';

// Warm skies in the product's own colours, instead of the source's daytime blue.
const DAWN = { skyTopColor: '#e39a70', skyBottomColor: '#fbe0cb', cloudColor: '#fffaf5' } as const;
const DUSK = { skyTopColor: '#1a1420', skyBottomColor: '#6b3a24', cloudColor: '#f2d9c4' } as const;

const HEADING = [
  { text: 'Start' },
  { text: 'with' },
  { text: 'Deskmind.', className: 'text-accent-text dark:text-accent-text' },
];
const WORD_SIZE = 'text-2xl sm:text-3xl';

type Mode = 'sign-up' | 'sign-in' | 'forgot' | 'reset';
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
    case 'EMAIL_NOT_VERIFIED':
      return 'Confirm your email first. We sent you a link.';
    case 'INVALID_TOKEN':
    case 'TOKEN_EXPIRED':
      return 'That link has expired or was already used. Ask for a new one.';
    case 'over_request_rate_limit':
      return 'Too many tries. Wait a minute, then try again.';
    default:
      return 'Something went wrong. Try again.';
  }
}

const COPY: Record<Mode, { intro: string; submit: string; busy: string }> = {
  'sign-up': {
    intro: 'Create an account to share tasks and decisions with your team.',
    submit: 'Create account →',
    busy: 'Creating account…',
  },
  'sign-in': { intro: 'Welcome back. Sign in to open your workspace.', submit: 'Sign in →', busy: 'Signing in…' },
  forgot: { intro: "Enter your email and we'll send you a link to set a new password.", submit: 'Send the link →', busy: 'Sending…' },
  reset: { intro: 'Choose a new password for your account.', submit: 'Save password →', busy: 'Saving…' },
};

/** Where the emailed confirmation link returns. A bad or expired link never gets here: the backend shows its own page. */
const verifiedUrl = (next: string) => `${location.origin}/login?verified=1&next=${encodeURIComponent(next)}`;

/** Saves the device copy of the signed-in account and opens `next`. False when there is no session. */
async function finishSignIn(client: BackendClient, fallbackName: string, email: string, remember: boolean, next: string): Promise<boolean> {
  const { data } = await client.auth.getSession();
  const user = data.session?.user;
  if (!user) return false;
  saveSession({ name: user.name || fallbackName, remember, account: { userId: user.id, email: user.email || email } });
  markAccountUsed();
  // A demo tried before signing in never becomes part of the account.
  await import('../lib/store.ts').then((m) => m.dropSample()).catch(() => {});
  navigate(next, { replace: true });
  return true;
}

// Sign-in page (quick 260219, real accounts in 04-02). Email and password go only to the Gen 3
// backend through the SDK (lib/cloud/backend.ts); the device session keeps the display name and the
// account id for the route guard. "Continue without an account" keeps the guest workspace.
export function Login() {
  const dark = useDark();
  const reduce = useReducedMotion();

  const params = new URLSearchParams(window.location.search);
  const next = safeNext(params.get('next'));
  // The emailed reset link opens /login?reset=1&token=…
  const [resetToken] = useState(() => (params.get('reset') === '1' ? params.get('token') : null));
  const [mode, setMode] = useState<Mode>(() => (resetToken ? 'reset' : accountUsedHere() ? 'sign-in' : 'sign-up'));
  const [verified, setVerified] = useState(() => params.get('verified') === '1');
  /** The address waiting for a confirmation email, while "Send it again" is offered. */
  const [unconfirmed, setUnconfirmed] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(takeAuthNotice);
  const [providers, setProviders] = useState<Set<string>>(() => new Set());

  // Keep the one-time token out of the address bar, the history and anything copied from it.
  useEffect(() => {
    if (resetToken) window.history.replaceState(window.history.state, '', '/login');
  }, [resetToken]);

  const change = (to: Mode) => {
    setMode(to);
    setError(null);
    setNotice(null);
    setUnconfirmed(null);
  };

  // On to the sign-in form; a reload then opens the form, not the tick again.
  const continueVerified = () => {
    markAccountUsed();
    window.history.replaceState(window.history.state, '', loginPath(next));
    setVerified(false);
    change('sign-in');
  };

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
    setUnconfirmed(null);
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
      if (mode === 'forgot') {
        const r = await client.auth.requestPasswordReset({ email, redirectTo: `${location.origin}/login?reset=1` });
        if (r.error) {
          setError(authMessage(r.error));
          return;
        }
        // The same answer for an unknown address, so this page never tells who has an account.
        setMode('sign-in');
        setNotice('If that email has an account, a link is on its way. It works for 1 hour.');
        return;
      }
      if (mode === 'reset') {
        const r = await client.auth.resetPassword({ token: resetToken ?? '', newPassword: password });
        if (r.error) {
          setError(authMessage(r.error));
          if (r.error.code === 'INVALID_TOKEN' || r.error.code === 'TOKEN_EXPIRED') setMode('forgot');
          return;
        }
        setMode('sign-in');
        setNotice('Password changed. Sign in with the new one.');
        return;
      }
      if (mode === 'sign-up') {
        const r = await client.auth.signUp.email({
          email,
          password,
          name,
          callbackURL: verifiedUrl(next),
        });
        if (r.error) {
          setError(authMessage(r.error));
          if (r.error.code === 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL') setMode('sign-in');
          return;
        }
        if (!r.data?.session) {
          setNotice('Check your email to confirm your account, then sign in.');
          setUnconfirmed(email);
          setMode('sign-in');
          return;
        }
      } else {
        const r = await client.auth.signIn.email({ email, password });
        if (r.error) {
          setError(authMessage(r.error));
          if (r.error.code === 'EMAIL_NOT_VERIFIED') setUnconfirmed(email);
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

  const resend = async (email: string) => {
    setPending(true);
    try {
      const client = await getBackend('localStorage').catch(() => null);
      const r = await client?.auth.resendVerificationEmail({
        email,
        callbackURL: verifiedUrl(next),
      });
      setNotice(null);
      setError(null);
      if (!r || r.error) setError(authMessage(r ? r.error : { status: 0 }));
      // The backend sends at most one a minute and skips the rest without saying so.
      else setNotice('Sent. If nothing arrives in a minute, check spam, then try again.');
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
      <title>{verified ? 'Email verified | Deskmind' : 'Sign in to Deskmind'}</title>
      <div aria-hidden className="fixed inset-0">
        <CloudShader className="h-full min-h-0" {...(dark ? DUSK : DAWN)} />
      </div>

      <Glass as="header" className="fixed left-3 top-3 z-20 rounded-full pt-[env(safe-area-inset-top)]">
        <div className="flex h-12 items-center px-4">
          <Logo className="min-h-11" />
        </div>
      </Glass>

      <main className="relative z-10 flex min-h-svh items-center justify-center py-20 md:px-4">
        <div className="shadow-input mx-auto w-full max-w-md rounded-none bg-white p-4 md:rounded-2xl md:p-8 dark:bg-black">
          {verified ? (
            <EmailVerified onContinue={continueVerified} />
          ) : (
            <>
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
                {COPY[mode].intro}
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
                {mode !== 'reset' && (
                  <LabelInputContainer className="mb-4">
                    <Label htmlFor="email">Email address</Label>
                    {/* Sent only to the backend through the SDK; never stored by the app. */}
                    <Input id="email" name="email" placeholder="priya@company.com" type="email" autoComplete="email" required maxLength={320} />
                  </LabelInputContainer>
                )}
                {mode !== 'forgot' && (
                  <LabelInputContainer className="mb-4">
                    <div className="flex items-center justify-between">
                      <Label htmlFor="password">{mode === 'reset' ? 'New password' : 'Password'}</Label>
                      {mode === 'sign-in' && (
                        <button
                          type="button"
                          onClick={() => change('forgot')}
                          className="-my-3 inline-flex min-h-11 items-center text-sm text-neutral-700 underline underline-offset-4 hover:text-black dark:text-neutral-300 dark:hover:text-white"
                        >
                          Forgot password?
                        </button>
                      )}
                    </div>
                    <Input
                      id="password"
                      name="password"
                      placeholder="••••••••"
                      type="password"
                      autoComplete={mode === 'sign-in' ? 'current-password' : 'new-password'}
                      required
                      minLength={mode === 'sign-in' ? undefined : 8}
                      maxLength={128}
                      aria-describedby="password-note"
                    />
                    <p id="password-note" className="text-xs text-neutral-600 dark:text-neutral-300">
                      {mode === 'sign-in' ? '' : 'At least 8 characters. '}
                      {mode === 'reset' ? '' : 'Your notes stay in this browser. Only tasks and decisions sync to your team.'}
                    </p>
                  </LabelInputContainer>
                )}
                {(mode === 'sign-up' || mode === 'sign-in') && (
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
                )}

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
                {unconfirmed && (
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => void resend(unconfirmed)}
                    className="-mt-3 mb-3 inline-flex min-h-11 items-center text-sm font-medium text-black underline underline-offset-4 dark:text-white"
                  >
                    Send the email again
                  </button>
                )}

                <button
                  className="group/btn relative block h-10 w-full rounded-md bg-gradient-to-br from-black to-neutral-600 font-medium text-white shadow-[0px_1px_0px_0px_#ffffff40_inset,0px_-1px_0px_0px_#ffffff40_inset] dark:bg-zinc-800 dark:from-zinc-900 dark:to-zinc-900 dark:shadow-[0px_1px_0px_0px_#27272a_inset,0px_-1px_0px_0px_#27272a_inset]"
                  type="submit"
                  disabled={pending}
                >
                  {pending ? COPY[mode].busy : COPY[mode].submit}
                  <BottomGradient />
                </button>

                <p className="mt-4 text-center text-sm text-neutral-700 dark:text-neutral-300">
                  {signUp ? 'Already have an account?' : mode === 'sign-in' ? 'New to Deskmind?' : 'Remembered it?'}{' '}
                  <button
                    type="button"
                    onClick={() => change(mode === 'sign-in' ? 'sign-up' : 'sign-in')}
                    className="inline-flex min-h-11 items-center font-medium text-black underline underline-offset-4 dark:text-white"
                  >
                    {mode === 'sign-in' ? 'Create account' : 'Sign in'}
                  </button>
                </p>

                <div className="my-8 h-[1px] w-full bg-gradient-to-r from-transparent via-neutral-300 to-transparent dark:via-neutral-700" />

                {providers.size > 0 && (
                  <div className="flex flex-col space-y-4">
                    {providers.has('github') && (
                      <SocialButton
                        icon={<IconBrandGithub className="h-4 w-4 text-neutral-800 dark:text-neutral-300" />}
                        label="GitHub"
                        onClick={() => void startSocial('github', rememberChecked())}
                      />
                    )}
                    {providers.has('google') && (
                      <SocialButton
                        icon={<IconBrandGoogle className="h-4 w-4 text-neutral-800 dark:text-neutral-300" />}
                        label="Google"
                        onClick={() => void startSocial('google', rememberChecked())}
                      />
                    )}
                  </div>
                )}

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
            </>
          )}
        </div>
      </main>
    </div>
  );
}

// Source GitHub/Google button, rendered only for providers the backend serves (auth.getMethods()).
function SocialButton({ icon, label, onClick }: { icon: ReactNode; label: string; onClick: () => void }) {
  return (
    <button
      className="group/btn shadow-input relative flex h-10 w-full items-center justify-start space-x-2 rounded-md bg-gray-50 px-4 font-medium text-black dark:bg-zinc-900 dark:shadow-[0px_0px_1px_1px_#262626]"
      type="button"
      onClick={onClick}
    >
      {icon}
      <span className="text-sm text-neutral-700 dark:text-neutral-300">Continue with {label}</span>
      <BottomGradient />
    </button>
  );
}

const BottomGradient = () => {
  return (
    <>
      <span className="absolute inset-x-0 -bottom-px block h-px w-full bg-gradient-to-r from-transparent via-accent to-transparent opacity-0 transition duration-500 group-hover/btn:opacity-100" />
      <span className="absolute inset-x-10 -bottom-px mx-auto block h-px w-1/2 bg-gradient-to-r from-transparent via-accent to-transparent opacity-0 blur-sm transition duration-500 group-hover/btn:opacity-100" />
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
