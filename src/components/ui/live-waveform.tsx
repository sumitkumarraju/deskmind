import { useEffect, useRef } from 'react';
import { cn } from '../../lib/cn.ts';

// Adapted from ElevenLabs UI "Live Waveform" (scrolling mode), via 21st.dev. Changes: the level comes
// from the recorder that is already running instead of a second microphone stream, bars glide between
// samples, and the edges fade with a CSS mask.
const BAR = 3;
const GAP = 3;
const STEP = BAR + GAP;
const SAMPLE_MS = 60;
const REST = 0.04;

/** Scrolling voice level. `level` returns 0 to 1 and is read inside one rAF loop, never through state. */
export function LiveWaveform({ level, className }: { level: () => number; className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const levelRef = useRef(level);
  useEffect(() => {
    levelRef.current = level;
  }, [level]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return undefined;
    let w = 0;
    let h = 0;
    let color = '';
    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      color = getComputedStyle(canvas).color;
    };
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    resize();

    const history: number[] = [];
    let peak = 0;
    let since = 0;
    let last = 0;
    let raf = 0;
    const frame = (now: number) => {
      since += last ? Math.min(now - last, 200) : 0;
      last = now;
      peak = Math.max(peak, levelRef.current());
      while (since >= SAMPLE_MS) {
        since -= SAMPLE_MS;
        history.unshift(Math.min(1, Math.max(REST, peak)));
        peak = 0;
      }
      const count = Math.ceil(w / STEP) + 1;
      if (history.length > count) history.length = count;
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = color;
      const slide = (since / SAMPLE_MS) * STEP;
      for (let i = 0; i < count; i++) {
        const v = history[i] ?? REST;
        const bar = Math.max(BAR, v * h);
        ctx.globalAlpha = 0.35 + 0.65 * v;
        ctx.beginPath();
        ctx.roundRect(w - i * STEP - slide, (h - bar) / 2, BAR, bar, BAR / 2);
        ctx.fill();
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden
      className={cn('block w-full text-accent [mask-image:linear-gradient(to_right,transparent,#000_18%,#000_82%,transparent)]', className)}
    />
  );
}
