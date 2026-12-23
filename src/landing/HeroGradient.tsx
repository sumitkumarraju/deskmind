import { useEffect, useRef } from 'react';
import { useReducedMotion } from 'motion/react';

type Rgb = [number, number, number];

type Blob = {
  // base position (0..1 of the canvas), radius (fraction of the larger side), pointer pull
  bx: number;
  by: number;
  r: number;
  pull: number;
  alpha: number;
  phase: number;
  x: number;
  y: number;
};

const LERP = 0.06;
// The blobs are soft, so a small canvas scaled up looks the same and costs a fraction of the fill.
const RENDER_SCALE = 0.25;
const MAX_DPR = 1;
const SCROLL_REST_MS = 140;

// Resolve any CSS color (oklch included) to rgb by painting one pixel.
function toRgb(ctx: CanvasRenderingContext2D, color: string, fallback: Rgb): Rgb {
  if (!color) return fallback;
  ctx.clearRect(0, 0, 1, 1);
  ctx.fillStyle = '#000';
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
  return a === 0 ? fallback : [r, g, b];
}

function readPalette(probe: CanvasRenderingContext2D): Rgb[] {
  const css = getComputedStyle(document.documentElement);
  const accent = toRgb(probe, css.getPropertyValue('--accent').trim(), [224, 102, 42]);
  // --accent-soft carries its own alpha; use the accent hue shifted warmer and lighter instead
  const soft: Rgb = [Math.min(255, accent[0] + 20), Math.min(255, accent[1] + 70), Math.min(255, accent[2] + 60)];
  const bg = toRgb(probe, css.getPropertyValue('--bg').trim(), [250, 249, 247]);
  const dark = bg[0] + bg[1] + bg[2] < 384;
  const neutral: Rgb = dark ? [120, 92, 70] : [246, 214, 180];
  return [accent, soft, neutral];
}

// Pointer-reactive, theme-aware soft gradient (L-08, UI-01). Canvas 2D at low resolution,
// paused off-screen, in a hidden tab or while the page scrolls, static under reduced motion.
export function HeroGradient({ className = '' }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const reduce = useReducedMotion();

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const probeCanvas = document.createElement('canvas');
    probeCanvas.width = probeCanvas.height = 1;
    const probe = probeCanvas.getContext('2d', { willReadFrequently: true });
    if (!ctx || !probe) return;

    let palette = readPalette(probe);
    let w = 0;
    let h = 0;
    const blobs: Blob[] = [
      { bx: 0.3, by: 0.35, r: 0.55, pull: 0.45, alpha: 0.42, phase: 0, x: 0.3, y: 0.35 },
      { bx: 0.72, by: 0.6, r: 0.5, pull: -0.25, alpha: 0.34, phase: 2.1, x: 0.72, y: 0.6 },
      { bx: 0.5, by: 0.9, r: 0.65, pull: 0.15, alpha: 0.5, phase: 4.2, x: 0.5, y: 0.9 },
    ];
    const pointer = { x: 0.5, y: 0.45 };

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR) * RENDER_SCALE;
      w = Math.max(1, Math.round(rect.width * dpr));
      h = Math.max(1, Math.round(rect.height * dpr));
      canvas.width = w;
      canvas.height = h;
    };

    const draw = (t: number) => {
      ctx.clearRect(0, 0, w, h);
      const side = Math.max(w, h);
      blobs.forEach((b, i) => {
        const drift = reduce ? 0 : 0.04;
        const tx = b.bx + (pointer.x - 0.5) * b.pull + Math.sin(t * 0.00018 + b.phase) * drift;
        const ty = b.by + (pointer.y - 0.5) * b.pull + Math.cos(t * 0.00014 + b.phase) * drift;
        b.x += (tx - b.x) * (reduce ? 1 : LERP);
        b.y += (ty - b.y) * (reduce ? 1 : LERP);
        const [r, g, bl] = palette[i];
        const cx = b.x * w;
        const cy = b.y * h;
        const rad = b.r * side;
        const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
        grad.addColorStop(0, `rgba(${r},${g},${bl},${b.alpha})`);
        grad.addColorStop(0.5, `rgba(${r},${g},${bl},${b.alpha * 0.35})`);
        grad.addColorStop(1, `rgba(${r},${g},${bl},0)`);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);
      });
    };

    resize();
    draw(0);

    let raf = 0;
    let visible = true;
    let scrolling = false;
    let rest = 0;
    const loop = (t: number) => {
      draw(t);
      raf = requestAnimationFrame(loop);
    };
    const sync = () => {
      const run = !reduce && visible && !scrolling && !document.hidden;
      if (run && !raf) raf = requestAnimationFrame(loop);
      if (!run && raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
    };

    const onScroll = () => {
      scrolling = true;
      window.clearTimeout(rest);
      rest = window.setTimeout(() => {
        scrolling = false;
        sync();
      }, SCROLL_REST_MS);
      sync();
    };

    const onTheme = () => {
      palette = readPalette(probe);
      if (!raf) draw(performance.now());
    };
    const mo = new MutationObserver(onTheme);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

    const ro = new ResizeObserver(() => {
      resize();
      if (!raf) draw(performance.now());
    });
    ro.observe(canvas);

    const io = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      sync();
    });
    io.observe(canvas);

    const onPointer = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      pointer.x = (e.clientX - rect.left) / Math.max(1, rect.width);
      pointer.y = (e.clientY - rect.top) / Math.max(1, rect.height);
    };
    if (!reduce) {
      window.addEventListener('pointermove', onPointer, { passive: true });
      window.addEventListener('scroll', onScroll, { passive: true });
      document.addEventListener('visibilitychange', sync);
    }
    sync();

    return () => {
      cancelAnimationFrame(raf);
      raf = 0;
      mo.disconnect();
      ro.disconnect();
      io.disconnect();
      window.clearTimeout(rest);
      window.removeEventListener('pointermove', onPointer);
      window.removeEventListener('scroll', onScroll);
      document.removeEventListener('visibilitychange', sync);
    };
  }, [reduce]);

  return <canvas ref={ref} aria-hidden className={`pointer-events-none block h-full w-full ${className}`} />;
}
