// "How it works": Aceternity UI's MacBook Scroll (src/components/ui/macbook-scroll.tsx) with our
// live three-step story on the lid screen. Step tabs sit outside the laptop in a sticky bar, so
// judges can drive the story by click or keyboard as well as by scrolling.
import { useRef, useState, type KeyboardEvent } from 'react';
import { motion, useMotionValue } from 'motion/react';
import { MacbookScroll as Macbook } from '../components/ui/macbook-scroll.tsx';
import { StoryScreens, type StoryStep } from './StoryScreens.tsx';

const STEPS = [
  { label: 'Capture', caption: 'Record the meeting or paste the notes. Speech turns into text on your laptop.' },
  { label: 'Extract', caption: 'Tasks type in with owner, due date and confidence. Unsure ones are flagged.' },
  { label: 'Board', caption: 'Approved tasks land on the team board, ready to work.' },
] as const;

// Progress through the laptop's pinned track (the lid is fully open at 0.3). Step 2 gets the
// widest band, and more of it on phones, so one flick (about half a viewport) cannot skip it:
// at 375x812 that band is about 680px of scroll.
type Bounds = readonly [number, number];
const BOUNDS_DESKTOP: Bounds = [0.25, 0.6];
const BOUNDS_MOBILE: Bounds = [0.22, 0.6];

function stepFor(p: number, b: Bounds): StoryStep {
  return p < b[0] ? 0 : p < b[1] ? 1 : 2;
}

const FADE_START = 0.88;
const FADE_END = 0.98;

/** Where a tab click scrolls to: the middle of each step's band. */
function stepAt(i: number, b: Bounds): number {
  return i === 0 ? b[0] / 2 : i === 1 ? (b[0] + b[1]) / 2 : (b[1] + 1) / 2;
}

export function MacbookScroll() {
  const ref = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState<StoryStep>(0);
  const [bounds] = useState<Bounds>(() => (typeof window !== 'undefined' && window.innerWidth < 768 ? BOUNDS_MOBILE : BOUNDS_DESKTOP));

  // The sticky bar fades out over the end of the track, where the scaled screen rises into its
  // band, so it never sits over the board or lingers under the nav into the next section.
  const barOpacity = useMotionValue(1);

  // Called per scroll frame; React only re-renders when the step actually changes.
  function onProgress(p: number) {
    barOpacity.set(Math.min(1, Math.max(0, (FADE_END - p) / (FADE_END - FADE_START))));
    const next = stepFor(p, bounds);
    setStep((s) => (s === next ? s : next));
  }

  function go(i: number) {
    setStep(i as StoryStep);
    const el = ref.current?.querySelector<HTMLElement>('[data-macbook-track]');
    if (!el) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const top = el.getBoundingClientRect().top + window.scrollY;
    const range = el.offsetHeight - window.innerHeight;
    window.scrollTo({ top: top + range * stepAt(i, bounds), behavior: reduce ? 'auto' : 'smooth' });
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
    e.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
    go(next);
  }

  return (
    <section id="how" aria-labelledby="how-title" className="relative overflow-x-clip">
      <p className="pt-24 text-center font-mono text-[12px] uppercase tracking-[0.16em] text-muted md:pt-32">How it works</p>
      {/* Normal-flow title above the sticky bar, so the bar never scrolls over it. */}
      <h2 id="how-title" className="mt-4 mb-6 px-4 text-center text-[28px] font-bold tracking-[-0.03em] text-ink md:text-5xl">
        Talk. Review. Ship.
      </h2>
      <motion.div
        style={{ opacity: barOpacity }}
        className="sticky top-20 z-20 mx-auto flex w-full max-w-xl flex-col-reverse items-center gap-2 px-4 focus-within:!opacity-100"
      >
        <p className="glass relative rounded-2xl px-4 py-2 text-center text-[14px] leading-snug text-ink">{STEPS[step].caption}</p>
        <div role="tablist" aria-label="How it works steps" className="glass relative grid w-full grid-cols-3 gap-1 rounded-full p-1">
          {STEPS.map((s, i) => (
            <button
              key={s.label}
              type="button"
              role="tab"
              id={`how-tab-${i}`}
              aria-selected={step === i}
              aria-controls="how-panel"
              tabIndex={step === i ? 0 : -1}
              onClick={() => go(i)}
              onKeyDown={(e) => onKey(e, i)}
              className={`press min-h-11 rounded-full px-3 text-[14px] font-medium transition-colors ${step === i ? 'bg-ink text-bg' : 'text-ink hover:bg-surface/60'}`}
            >
              <span className="font-mono text-[12px]">{i + 1}</span> {s.label}
            </button>
          ))}
        </div>
      </motion.div>
      <div ref={ref} id="how-panel" role="tabpanel" aria-labelledby={`how-tab-${step}`}>
        <Macbook onProgress={onProgress} title={null}>
          <StoryScreens step={step} />
        </Macbook>
      </div>
    </section>
  );
}
