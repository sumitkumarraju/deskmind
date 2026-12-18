import { cn } from '../../lib/cn.ts';

/** Pulsing placeholder block. `label` is announced to screen readers. */
export function Skeleton({ className, label }: { className?: string; label?: string }) {
  return (
    <>
      <div aria-hidden className={cn('skeleton rounded-lg bg-sunken', className)} />
      {label && <span className="sr-only">{label}</span>}
    </>
  );
}
