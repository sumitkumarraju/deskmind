// Intro backdrop: Aceternity UI's Background Cubes Grid (three.js), loaded lazily after the first
// interaction so three.js never lands in the initial landing chunk or in /app. The canvas gradient is the
// Suspense fallback, the reduced-motion version and the no-WebGL version.
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useInView, useReducedMotion } from 'motion/react';
import { useDark } from '../lib/theme.ts';
import { HeroGradient } from './HeroGradient.tsx';

// oxlint-disable-next-line react/only-export-components
const BackgroundCubesGrid = lazy(() => import('../components/ui/background-cubes-grid.tsx').then((m) => ({ default: m.BackgroundCubesGrid })));

// Theme colors matched to the tokens in index.css (oklch converted to hex for three.js).
const DARK = { waveColor: '#e8763a', backgroundColor: '#0d0e11' }; // --accent family, --bg dark
const LIGHT = { topColor: '#f9fafb', leftColor: '#eef0f3', rightColor: '#e2e5e8' }; // --bg, --sunken, one step darker

function hasWebGL(): boolean {
  try {
    const c = document.createElement('canvas');
    // A browser drawing WebGL on the processor (no usable graphics chip) would stutter: refuse it.
    return !!c.getContext('webgl2', { failIfMajorPerformanceCaveat: true });
  } catch {
    return false;
  }
}

/** Small devices and data savers keep the light gradient instead of a 3D scene. */
function isLowPower(): boolean {
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  return (nav.deviceMemory ?? 8) <= 2 || (nav.hardwareConcurrency || 8) <= 2 || !!nav.connection?.saveData;
}

const SCROLL_REST_MS = 400;

/**
 * Waits for the first sign of a person (pointer, touch, key, wheel or scroll), then for scrolling to
 * rest, then an idle slot. The 140 KB gzip WebGL chunk never competes with first paint, and on a phone
 * it never lands in the middle of the first swipe.
 */
function useIdleReady(): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const events = ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll'] as const;
    let idle = 0;
    let rest = 0;
    const load = () => {
      for (const e of events) window.removeEventListener(e, go);
      if ('requestIdleCallback' in window) idle = window.requestIdleCallback(() => setReady(true), { timeout: 1000 });
      else setReady(true);
    };
    const go = () => {
      window.clearTimeout(rest);
      rest = window.setTimeout(load, SCROLL_REST_MS);
    };
    for (const e of events) window.addEventListener(e, go, { passive: true });
    return () => {
      for (const e of events) window.removeEventListener(e, go);
      window.clearTimeout(rest);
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
  const [capable, setCapable] = useState(() => !isLowPower() && hasWebGL());
  // Once built the scene stays mounted (it pauses itself off screen), so coming back to the top never
  // compiles it again in the middle of a scroll.
  const [built, setBuilt] = useState(false);
  if (ready && inView && !built) setBuilt(true);
  const cubes = built && capable && !reduce;
  const tooSlow = () => setCapable(false);

  return (
    <div ref={ref} className="absolute inset-0">
      {cubes ? (
        <>
          <Suspense fallback={<HeroGradient />}>
            {dark ? <BackgroundCubesGrid variant="perspective" {...DARK} onTooSlow={tooSlow} /> : <BackgroundCubesGrid {...LIGHT} onTooSlow={tooSlow} />}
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
