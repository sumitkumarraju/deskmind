import { lazy, startTransition, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { motion } from 'motion/react';
import { Logo } from '../components/Logo.tsx';
import { ThemeToggle } from '../components/ThemeToggle.tsx';
import { Glass } from './Glass.tsx';
import { ExtensionLabel, ExtensionLink } from './ExtensionLink.tsx';
import { WorkspaceLink } from './WorkspaceLink.tsx';
import { Intro } from './Intro.tsx';
import { ScrollWords } from './ScrollWords.tsx';
import { LanguagesSection } from './LanguagesSection.tsx';

const sections = {
  MacbookScroll: () => import('./MacbookScroll.tsx'),
  Signature: () => import('./Signature.tsx'),
  ExtensionSection: () => import('./ExtensionSection.tsx'),
  HeroDemo: () => import('./HeroDemo.tsx'),
  LaunchFilm: () => import('./LaunchFilm.tsx'),
  SiteFooter: () => import('./SiteFooter.tsx'),
};

/** Fetches the section chunks one by one in idle time after load, so none is parsed mid-scroll. */
function usePreloadSections() {
  useEffect(() => {
    if (!('requestIdleCallback' in window)) return;
    const queue = Object.values(sections);
    let id = 0;
    const next = () => {
      const load = queue.shift();
      if (load) id = window.requestIdleCallback(() => void load().then(next, next));
    };
    const timer = window.setTimeout(next, 2500);
    return () => {
      queue.length = 0;
      window.clearTimeout(timer);
      window.cancelIdleCallback(id);
    };
  }, []);
}

// Heavy sections (engine demos, commitments fixture) load as their own chunks when they near the viewport.
// oxlint-disable-next-line react/only-export-components
const MacbookScroll = lazy(() => sections.MacbookScroll().then((m) => ({ default: m.MacbookScroll })));
// oxlint-disable-next-line react/only-export-components
const LaunchFilm = lazy(() => sections.LaunchFilm().then((m) => ({ default: m.LaunchFilm })));
// oxlint-disable-next-line react/only-export-components
const Signature = lazy(() => sections.Signature().then((m) => ({ default: m.Signature })));
// oxlint-disable-next-line react/only-export-components
const ExtensionSection = lazy(() => sections.ExtensionSection().then((m) => ({ default: m.ExtensionSection })));
// oxlint-disable-next-line react/only-export-components
const HeroDemo = lazy(() => sections.HeroDemo().then((m) => ({ default: m.HeroDemo })));
// oxlint-disable-next-line react/only-export-components
const SiteFooter = lazy(() => sections.SiteFooter().then((m) => ({ default: m.SiteFooter })));

/**
 * Mounts children once the placeholder is within about one and a half viewports, as a transition so
 * React builds the section in small slices between scroll frames. The placeholder carries the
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
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && startTransition(() => setShow(true)), { rootMargin: '150% 0px' });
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

const NAV_LINKS = [
  { href: '#how', label: 'How it works' },
  { href: '#features', label: 'Features' },
  { href: '#try', label: 'Try it' },
  { href: '/extension', label: 'Add extension' },
];

function Nav() {
  const [lit, setLit] = useState<string | null>(null);
  return (
    <Glass
      as="header"
      className="glass-bar fixed inset-x-3 top-3 z-50 rounded-full md:inset-x-auto md:left-1/2 md:w-max md:-translate-x-1/2"
    >
      <div className="flex h-14 items-center justify-between gap-2 pl-5 pr-1.5 lg:gap-4">
        <Logo className="min-h-11 max-[359px]:gap-0 max-[359px]:text-[0px]" />
        <nav
          aria-label="Main"
          onPointerLeave={() => setLit(null)}
          onBlur={() => setLit(null)}
          className="hidden items-center whitespace-nowrap text-[14px] text-ink md:flex"
        >
          {NAV_LINKS.map(({ href, label }) => {
            const props = {
              onPointerEnter: () => setLit(href),
              onFocus: () => setLit(href),
              className: 'relative inline-flex h-10 items-center rounded-full px-3 lg:px-3.5',
            };
            const content = (
              <>
                {lit === href && (
                  <motion.span
                    layoutId="landing-nav-pill"
                    aria-hidden
                    className="liquid absolute inset-0 rounded-full"
                    transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                  />
                )}
                <span className="relative">{href === '/extension' ? <ExtensionLabel /> : label}</span>
              </>
            );
            if (href === '/extension') {
              return (
                <ExtensionLink key={href} {...props}>
                  {content}
                </ExtensionLink>
              );
            }
            return (
              <a key={href} href={href} {...props}>
                {content}
              </a>
            );
          })}
        </nav>
        <ThemeToggle tooltip={false} className="ml-auto size-11 rounded-full text-ink hover:bg-ink/5" />
        <WorkspaceLink className="press accent-glass inline-flex h-11 items-center whitespace-nowrap px-5 text-[14px] font-medium">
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

// The extension section, measured the same way (its screenshot scales with the width below lg).
const EXTENSION_HEIGHT =
  'min-h-[calc(898px_+_(100vw_-_32px)_*_0.875)] min-[344px]:min-h-[calc(822px_+_(100vw_-_32px)_*_0.875)] min-[360px]:min-h-[calc(798px_+_(100vw_-_32px)_*_0.875)] min-[412px]:min-h-[calc(778px_+_(100vw_-_32px)_*_0.875)] min-[480px]:min-h-[calc(750px_+_(100vw_-_32px)_*_0.875)] md:min-h-[calc(826px_+_(100vw_-_64px)_*_0.875)] lg:min-h-[846px]';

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

export function Landing() {
  usePreloadSections();
  // A section link from another page (/#how): the section exists only once this page has rendered.
  useEffect(() => {
    if (location.hash.length > 1) document.getElementById(location.hash.slice(1))?.scrollIntoView();
  }, []);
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
        <LanguagesSection />
        <Deferred id="extension" className={EXTENSION_HEIGHT}>
          <ExtensionSection className={EXTENSION_HEIGHT} />
        </Deferred>
        <Deferred id="try" className={TRY_HEIGHT}>
          <HeroDemo className={TRY_HEIGHT} />
        </Deferred>
        <Deferred id="film" className={FILM_HEIGHT}>
          <Film />
        </Deferred>
      </main>
      <Deferred minHeight="760px">
        <SiteFooter />
      </Deferred>
    </div>
  );
}
