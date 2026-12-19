import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { X } from '@phosphor-icons/react';
import { Button } from '../components/ui/Button.tsx';
import { prefersReducedMotion } from '../lib/platform.ts';
import { markTourSeen, placePopover, TOUR_STEPS, tourSeen, type Placement, type Rect } from '../lib/tour.ts';

const TITLE_ID = 'tour-title';
const BODY_ID = 'tour-body';
const START_DELAY_MS = 700;
const POP_WIDTH = 320;

function store(): Storage | null {
  try {
    return localStorage;
  } catch {
    return null;
  }
}

/** First visible element tagged data-tour="name" (sidebar, rail and tab bar each carry one). */
function findAnchor(name: string): HTMLElement | null {
  for (const el of Array.from(document.querySelectorAll<HTMLElement>(`[data-tour="${name}"]`))) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < window.innerHeight) return el;
  }
  return null;
}

function rectOf(el: HTMLElement | null): Rect | null {
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { top: r.top, left: r.left, width: r.width, height: r.height };
}

/**
 * Three-step first-run coach (Record or import, Review, Board), shown once per device. A
 * non-modal popover anchored to the real control with a ring around it; when the control is not
 * on screen (mobile detail views) the card centers. Esc skips, focus moves into the card and
 * returns to where it was.
 */
export function Walkthrough() {
  const [step, setStep] = useState<number | null>(null);
  const [anchor, setAnchor] = useState<Rect | null>(null);
  const [place, setPlace] = useState<Placement | null>(null);
  const card = useRef<HTMLDivElement>(null);
  const primary = useRef<HTMLButtonElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (tourSeen(store())) return undefined;
    const t = setTimeout(() => {
      // Wait out an open dialog (demo confirm, record): the coach must not sit on top of it.
      if (document.querySelector('dialog[open]')) return;
      returnTo.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setStep(0);
    }, START_DELAY_MS);
    return () => clearTimeout(t);
  }, []);

  const finish = useCallback(() => {
    markTourSeen(store());
    setStep(null);
    const target = returnTo.current;
    returnTo.current = null;
    if (target && target.isConnected) target.focus();
  }, []);

  // Measure the anchor and the card; follow layout changes, resizes and scrolling.
  const measure = useCallback(() => {
    if (step === null) return;
    const a = rectOf(findAnchor(TOUR_STEPS[step].anchor));
    setAnchor(a);
    const h = card.current?.offsetHeight ?? 180;
    setPlace(placePopover(a, { width: POP_WIDTH, height: h }, window.innerWidth, window.innerHeight));
  }, [step]);

  useLayoutEffect(() => {
    // DOM measurement after layout: the one place a layout effect must set state.
    // eslint-disable-next-line react/set-state-in-effect
    measure();
  }, [measure]);

  useEffect(() => {
    if (step === null) return undefined;
    let raf = 0;
    const onChange = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(measure);
    };
    window.addEventListener('resize', onChange);
    window.addEventListener('scroll', onChange, true);
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(onChange) : null;
    ro?.observe(document.body);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('dialog[open]')) {
        e.preventDefault();
        e.stopPropagation();
        finish();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', onChange);
      window.removeEventListener('scroll', onChange, true);
      window.removeEventListener('keydown', onKey, true);
      ro?.disconnect();
    };
  }, [step, measure, finish]);

  // Focus the primary action on each step.
  useEffect(() => {
    if (step !== null) primary.current?.focus({ preventScroll: true });
  }, [step]);

  const reduce = prefersReducedMotion();
  const s = step !== null ? TOUR_STEPS[step] : null;
  const last = step === TOUR_STEPS.length - 1;

  return (
    <AnimatePresence>
      {s && step !== null && (
        <motion.div key="tour" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: reduce ? 0 : 0.18 }}>
          {anchor && (
            <motion.div
              aria-hidden
              className="pointer-events-none fixed z-[70] rounded-xl ring-2 ring-accent ring-offset-2 ring-offset-bg"
              initial={false}
              animate={{ top: anchor.top - 4, left: anchor.left - 4, width: anchor.width + 8, height: anchor.height + 8 }}
              transition={reduce ? { duration: 0 } : { duration: 0.28, ease: [0.23, 1, 0.32, 1] }}
            />
          )}
          <motion.div
            ref={card}
            role="dialog"
            aria-modal="false"
            aria-labelledby={TITLE_ID}
            aria-describedby={BODY_ID}
            className="fixed z-[71] rounded-2xl border border-line bg-surface p-4 text-ink shadow-popover"
            style={{ width: `min(${POP_WIDTH}px, calc(100vw - 32px))`, top: place?.top ?? -9999, left: place?.left ?? 0 }}
            initial={reduce ? false : { opacity: 0, transform: 'translateY(4px) scale(0.98)' }}
            animate={{ opacity: 1, transform: 'translateY(0px) scale(1)' }}
            key={step}
            transition={{ duration: reduce ? 0 : 0.2, ease: [0.23, 1, 0.32, 1] }}
          >
            <div className="flex items-start gap-2">
              <p className="flex-1 font-mono text-[12px] leading-4 tabular-nums text-muted">
                Step {step + 1} of {TOUR_STEPS.length}
              </p>
              <button
                type="button"
                aria-label="Skip the walkthrough"
                onClick={finish}
                className="press -mr-1 -mt-1 grid size-7 place-items-center rounded-lg text-muted hover:bg-sunken hover:text-ink [@media(pointer:coarse)]:size-11"
              >
                <X size={14} aria-hidden />
              </button>
            </div>
            <h2 id={TITLE_ID} className="mt-1 text-[16px] font-medium leading-6 tracking-[-0.01em]">
              {s.title}
            </h2>
            <p id={BODY_ID} className="mt-1 text-[14px] leading-5 text-muted">
              {s.body}
            </p>
            <div className="mt-4 flex items-center gap-2">
              <div aria-hidden className="flex flex-1 gap-1">
                {TOUR_STEPS.map((x, i) => (
                  <span key={x.anchor} className={i === step ? 'h-1.5 w-4 rounded-full bg-accent' : 'size-1.5 rounded-full bg-line-strong'} />
                ))}
              </div>
              {step === 0 ? (
                <Button size="sm" variant="ghost" onClick={finish}>
                  Skip
                </Button>
              ) : (
                <Button size="sm" variant="ghost" onClick={() => setStep(step - 1)}>
                  Back
                </Button>
              )}
              <Button ref={primary} size="sm" variant="ink" onClick={() => (last ? finish() : setStep(step + 1))}>
                {last ? 'Done' : 'Next'}
              </Button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
