import { useSyncExternalStore, type FormEvent, type MouseEvent, type ReactNode } from 'react';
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

// Sign-in page (quick 260219). Accounts arrive in Phase 4; until then the form saves a device session
// (display name only, see lib/session) and opens `next`. Email and password are never stored or sent.
export function Login() {
  const dark = useSyncExternalStore(subscribeScheme, prefersDark, () => false);
  const reduce = useReducedMotion();

  const next = safeNext(new URLSearchParams(window.location.search).get('next'));

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const name = displayName(String(data.get('firstname') ?? ''), String(data.get('lastname') ?? ''));
    saveSession({ name, remember: data.get('remember') === 'on' });
    navigate(next, { replace: true });
  };

  // Guest session, remembered on this device so the sign-in page is not shown again.
  const continueAsGuest = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    saveSession({ name: '', remember: true });
    navigate(next, { replace: true });
  };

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
            Turn meetings into tasks on your own device. Add your name and we will open your workspace.
          </p>

          <form className="my-8" onSubmit={handleSubmit}>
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
            <LabelInputContainer className="mb-4">
              <Label htmlFor="email">Email address</Label>
              {/* No name attribute: the value never enters the submitted form data. */}
              <Input id="email" placeholder="priya@company.com" type="email" autoComplete="email" />
            </LabelInputContainer>
            <LabelInputContainer className="mb-4">
              <Label htmlFor="password">Password</Label>
              <Input
                id="password"
                placeholder="••••••••"
                type="password"
                autoComplete="new-password"
                aria-describedby="password-note"
              />
              <p id="password-note" className="text-xs text-neutral-600 dark:text-neutral-300">
                Accounts arrive soon. For now your workspace stays in this browser.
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

            <button
              className="group/btn relative block h-10 w-full rounded-md bg-gradient-to-br from-black to-neutral-600 font-medium text-white shadow-[0px_1px_0px_0px_#ffffff40_inset,0px_-1px_0px_0px_#ffffff40_inset] dark:bg-zinc-800 dark:from-zinc-900 dark:to-zinc-900 dark:shadow-[0px_1px_0px_0px_#27272a_inset,0px_-1px_0px_0px_#27272a_inset]"
              type="submit"
            >
              Continue &rarr;
              <BottomGradient />
            </button>

            <div className="my-8 h-[1px] w-full bg-gradient-to-r from-transparent via-neutral-300 to-transparent dark:via-neutral-700" />

            <div className="flex flex-col space-y-4">
              <SocialButton icon={<IconBrandGithub className="h-4 w-4 text-neutral-800 dark:text-neutral-300" />} label="GitHub" />
              <SocialButton icon={<IconBrandGoogle className="h-4 w-4 text-neutral-800 dark:text-neutral-300" />} label="Google" />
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

// Source GitHub/Google button, disabled until Phase 4 auth, with a visible "Coming soon" note.
function SocialButton({ icon, label }: { icon: ReactNode; label: string }) {
  return (
    <button
      className="group/btn shadow-input relative flex h-10 w-full items-center justify-start space-x-2 rounded-md bg-gray-50 px-4 font-medium text-black disabled:cursor-not-allowed dark:bg-zinc-900 dark:shadow-[0px_0px_1px_1px_#262626]"
      type="button"
      disabled
    >
      {icon}
      <span className="text-sm text-neutral-700 dark:text-neutral-300">{label}</span>
      <span className="ml-auto text-xs text-neutral-600 dark:text-neutral-400">Coming soon</span>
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
