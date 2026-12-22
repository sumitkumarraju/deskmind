// Adapted from https://ui.aceternity.com/components/animated-modal (re-authored, restyled to Deskmind tokens)
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { cn } from '../../lib/cn.ts';
import { prefersReducedMotion } from '../../lib/platform.ts';

type Props = {
  open: boolean;
  onClose: () => void;
  labelledBy: string;
  children: ReactNode;
  size?: 'sm' | 'md' | 'palette';
  initialFocusRef?: RefObject<HTMLElement | null>;
  animate?: boolean;
};

const EASE_OUT = 'cubic-bezier(0.23, 1, 0.32, 1)';

function fadeBackdrop(el: HTMLElement, from: number, to: number, duration: number): void {
  try {
    el.animate([{ opacity: from }, { opacity: to }], { duration, easing: EASE_OUT, pseudoElement: '::backdrop' });
  } catch {
    // ::backdrop animation unsupported; the scrim simply appears.
  }
}

/**
 * Modal built on native <dialog>.showModal(): the browser traps focus and puts it in the
 * top layer. Esc and scrim clicks call onClose; focus returns to the trigger on close.
 * Under 768px (non-palette) it renders as a bottom sheet.
 */
export function Dialog({ open, onClose, labelledBy, children, size = 'md', initialFocusRef, animate = true }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  const exiting = useRef<Animation | null>(null);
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
    const motionOk = animate && !prefersReducedMotion();
    if (open && exiting.current) {
      // Reopened mid-exit: cancel the exit and stay open.
      exiting.current.onfinish = null;
      exiting.current.cancel();
      exiting.current = null;
      return;
    }
    if (open && !el.open) {
      returnTo.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      el.showModal();
      initialFocusRef?.current?.focus();
      if (motionOk) {
        el.animate([{ opacity: 0, transform: 'scale(0.96)' }, { opacity: 1, transform: 'none' }], { duration: 220, easing: EASE_OUT });
        fadeBackdrop(el, 0, 1, 200);
      }
    } else if (!open && el.open) {
      const finish = () => {
        el.close();
        setClosing(false);
        const target = returnTo.current;
        returnTo.current = null;
        if (target && target.isConnected) target.focus();
      };
      // Always finish asynchronously (duration 0 under reduced motion) so state updates
      // happen in a callback, not synchronously inside the effect.
      const a = el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: motionOk ? 150 : 0, easing: 'ease', fill: 'forwards' });
      if (motionOk) fadeBackdrop(el, 1, 0, 150);
      exiting.current = a;
      a.onfinish = () => {
        exiting.current = null;
        finish();
        a.cancel();
      };
    }
  }, [open, animate, initialFocusRef]);

  // Unmount while open: close and restore focus.
  useEffect(() => {
    const el = ref.current;
    return () => {
      if (el?.open) el.close();
      const target = returnTo.current;
      if (target && target.isConnected) target.focus();
    };
  }, []);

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
      className={cn(
        'm-auto max-h-[calc(100dvh-32px)] max-w-[calc(100vw-32px)] overflow-auto rounded-2xl border-0 bg-surface text-ink shadow-popover backdrop:bg-scrim backdrop:backdrop-blur-[2px]',
        size === 'palette'
          ? 'mb-auto mt-[14vh] max-h-[520px] w-[min(820px,calc(100vw-32px))] p-0 max-md:m-0 max-md:h-[100dvh] max-md:max-h-none max-md:w-full max-md:max-w-none max-md:rounded-none'
          : cn(
              'p-6',
              size === 'sm' ? 'w-[min(400px,calc(100vw-32px))]' : 'w-[min(480px,calc(100vw-32px))]',
              'max-md:mb-0 max-md:mt-auto max-md:max-h-[92dvh] max-md:w-full max-md:max-w-none max-md:rounded-b-none max-md:pb-[calc(24px+env(safe-area-inset-bottom))]',
            ),
      )}
    >
      {(open || closing) && children}
    </dialog>
  );
}
