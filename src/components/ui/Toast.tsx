import { WarningCircle, X } from '@phosphor-icons/react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useLayoutEffect, useRef, useSyncExternalStore, type RefObject } from 'react';
import { dismissToast, getToasts, subscribeToasts, TOAST_AVOID_ATTR, toastLift, type ToastItem } from '../../lib/toast.ts';
import { Button } from './Button.tsx';
import { IconButton } from './IconButton.tsx';

const EASE_OUT = [0.23, 1, 0.32, 1] as const;

/** Mount once in the workspace shell. Renders the toast stack, newest on top. */
export function Toaster() {
  const toasts = useSyncExternalStore(subscribeToasts, getToasts, getToasts);
  const ref = useRef<HTMLDivElement>(null);
  useAvoidObstacles(ref, toasts.length > 0);
  // --toast-lift is set by useAvoidObstacles so the stack sits above any sticky
  // action bar or the mobile tab bar sharing its column, never on top of them.
  return (
    <div
      ref={ref}
      className="pointer-events-none fixed inset-x-4 bottom-[max(calc(16px+env(safe-area-inset-bottom)),var(--toast-lift,0px))] z-[60] flex flex-col gap-2 md:inset-x-auto md:bottom-[max(24px,var(--toast-lift,0px))] md:right-6 md:w-[360px]"
    >
      <AnimatePresence initial={false}>
        {toasts.map((t) => (
          <ToastRow key={t.id} item={t} />
        ))}
      </AnimatePresence>
    </div>
  );
}

/** Keeps --toast-lift on the stack in sync with [data-toast-avoid] elements while toasts are shown. */
function useAvoidObstacles(ref: RefObject<HTMLDivElement | null>, active: boolean) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !active) return;
    const measure = () => {
      const lane = el.getBoundingClientRect();
      const obstacles = Array.from(document.querySelectorAll(`[${TOAST_AVOID_ATTR}]`), (o) => o.getBoundingClientRect());
      const lift = toastLift(obstacles, lane, window.innerHeight);
      el.style.setProperty('--toast-lift', `${lift}px`);
    };
    let frame = 0;
    const schedule = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        measure();
      });
    };
    measure();
    const mo = new MutationObserver(schedule);
    mo.observe(document.body, { childList: true, subtree: true });
    window.addEventListener('resize', schedule);
    window.addEventListener('scroll', schedule, true);
    return () => {
      mo.disconnect();
      window.removeEventListener('resize', schedule);
      window.removeEventListener('scroll', schedule, true);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [ref, active]);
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
