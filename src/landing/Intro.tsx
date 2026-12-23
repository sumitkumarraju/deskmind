import { useRef, useState } from 'react';
import { motion, useMotionValueEvent, useReducedMotion, useScroll, useTransform } from 'motion/react';
import { ArrowRight, Play } from '@phosphor-icons/react';
import { HeroBackdrop } from './HeroBackdrop.tsx';
import { WorkspaceLink } from './WorkspaceLink.tsx';
import { DemoLink } from './DemoLink.tsx';
import { ExtensionLabel, ExtensionLink } from './ExtensionLink.tsx';
import { TextGenerateEffect } from '../components/ui/text-generate-effect.tsx';

const EASE_ENTRY = [0.16, 1, 0.3, 1] as const;
const CLAIM = 'Meetings become tasks while you talk. On your device.';

// L-01: a giant wordmark zooms in from large and blurred, then scales down and fades as the page scrolls.
// Only transform, opacity and filter animate. Reduced motion renders a static layout.
export function Intro() {
  const ref = useRef<HTMLElement>(null);
  const reduce = useReducedMotion();
  const { scrollY, scrollYProgress } = useScroll({ target: ref, offset: ['start start', 'end start'] });
  const scale = useTransform(scrollYProgress, [0, 1], [1, 0.55]);
  const opacity = useTransform(scrollYProgress, [0, 0.85], [1, 0]);
  const y = useTransform(scrollYProgress, [0, 1], ['0vh', '-12vh']);
  const claimOpacity = useTransform(scrollYProgress, [0, 0.35], [1, 0]);
  const claimY = useTransform(scrollYProgress, [0, 0.35], ['0vh', '-4vh']);
  const [scrolled, setScrolled] = useState(false);
  useMotionValueEvent(scrollY, 'change', (v) => {
    const next = v > 40;
    if (next !== scrolled) setScrolled(next);
  });

  return (
    <section ref={ref} aria-label="Introduction" className={`relative ${reduce ? 'h-svh' : 'h-[180svh]'}`}>
      <div className="sticky top-0 isolate flex h-svh flex-col items-center justify-center overflow-hidden px-4">
        <div aria-hidden className="absolute inset-0 -z-10">
          <HeroBackdrop />
          {/* Fades into the page with a painted gradient: a CSS mask over a moving canvas is redrawn every frame. */}
          <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_bottom,transparent_65%,var(--bg))]" />
        </div>

        <motion.div style={reduce ? undefined : { scale, opacity, y }} className="will-change-transform">
          <motion.h1
            initial={reduce ? false : { scale: 1.6, filter: 'blur(24px)', opacity: 0 }}
            animate={{ scale: 1, filter: 'blur(0px)', opacity: 1 }}
            transition={{ duration: 1.1, ease: EASE_ENTRY }}
            className="select-none text-[clamp(64px,18vw,260px)] font-semibold leading-[0.9] tracking-[-0.06em] text-ink"
          >
            Deskmind
          </motion.h1>
        </motion.div>

        <motion.div style={reduce ? undefined : { opacity: claimOpacity, y: claimY }} className="mt-8 flex flex-col items-center text-center">
          {reduce ? (
            <p className="max-w-[30ch] text-balance text-[clamp(18px,2.2vw,24px)] font-medium leading-snug tracking-[-0.01em] text-ink">
              {CLAIM}
            </p>
          ) : (
            <TextGenerateEffect words={CLAIM} className="max-w-[30ch] text-balance" />
          )}
          <motion.div
            initial={reduce ? false : { opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, delay: 0.62, ease: EASE_ENTRY }}
            className="mt-8 flex flex-wrap items-center justify-center gap-3"
          >
            <WorkspaceLink
              className="press group inline-flex items-center gap-2 rounded-full bg-ink px-5 py-3 text-[15px] font-medium text-bg hover:opacity-90"
            >
              Open the workspace
              <ArrowRight size={16} weight="bold" aria-hidden className="transition-transform duration-200 ease-out group-hover:translate-x-0.5" />
            </WorkspaceLink>
            <ExtensionLink className="press liquid inline-flex items-center rounded-full px-5 py-3 text-[15px] font-medium text-ink">
              <ExtensionLabel />
            </ExtensionLink>
            <DemoLink className="press liquid inline-flex items-center gap-2 rounded-full px-5 py-3 text-[15px] font-medium text-ink">
              <Play size={14} weight="fill" aria-hidden className="text-accent-text" />
              Try the demo
            </DemoLink>
          </motion.div>
        </motion.div>

        <motion.div
          aria-hidden
          initial={false}
          animate={{ opacity: scrolled ? 0 : 1 }}
          transition={{ duration: 0.3 }}
          className="absolute bottom-6 left-1/2 -translate-x-1/2 font-mono text-[11px] uppercase tracking-[0.2em] text-muted"
        >
          <motion.span
            className="flex flex-col items-center gap-2"
            animate={reduce ? undefined : { y: [0, 6, 0] }}
            transition={reduce ? undefined : { duration: 1.5, repeat: Infinity, ease: 'easeInOut' }}
          >
            Scroll
            <span className="h-6 w-px bg-line-strong" />
          </motion.span>
        </motion.div>
      </div>
    </section>
  );
}
