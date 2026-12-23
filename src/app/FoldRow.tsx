import { useId, type ReactNode } from 'react';
import { CaretRight } from '@phosphor-icons/react';
import { cn } from '../lib/cn.ts';
import { useRememberedOpen } from '../lib/panels.ts';

type Props = {
  label: string;
  count: number;
  /** localStorage key for the remembered open state (closed by default). */
  storageKey: string;
  /** Short note that needs attention, shown while the row is closed. */
  hint?: string | null;
  children: ReactNode;
};

/** One quiet line (label, count) that opens to its content. Used for the secondary lists of the review panel. */
export function FoldRow({ label, count, storageKey, hint, children }: Props) {
  const [open, setOpen] = useRememberedOpen(storageKey, false);
  const id = useId();
  return (
    <section aria-label={label} className="border-b border-line last:border-b-0">
      <h3>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen(!open)}
          className="press flex h-12 w-full items-center gap-2 rounded-lg px-2 text-left text-[14px] leading-5 text-ink hover:bg-ink/5"
        >
          {label}
          {!open && hint && <span className="min-w-0 truncate text-[12px] leading-4 text-accent-text">{hint}</span>}
          <span className="ml-auto font-mono text-[12px] tabular-nums leading-4 text-muted">{count}</span>
          <CaretRight size={12} weight="bold" aria-hidden className={cn('shrink-0 text-muted motion-safe:transition-transform', open && 'rotate-90')} />
        </button>
      </h3>
      <div id={id} hidden={!open} className="px-2 pb-4 pt-1">
        {open && children}
      </div>
    </section>
  );
}
