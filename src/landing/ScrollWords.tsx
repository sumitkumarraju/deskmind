import { useRef } from 'react';
import { motion, useReducedMotion, useScroll, useTransform, type MotionValue } from 'motion/react';

function Word({ word, progress, range }: { word: string; progress: MotionValue<number>; range: [number, number] }) {
  // Muted to ink rather than an opacity fade, so unlit words still meet WCAG AA contrast.
  const lit = useTransform(progress, range, [0, 1]);
  const color = useTransform(lit, (v) => `color-mix(in oklch, var(--ink) ${Math.round(v * 100)}%, var(--muted))`);
  return <motion.span style={{ color }}>{word} </motion.span>;
}

// Each word brightens as the paragraph scrolls through the viewport.
export function ScrollWords({ text, className = '' }: { text: string; className?: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const reduce = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start 0.85', 'end 0.45'] });
  const words = text.split(' ');

  if (reduce) return <p className={className}>{text}</p>;

  return (
    <p ref={ref} className={className}>
      {words.map((w, i) => (
        <Word key={i} word={w} progress={scrollYProgress} range={[i / words.length, (i + 1) / words.length]} />
      ))}
    </p>
  );
}
