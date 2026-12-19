import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { motion } from 'motion/react';
import { ArrowRight, Play } from '@phosphor-icons/react';
import { Logo } from '../components/Logo.tsx';
import { Glass } from './Glass.tsx';
import { WorkspaceLink } from './WorkspaceLink.tsx';
import { DemoLink } from './DemoLink.tsx';
import { Intro } from './Intro.tsx';
import { ScrollWords } from './ScrollWords.tsx';

// Heavy sections (engine demos, commitments fixture) load as their own chunks when they near the viewport.
// oxlint-disable-next-line react/only-export-components
const MacbookScroll = lazy(() => import('./MacbookScroll.tsx').then((m) => ({ default: m.MacbookScroll })));
// oxlint-disable-next-line react/only-export-components
const LaunchFilm = lazy(() => import('./LaunchFilm.tsx').then((m) => ({ default: m.LaunchFilm })));
// oxlint-disable-next-line react/only-export-components
const Signature = lazy(() => import('./Signature.tsx').then((m) => ({ default: m.Signature })));
// oxlint-disable-next-line react/only-export-components
const HeroDemo = lazy(() => import('./HeroDemo.tsx').then((m) => ({ default: m.HeroDemo })));

/**
 * Mounts children once the placeholder is within about one viewport. The placeholder carries the
 * section id, so nav anchors (#features, #try) work before the chunk has loaded. The first Tab
 * press anywhere also mounts it: the empty placeholder has nothing focusable, so keyboard users
 * would otherwise jump from the hero straight to the footer.
 */
function Deferred({ id, minHeight, className, children }: { id?: string; minHeight?: string; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [show, setShow] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || show) return;
    if (typeof IntersectionObserver === 'undefined') {
      const t = setTimeout(() => setShow(true), 0);
      return () => clearTimeout(t);
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Tab' && setShow(true);
    window.addEventListener('keydown', onKey);
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setShow(true), { rootMargin: '100% 0px' });
    io.observe(el);
    return () => {
      io.disconnect();
      window.removeEventListener('keydown', onKey);
    };
  }, [show]);
  const style = minHeight ? { minHeight } : undefined;
  const placeholder = <div ref={ref} id={id} className={className} style={style} />;
  if (!show) return placeholder;
  return <Suspense fallback={<div id={id} className={className} style={style} />}>{children}</Suspense>;
}

const EASE = [0.23, 1, 0.32, 1] as const;

const reveal = {
  initial: { opacity: 0, transform: 'translateY(16px)' },
  whileInView: { opacity: 1, transform: 'translateY(0px)' },
  viewport: { once: true, amount: 0.3 },
  transition: { duration: 0.6, ease: EASE },
};

function PrimaryCta({ className = '' }: { className?: string }) {
  return (
    <WorkspaceLink
      className={`press group inline-flex items-center gap-2 rounded-full bg-ink px-5 py-3 text-[15px] font-medium text-bg hover:opacity-90 ${className}`}
    >
      Open the workspace
      <ArrowRight size={16} weight="bold" aria-hidden className="transition-transform duration-200 ease-out group-hover:translate-x-0.5" />
    </WorkspaceLink>
  );
}

function Nav() {
  return (
    <Glass
      as="header"
      className="fixed inset-x-3 top-3 z-50 rounded-full md:inset-x-auto md:left-1/2 md:w-max md:-translate-x-1/2"
    >
      <div className="flex h-14 items-center justify-between gap-4 pl-5 pr-2 lg:gap-8">
        <Logo className="min-h-11" />
        <nav aria-label="Main" className="hidden items-center gap-5 whitespace-nowrap text-[14px] text-muted md:flex lg:gap-6">
          <a href="#how" className="transition-colors duration-150 hover:text-ink">How it works</a>
          <a href="#features" className="transition-colors duration-150 hover:text-ink">Features</a>
          <a href="#try" className="transition-colors duration-150 hover:text-ink">Try it</a>
        </nav>
        <WorkspaceLink
          className="press inline-flex h-11 items-center whitespace-nowrap rounded-full bg-ink px-4 text-[14px] font-medium text-bg hover:opacity-90"
        >
          Open workspace
        </WorkspaceLink>
      </div>
    </Glass>
  );
}

