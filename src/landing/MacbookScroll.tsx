// "How it works" laptop. Pattern inspired by Aceternity UI's MacBook Scroll
// (https://ui.aceternity.com/components/macbook-scroll), re-implemented from scratch with
// motion/react, CSS 3D transforms and Deskmind tokens. The section is tall, its stage is
// `position: sticky`, and scroll progress drives the lid and the three story steps.
import { useRef, useState, type KeyboardEvent } from 'react';
import { motion, useMotionValueEvent, useReducedMotion, useScroll, useTransform } from 'motion/react';
import { Mark } from '../components/Logo.tsx';
import { StoryScreens, type StoryStep } from './StoryScreens.tsx';

const STEPS = [
  { label: 'Capture', caption: 'Record the meeting or paste the notes. Speech turns into text on your laptop.' },
  { label: 'Extract', caption: 'Tasks type in with owner, due date and confidence. Unsure ones are flagged.' },
  { label: 'Board', caption: 'Approved tasks land on the team board, ready to work.' },
] as const;

/** Scroll progress at which each step is shown when its tab is clicked. */
const STEP_AT = [0.36, 0.62, 0.88];

function stepFor(p: number): StoryStep {
  return p < 0.5 ? 0 : p < 0.75 ? 1 : 2;
}

const KEYS = Array.from({ length: 4 * 12 });

export function MacbookScroll() {
  const ref = useRef<HTMLElement>(null);
  const reduce = useReducedMotion() ?? false;
  const [step, setStep] = useState<StoryStep>(0);
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start start', 'end end'] });
  const rotateX = useTransform(scrollYProgress, [0, 0.25], [-90, 0]);
  const scale = useTransform(scrollYProgress, [0, 0.25], [0.8, 1]);
  const screenOff = useTransform(scrollYProgress, [0.12, 0.25], [1, 0]);

  useMotionValueEvent(scrollYProgress, 'change', (p) => {
    if (reduce) return;
    const next = stepFor(p);
    setStep((s) => (s === next ? s : next));
  });

  function go(i: number) {
    setStep(i as StoryStep);
    const el = ref.current;
    if (!el || reduce) return;
    const top = el.getBoundingClientRect().top + window.scrollY;
    const travel = el.offsetHeight - window.innerHeight;
    window.scrollTo({ top: top + travel * STEP_AT[i], behavior: 'smooth' });
  }

  function onKey(e: KeyboardEvent<HTMLButtonElement>, i: number) {
    const last = STEPS.length - 1;
    const next =
      e.key === 'ArrowRight' || e.key === 'ArrowDown' ? (i === last ? 0 : i + 1)
      : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? (i === 0 ? last : i - 1)
      : e.key === 'Home' ? 0
      : e.key === 'End' ? last
      : -1;
    if (next < 0) return;
    e.preventDefault();
    const list = e.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    list?.[next]?.focus();
    go(next);
  }

  return (
    <section ref={ref} id="how" aria-labelledby="how-title" className={reduce ? 'relative' : 'relative h-[300svh]'}>
      <div
        className={`${reduce ? 'py-24' : 'sticky top-0 h-svh'} mx-auto grid max-w-7xl content-center items-center gap-6 overflow-hidden px-4 pt-20 md:gap-10 md:px-8 lg:grid-cols-[minmax(0,340px)_1fr] lg:gap-16 lg:pt-16`}
      >
        <div className="flex flex-col gap-5 lg:gap-8">
          <div>
            <p className="font-mono text-[12px] uppercase tracking-[0.16em] text-muted">How it works</p>
            <h2 id="how-title" className="mt-3 text-[28px] font-semibold leading-[1.05] tracking-[-0.03em] md:text-5xl">
              Talk. Review. Ship.
            </h2>
          </div>
          <div role="tablist" aria-label="How it works steps" aria-orientation="vertical" className="order-last hidden flex-col gap-1 lg:flex">
            {STEPS.map((s, i) => (
              <StepTab key={s.label} i={i} active={step === i} onKey={onKey} go={go} />
            ))}
          </div>
        </div>

        <div className="flex flex-col items-center gap-5">
          <div
            className="relative w-full"
            style={{ width: 'min(100%, 760px, calc((100svh - 300px) * 1.45))', minWidth: 'min(100%, 300px)', perspective: '1200px', perspectiveOrigin: '50% -40%' }}
          >
            <motion.div
              id="how-panel"
              role="tabpanel"
              aria-labelledby={`how-tab-${step}`}
              style={reduce ? undefined : { rotateX, scale, transformOrigin: 'bottom center', transformStyle: 'preserve-3d' }}
              className="relative aspect-[4/3] w-full will-change-transform sm:aspect-[16/10]"
            >
              <div className="absolute inset-0 rounded-t-[14px] bg-[oklch(0.2_0.006_260)] p-[1.6%] pb-[3%] shadow-[0_0_0_1px_oklch(0.4_0.008_260),0_30px_80px_-30px_var(--accent-soft)] [backface-visibility:hidden]">
                <div className="relative h-full overflow-hidden rounded-[6px] bg-bg">
                  <StoryScreens step={step} />
                  {!reduce && (
                    <motion.div aria-hidden style={{ opacity: screenOff }} className="pointer-events-none absolute inset-0 bg-[oklch(0.12_0.005_260)]" />
                  )}
                </div>
              </div>
              <div
                aria-hidden
                className="absolute inset-0 grid place-items-center rounded-t-[14px] bg-[linear-gradient(160deg,oklch(0.82_0.008_260),oklch(0.66_0.01_260))] [backface-visibility:hidden] [transform:rotateX(180deg)]"
              >
                <Mark size={40} className="text-[oklch(0.95_0.003_260)]" />
              </div>
            </motion.div>
            <div aria-hidden className="relative -mx-[6%]">
              <div className="h-2.5 rounded-b-[10px] bg-[linear-gradient(to_bottom,oklch(0.8_0.008_260),oklch(0.6_0.01_260))] shadow-[0_18px_30px_-16px_rgb(0_0_0/0.5)] sm:h-3.5">
                <div className="mx-auto h-1 w-[16%] rounded-b-md bg-[oklch(0.55_0.01_260)]" />
              </div>
              <div className="mx-auto mt-2 hidden w-[78%] grid-cols-12 gap-[3px] opacity-60 sm:grid">
                {KEYS.map((_, i) => (
                  <span key={i} className="h-1.5 rounded-[2px] bg-line-strong/40" />
                ))}
              </div>
              <div className="mx-auto mt-2 hidden h-6 w-[24%] rounded-md border border-line-strong/30 sm:block" />
            </div>
          </div>

          <div className="w-full lg:hidden">
            <div role="tablist" aria-label="How it works steps" className="grid grid-cols-3 gap-2">
              {STEPS.map((s, i) => (
                <StepTab key={s.label} i={i} active={step === i} onKey={onKey} go={go} compact />
              ))}
            </div>
            <p className="mt-3 min-h-[3lh] text-[14px] leading-snug text-muted">{STEPS[step].caption}</p>
          </div>
        </div>
      </div>
    </section>
  );
}

