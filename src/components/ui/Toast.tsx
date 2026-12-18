import { WarningCircle, X } from '@phosphor-icons/react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { dismissToast, getToasts, subscribeToasts, type ToastItem } from '../../lib/toast.ts';
import { Button } from './Button.tsx';
import { IconButton } from './IconButton.tsx';

const EASE_OUT = [0.23, 1, 0.32, 1] as const;

/** Mount once in the workspace shell. Renders the toast stack, newest on top. */
export function Toaster() {
  const toasts = useSyncExternalStore(subscribeToasts, getToasts, getToasts);
  return (
    <div className="pointer-events-none fixed inset-x-4 bottom-[calc(72px+env(safe-area-inset-bottom))] z-[60] flex flex-col gap-2 md:inset-x-auto md:bottom-6 md:right-6 md:w-[360px]">
      <AnimatePresence initial={false}>
        {toasts.map((t) => (
          <ToastRow key={t.id} item={t} />
        ))}
      </AnimatePresence>
    </div>
  );
}

function ToastRow({ item }: { item: ToastItem }) {
  const remaining = useRef(item.duration);
  const startedAt = useRef(0);
  const timer = useRef<number | undefined>(undefined);
  const hovered = useRef(false);
  const pauseRef = useRef<() => void>(() => {});
  const resumeRef = useRef<() => void>(() => {});

  useEffect(() => {
    const id = item.id;
    const stop = () => {
      if (timer.current === undefined) return;
      window.clearTimeout(timer.current);
      timer.current = undefined;
      remaining.current -= performance.now() - startedAt.current;
    };
    const start = () => {
      if (timer.current !== undefined || hovered.current || document.visibilityState === 'hidden') return;
      startedAt.current = performance.now();
      timer.current = window.setTimeout(() => dismissToast(id), Math.max(0, remaining.current));
    };
    const onVisibility = () => (document.visibilityState === 'hidden' ? stop() : start());
    pauseRef.current = stop;
    resumeRef.current = start;
    start();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      if (timer.current !== undefined) window.clearTimeout(timer.current);
      timer.current = undefined;
    };
  }, [item.id]);

  const error = item.tone === 'error';
  return (
    <motion.div
      layout
      role={error ? 'alert' : 'status'}
      initial={{ opacity: 0, transform: 'translateY(8px)' }}
      animate={{ opacity: 1, transform: 'translateY(0px)', transition: { duration: 0.2, ease: EASE_OUT } }}
      exit={{ opacity: 0, transition: { duration: 0.15 } }}
      onPointerEnter={() => {
        hovered.current = true;
        pauseRef.current();
      }}
      onPointerLeave={() => {
        hovered.current = false;
        resumeRef.current();
      }}
      className="pointer-events-auto flex items-center gap-2 rounded-xl border border-line bg-surface p-3 text-[14px] leading-5 text-ink shadow-popover"
    >
      {error && <WarningCircle size={16} aria-hidden className="shrink-0 text-danger" />}
      <p className="min-w-0 flex-1">{item.text}</p>
      {item.action && (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            item.action?.onClick();
            dismissToast(item.id);
          }}
        >
          {item.action.label}
        </Button>
      )}
      <IconButton label="Dismiss" tooltip={false} onClick={() => dismissToast(item.id)} className="-my-1 -mr-1">
        <X size={14} />
      </IconButton>
    </motion.div>
  );
}
