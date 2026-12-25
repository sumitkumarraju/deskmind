import { useEffect, useRef } from 'react';
import { motion, useReducedMotion } from 'motion/react';

/** Shown when the emailed confirmation link brings someone back: a drawn tick, then on to sign in. */
export function EmailVerified({ onContinue }: { onContinue: () => void }) {
  const reduce = useReducedMotion();
  const heading = useRef<HTMLHeadingElement>(null);

  // The page opens on this message, so a screen reader starts here.
  useEffect(() => heading.current?.focus(), []);

  return (
    <div className="flex flex-col items-center py-6 text-center">
      <motion.div
        aria-hidden
        className="grid size-24 place-items-center rounded-full bg-accent text-accent-ink"
        initial={reduce ? false : { scale: 0.5, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ type: 'spring', stiffness: 260, damping: 20 }}
      >
        <svg viewBox="0 0 48 48" className="size-12" fill="none" stroke="currentColor" strokeWidth={5} strokeLinecap="round" strokeLinejoin="round">
          <motion.path
            d="M11 25.5 20.5 35 38 15"
            initial={reduce ? false : { pathLength: 0, opacity: 0 }}
            animate={{ pathLength: 1, opacity: 1 }}
            transition={{ pathLength: { delay: 0.25, duration: 0.45, ease: [0.22, 1, 0.36, 1] }, opacity: { delay: 0.25, duration: 0.01 } }}
          />
        </svg>
      </motion.div>
      <h1 ref={heading} tabIndex={-1} className="mt-6 text-2xl font-bold text-black outline-none sm:text-3xl dark:text-white">
        Email verified
      </h1>
      <p className="mt-2 max-w-[34ch] text-balance text-sm leading-6 text-neutral-600 dark:text-neutral-300">
        Your account is ready. Sign in to open your workspace.
      </p>
      <button
        type="button"
        onClick={onContinue}
        className="press accent-glass mt-8 inline-flex h-12 w-full items-center justify-center px-6 text-[15px] font-medium"
      >
        Sign in
      </button>
    </div>
  );
}
