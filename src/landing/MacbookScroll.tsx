// "How it works": Aceternity UI's MacBook Scroll (src/components/ui/macbook-scroll.tsx) with our
// live three-step story on the lid screen. Step tabs sit outside the laptop in a sticky bar, so
// judges can drive the story by click or keyboard as well as by scrolling.
import { useRef, useState, type KeyboardEvent } from 'react';
import { useMotionValueEvent, useScroll } from 'motion/react';
import { MacbookScroll as Macbook } from '../components/ui/macbook-scroll.tsx';
import { StoryScreens, type StoryStep } from './StoryScreens.tsx';

const STEPS = [
  { label: 'Capture', caption: 'Record the meeting or paste the notes. Speech turns into text on your laptop.' },
  { label: 'Extract', caption: 'Tasks type in with owner, due date and confidence. Unsure ones are flagged.' },
  { label: 'Board', caption: 'Approved tasks land on the team board, ready to work.' },
] as const;

// Same offsets as the laptop's own useScroll (the lid is fully open at 0.3).
const BOUNDS = [0.25, 0.55];
const STEP_AT = [0.15, 0.4, 0.7];

function stepFor(p: number): StoryStep {
  return p < BOUNDS[0] ? 0 : p < BOUNDS[1] ? 1 : 2;
}

export function MacbookScroll() {
  const ref = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState<StoryStep>(0);
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start start', 'end start'] });

  useMotionValueEvent(scrollYProgress, 'change', (p) => {
    const next = stepFor(p);
    setStep((s) => (s === next ? s : next));
  });

  function go(i: number) {
    setStep(i as StoryStep);
    const el = ref.current;
    if (!el) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const top = el.getBoundingClientRect().top + window.scrollY;
    window.scrollTo({ top: top + el.offsetHeight * STEP_AT[i], behavior: reduce ? 'auto' : 'smooth' });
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
      <div className="sticky top-20 z-20 mx-auto mt-6 flex w-full max-w-xl flex-col-reverse items-center gap-2 px-4">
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
      </div>
      <div ref={ref} id="how-panel" role="tabpanel" aria-labelledby={`how-tab-${step}`}>
        <Macbook
          title={
            <span id="how-title" className="text-[28px] tracking-[-0.03em] text-ink md:text-5xl">
              Talk. Review. Ship.
            </span>
          }
        >
          <StoryScreens step={step} />
        </Macbook>
      </div>
      {/* Room for the lid, which keeps sliding down until the laptop's scroll progress reaches 1. */}
      <div aria-hidden className="hidden md:block md:h-[56rem]" />
    </section>
  );
}