function Statement() {
  return (
    <section className="mx-auto max-w-5xl px-4 py-28 md:px-8 md:py-40">
      <ScrollWords
        className="text-[28px] font-medium leading-[1.25] tracking-[-0.02em] md:text-[44px]"
        text="Every meeting ends with promises. Most of them are forgotten by Friday."
      />
    </section>
  );
}

// The film section and its Deferred placeholder share this height (text block + 16:9 player at the
// section's width, rounded up; phones add the control bar), so mounting the chunk shifts nothing.
const FILM_HEIGHT = 'min-h-[calc(450px_+_(100vw_-_32px)_*_0.5625)] md:min-h-[calc(430px_+_min(100vw_-_64px,1216px)_*_0.5625)]';

// The live demo section and its Deferred placeholder share this height: the section's measured
// height (with the autoplayed result list) at each width where its text wraps differently.
const TRY_HEIGHT =
  'min-h-[1368px] min-[355px]:min-h-[1341px] min-[365px]:min-h-[1321px] min-[385px]:min-h-[1269px] min-[405px]:min-h-[1249px] min-[465px]:min-h-[1211px] md:min-h-[1288px] lg:min-h-[872px]';

function Film() {
  return (
    <section id="film" aria-labelledby="film-title" className={`mx-auto max-w-7xl px-4 py-24 md:px-8 md:py-32 ${FILM_HEIGHT}`}>
      <motion.p {...reveal} className="font-mono text-[12px] uppercase tracking-[0.16em] text-muted">
        Launch film
      </motion.p>
      <motion.h2 {...reveal} id="film-title" className="mt-3 max-w-[18ch] text-4xl font-semibold leading-[1.05] tracking-[-0.03em] md:text-5xl">
        Meetings become tasks while you talk.
      </motion.h2>
      <motion.div {...reveal} className="mt-10">
        <LaunchFilm />
      </motion.div>
    </section>
  );
}

function Closing() {
  return (
    <footer className="mx-auto max-w-7xl px-4 pb-10 pt-24 md:px-8">
      <motion.div {...reveal} className="flex flex-col items-start gap-8 rounded-3xl bg-surface p-8 shadow-card md:flex-row md:items-end md:justify-between md:p-12">
        <div>
          <h2 className="max-w-[16ch] text-4xl font-semibold leading-[1.05] tracking-[-0.03em] md:text-5xl">Run your next meeting through it.</h2>
          <p className="mt-4 text-[17px] text-muted">No sign up. Your notes stay in this browser.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <DemoLink className="press inline-flex items-center gap-2 rounded-full border border-line-strong bg-surface px-5 py-3 text-[15px] font-medium text-ink hover:bg-sunken">
            <Play size={14} weight="fill" aria-hidden className="text-accent-text" />
            Try the demo
          </DemoLink>
          <PrimaryCta />
        </div>
      </motion.div>
      <div className="mt-10 flex flex-col gap-3 text-[13px] text-muted sm:flex-row sm:items-center sm:justify-between">
        <Logo className="min-h-11" />
        <p>Open source under MIT. Extraction and speech run on your device.</p>
      </div>
    </footer>
  );
}

export function Landing() {
  return (
    <div className="overflow-x-clip">
      <Nav />
      <main>
        <Intro />
        <Statement />
        {/* Matches the MacBook Scroll sticky track (h-[320vh] md:h-[300vh]) so nothing shifts on mount. */}
        <Deferred id="how" className="min-h-[320vh] md:min-h-[300vh]">
          <MacbookScroll />
        </Deferred>
        <Deferred id="features" minHeight="1200px">
          <Signature />
        </Deferred>
        <Deferred id="try" className={TRY_HEIGHT}>
          <HeroDemo className={TRY_HEIGHT} />
        </Deferred>
        <Deferred id="film" className={FILM_HEIGHT}>
          <Film />
        </Deferred>
      </main>
      <Closing />
    </div>
  );
}
