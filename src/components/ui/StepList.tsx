// Adapted from https://ui.aceternity.com/components/multi-step-loader (inline list,
// not a full-screen overlay; every step is driven by real progress, no timers).
import { Check, WarningCircle } from '@phosphor-icons/react';
import { AnimatePresence, motion } from 'motion/react';
import { cn } from '../../lib/cn.ts';

export type StepState = 'pending' | 'active' | 'done' | 'error';
export type Step = { id: string; label: string; state: StepState; detail?: string; progress?: number | null };

function StepIcon({ state }: { state: StepState }) {
  if (state === 'done') return <Check size={16} weight="bold" aria-hidden className="text-ink" />;
  if (state === 'error') return <WarningCircle size={16} aria-hidden className="text-danger" />;
  return <span aria-hidden className={cn('block size-4 rounded-full border', state === 'active' ? 'border-ink' : 'border-line-strong')} />;
}

const STATE_TEXT: Record<StepState, string> = { pending: 'Pending', active: 'In progress', done: 'Done', error: 'Failed' };

export function StepList({ steps }: { steps: readonly Step[] }) {
  return (
    <ol className="flex flex-col gap-3">
      {steps.map((s) => {
        const pct = s.progress == null ? null : Math.max(0, Math.min(1, s.progress));
        return (
          <li key={s.id} className="flex items-start gap-3" aria-current={s.state === 'active' ? 'step' : undefined}>
            <span className="relative mt-[2px] grid size-4 shrink-0 place-items-center">
              <AnimatePresence mode="popLayout" initial={false}>
                <motion.span
                  key={s.state}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1, transition: { duration: 0.15 } }}
                  exit={{ opacity: 0, transition: { duration: 0.15 } }}
                  className="grid place-items-center"
                >
                  <StepIcon state={s.state} />
                </motion.span>
              </AnimatePresence>
            </span>
            <div className="min-w-0">
              <span className="relative inline-block">
                <span
                  className={cn(
                    'text-[14px] leading-5 transition-colors duration-150',
                    s.state === 'pending' ? 'text-muted' : s.state === 'error' ? 'text-danger' : 'text-ink',
                    s.state === 'active' && 'font-medium',
                  )}
                >
                  {s.label}
                </span>
                <span className="sr-only">, {STATE_TEXT[s.state]}</span>
                {s.state === 'active' && pct !== null && (
                  <span aria-hidden className="absolute -bottom-1 left-0 h-[2px] w-full">
                    <span
                      className="block h-full origin-left bg-accent transition-transform duration-200 ease-out"
                      style={{ transform: `scaleX(${pct})` }}
                    />
                  </span>
                )}
              </span>
              {s.detail && (s.state === 'active' || s.state === 'error') && (
                <p className="mt-1 font-mono text-[12px] leading-4 tabular-nums text-muted">{s.detail}</p>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