type TabProps = {
  i: number;
  active: boolean;
  compact?: boolean;
  go(i: number): void;
  onKey(e: KeyboardEvent<HTMLButtonElement>, i: number): void;
};

function StepTab({ i, active, compact, go, onKey }: TabProps) {
  const s = STEPS[i];
  return (
    <button
      type="button"
      role="tab"
      id={compact ? undefined : `how-tab-${i}`}
      aria-selected={active}
      aria-controls="how-panel"
      tabIndex={active ? 0 : -1}
      onClick={() => go(i)}
      onKeyDown={(e) => onKey(e, i)}
      className={
        compact
          ? `press min-h-11 rounded-full px-3 text-[14px] font-medium transition-colors ${active ? 'bg-ink text-bg' : 'glass relative text-ink'}`
          : `press flex min-h-11 flex-col items-start gap-1 rounded-xl border-l-2 py-3 pl-4 pr-3 text-left transition-colors ${active ? 'border-accent bg-surface/60' : 'border-line hover:bg-surface/40'}`
      }
    >
      <span className={`font-medium ${compact ? '' : 'text-[20px] tracking-tight'} ${active || compact ? '' : 'text-muted'}`}>
        <span className={`font-mono ${compact ? 'text-[12px]' : 'text-[14px]'} ${active && !compact ? 'text-accent-text' : ''}`}>{i + 1}</span> {s.label}
      </span>
      {!compact && <span className={`text-[14px] leading-snug ${active ? 'text-ink' : 'text-muted'}`}>{s.caption}</span>}
    </button>
  );
}
