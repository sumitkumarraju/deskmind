import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { prefersReducedMotion } from '../../lib/platform.ts';

type Props = {
  open: boolean;
  onClose: () => void;
  labelledBy: string;
  children: ReactNode;
};

const EASE_DRAWER = 'cubic-bezier(0.32, 0.72, 0, 1)';
/** Swipe-down dismiss thresholds for the mobile sheet. */
const DISMISS_DISTANCE_PX = 120;
const DISMISS_VELOCITY_PX_MS = 0.11;

function isDesktop(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(min-width: 768px)').matches;
}

/**
 * Right drawer (>= 768px) or bottom sheet (< 768px) on native <dialog>.showModal():
 * focus is trapped by the browser, Esc closes, focus returns to the trigger.
 * On the sheet, drag the handle (or any element with data-sheet-handle) down to dismiss.
 */
export function Drawer({ open, onClose, labelledBy, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  const exiting = useRef<Animation | null>(null);
  const drag = useRef<{ y0: number; t0: number; dy: number; id: number } | null>(null);
  const [closing, setClosing] = useState(false);
  const [prevOpen, setPrevOpen] = useState(open);
  if (prevOpen !== open) {
    // Keep children mounted through the exit animation (derived during render).
    setPrevOpen(open);
    setClosing(!open);
  }

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const motionOk = !prefersReducedMotion();
    const hidden = isDesktop() ? 'translateX(100%)' : 'translateY(100%)';
    if (open && exiting.current) {
      // Reopened mid-exit: cancel the exit and stay open.
      exiting.current.onfinish = null;
      exiting.current.cancel();
      exiting.current = null;
      return;
    }
    if (open && !el.open) {
      returnTo.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      el.style.transform = '';
      el.style.transition = '';
      el.showModal();
      if (motionOk) {
        el.animate([{ transform: hidden }, { transform: 'none' }], { duration: 250, easing: EASE_DRAWER });
      }
    } else if (!open && el.open) {
      const finish = () => {
        el.close();
        el.style.transform = '';
        el.style.transition = '';
        setClosing(false);
        const target = returnTo.current;
        returnTo.current = null;
        if (target && target.isConnected) target.focus();
      };
      const from = el.style.transform || 'none';
      el.style.transition = '';
      const a = el.animate([{ transform: from }, { transform: hidden }], { duration: motionOk ? 200 : 0, easing: EASE_DRAWER, fill: 'forwards' });
      exiting.current = a;
      a.onfinish = () => {
        exiting.current = null;
        finish();
        a.cancel();
      };
    }
  }, [open]);

  useEffect(() => {
    const el = ref.current;
    return () => {
      if (el?.open) el.close();
      const target = returnTo.current;
      if (target && target.isConnected) target.focus();
    };
  }, []);

  function onPointerDown(e: ReactPointerEvent<HTMLDialogElement>) {
    if (isDesktop() || e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (!target.closest('[data-sheet-handle]')) return;
    drag.current = { y0: e.clientY, t0: performance.now(), dy: 0, id: e.pointerId };
    e.currentTarget.setPointerCapture(e.pointerId);
    e.currentTarget.style.transition = 'none';
  }

  function onPointerMove(e: ReactPointerEvent<HTMLDialogElement>) {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    d.dy = Math.max(0, e.clientY - d.y0);
    e.currentTarget.style.transform = `translateY(${d.dy}px)`;
  }

  function onPointerEnd(e: ReactPointerEvent<HTMLDialogElement>) {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    const el = e.currentTarget;
    if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
    const velocity = d.dy / Math.max(1, performance.now() - d.t0);
    if (d.dy > DISMISS_DISTANCE_PX || (d.dy > 8 && velocity > DISMISS_VELOCITY_PX_MS)) {
      onClose();
      return;
    }
    el.style.transition = `transform 200ms ${EASE_DRAWER}`;
    el.style.transform = '';
  }

  return (
    <dialog
      ref={ref}
      aria-labelledby={labelledBy}
      aria-modal="true"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      className="m-0 mt-auto hidden open:flex max-h-[92dvh] w-full max-w-none flex-col overflow-hidden rounded-t-2xl border-0 bg-surface p-0 text-ink shadow-popover backdrop:bg-scrim md:ml-auto md:mr-0 md:mt-0 md:h-dvh md:max-h-none md:w-[440px] md:rounded-l-2xl md:rounded-r-none md:rounded-tr-none"
    >
      <div data-sheet-handle className="flex shrink-0 touch-none justify-center pb-2 pt-3 md:hidden">
        <span aria-hidden className="h-1 w-8 rounded-full bg-line-strong" />
      </div>
      <div className="min-h-0 flex-1 overflow-auto pb-[env(safe-area-inset-bottom)]">{(open || closing) && children}</div>
    </dialog>
  );
}
