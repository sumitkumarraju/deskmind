// Intro backdrop: Aceternity UI's Background Cubes Grid (three.js), loaded lazily after the first
// interaction so three.js never lands in the initial landing chunk or in /app. The canvas gradient is the
// Suspense fallback, the reduced-motion version and the no-WebGL version.
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useInView, useReducedMotion } from 'motion/react';
import { HeroGradient } from './HeroGradient.tsx';

// oxlint-disable-next-line react/only-export-components
const BackgroundCubesGrid = lazy(() => import('../components/ui/background-cubes-grid.tsx').then((m) => ({ default: m.BackgroundCubesGrid })));

// Theme colors matched to the tokens in index.css (oklch converted to hex for three.js).
const DARK = { waveColor: '#e8763a', backgroundColor: '#0d0e11' }; // --accent family, --bg dark
const LIGHT = { topColor: '#f9fafb', leftColor: '#eef0f3', rightColor: '#e2e5e8' }; // --bg, --sunken, one step darker

function hasWebGL(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

function useDark(): boolean {
  const [dark, setDark] = useState(() => window.matchMedia('(prefers-color-scheme: dark)').matches);
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const on = () => setDark(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return dark;
}

/**
 * Waits for the first sign of a person (pointer, touch, key, wheel or scroll) and then an idle slot,
 * so the 140 KB gzip WebGL chunk never competes with first paint or the main-thread budget on load.
 */
function useIdleReady(): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const events = ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll'] as const;
    let idle = 0;
    const go = () => {
      for (const e of events) window.removeEventListener(e, go);
      if ('requestIdleCallback' in window) idle = window.requestIdleCallback(() => setReady(true), { timeout: 1000 });
      else setReady(true);
    };
    for (const e of events) window.addEventListener(e, go, { passive: true });
    return () => {
      for (const e of events) window.removeEventListener(e, go);
      if (idle) window.cancelIdleCallback(idle);
    };
  }, []);
  return ready;
}

export function HeroBackdrop() {
  const ref = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion() ?? false;
  const dark = useDark();
  const ready = useIdleReady();
  const inView = useInView(ref);
  const [webgl] = useState(hasWebGL);
  const cubes = ready && webgl && !reduce && inView;

  return (
    <div ref={ref} className="absolute inset-0">
      {cubes ? (
        <>
          <Suspense fallback={<HeroGradient />}>
            {dark ? <BackgroundCubesGrid variant="perspective" {...DARK} /> : <BackgroundCubesGrid {...LIGHT} />}
          </Suspense>
          {/* Scrim behind the wordmark and claim so text keeps AA contrast over bright crests. */}
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_55%_45%_at_50%_52%,var(--bg)_0%,transparent_100%)] opacity-80" />
        </>
      ) : (
        <HeroGradient />
      )}
    </div>
  );
}
