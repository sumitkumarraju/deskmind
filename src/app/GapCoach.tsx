// Gap coach list (F-1): the follow-up questions a good PM would ask before the meeting ends.
// Shared by the live record dialog ("Before you hang up") and the review panel ("Open questions").
// Pure view: callers compute the gaps with findGaps. Prompts are React text nodes only (T-03.1-05).
import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Question } from '@phosphor-icons/react';
import { Button } from '../components/ui/Button.tsx';
import { gapsAsText, type Gap } from '../engine/gaps.ts';
import { plural } from '../lib/format.ts';
import { toast } from '../lib/toast.ts';

const EASE = [0.23, 1, 0.32, 1] as const;
const COPIED_MS = 1500;

/** `bare`: no box and no heading, for use inside a row that already names it. */
export function GapCoach({ gaps, heading, copyable, bare }: { gaps: readonly Gap[]; heading: string; copyable?: boolean; bare?: boolean }) {
  const reduced = useReducedMotion();
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  if (gaps.length === 0) return null;

  const copy = () => {
    navigator.clipboard.writeText(gapsAsText(gaps)).then(
      () => {
        setCopied(true);
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => setCopied(false), COPIED_MS);
      },
      () => toast({ text: 'Could not copy. Select the text instead.', tone: 'error' }),
    );
  };

  const motionProps = reduced
    ? {}
    : {
        initial: { opacity: 0, y: 4 },
        animate: { opacity: 1, y: 0 },
        exit: { opacity: 0, y: -4 },
        transition: { duration: 0.2, ease: EASE },
      };

  const copyButton = copyable && (
    <Button variant={bare ? 'ghost' : 'secondary'} size="sm" onClick={copy} className={bare ? '-ml-3.5 mt-2' : undefined}>
      {copied ? 'Copied' : bare ? 'Copy questions' : 'Copy'}
    </Button>
  );

  return (
    <section aria-label={heading} className={bare ? 'w-full text-left' : 'mt-4 w-full rounded-xl border border-line bg-sunken px-3 py-3 text-left'}>
      {!bare && (
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[12px] font-medium leading-4 text-muted">{heading}</h3>
          {copyButton}
        </div>
      )}
      <p aria-live="polite" className="sr-only">
        {plural(gaps.length, 'open question', 'open questions')}
      </p>
      <ul className={bare ? 'flex flex-col gap-2' : 'mt-2 flex flex-col gap-2'}>
        <AnimatePresence initial={false}>
          {gaps.map((gap) => (
            <motion.li key={gap.id} layout={!reduced} className="flex items-start gap-2 text-[14px] leading-5 text-ink" {...motionProps}>
              <Question size={12} aria-hidden className="mt-[4px] shrink-0 text-accent-text" />
              <span className="min-w-0">{gap.prompt}</span>
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>
      {bare && copyButton}
    </section>
  );
}
