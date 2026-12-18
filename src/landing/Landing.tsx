import { motion } from 'motion/react';
import { ArrowRight } from '@phosphor-icons/react';
import { Logo } from '../components/Logo.tsx';
import { Glass } from './Glass.tsx';
import { Intro } from './Intro.tsx';
import { MacbookScroll } from './MacbookScroll.tsx';
import { ScrollWords } from './ScrollWords.tsx';
import { Signature } from './Signature.tsx';
import { TutorialAd } from './TutorialAd.tsx';

const EASE = [0.23, 1, 0.32, 1] as const;

const reveal = {
  initial: { opacity: 0, transform: 'translateY(16px)' },
  whileInView: { opacity: 1, transform: 'translateY(0px)' },
  viewport: { once: true, amount: 0.3 },
  transition: { duration: 0.6, ease: EASE },
};

function PrimaryCta({ className = '' }: { className?: string }) {
  return (
    <a
      href="/app"
      className={`press group inline-flex items-center gap-2 rounded-full bg-ink px-5 py-3 text-[15px] font-medium text-bg hover:opacity-90 ${className}`}
    >
      Open workspace
      <ArrowRight size={16} weight="bold" aria-hidden className="transition-transform duration-200 ease-out group-hover:translate-x-0.5" />
    </a>
  );
}

function Nav() {
  return (
    <Glass
      as="header"
      className="fixed inset-x-3 top-3 z-50 rounded-full md:inset-x-auto md:left-1/2 md:-translate-x-1/2"
    >
      <div className="flex h-14 items-center justify-between gap-8 pl-5 pr-2">
        <Logo />
        <nav aria-label="Main" className="hidden items-center gap-6 text-[14px] text-muted md:flex">
          <a href="#how" className="transition-colors duration-150 hover:text-ink">How it works</a>
          <a href="#features" className="transition-colors duration-150 hover:text-ink">Features</a>
          <a href="#try" className="transition-colors duration-150 hover:text-ink">Try it</a>
        </nav>
        <a
          href="/app"
          className="press inline-flex h-10 items-center rounded-full bg-ink px-4 text-[14px] font-medium text-bg hover:opacity-90"
        >
          Open workspace
        </a>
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

function Watch() {
  return (
    <section id="watch" aria-labelledby="watch-title" className="mx-auto max-w-7xl px-4 py-24 md:px-8 md:py-32">
      <motion.p {...reveal} className="font-mono text-[12px] uppercase tracking-[0.16em] text-muted">
        Product tour
      </motion.p>
      <motion.h2 {...reveal} id="watch-title" className="mt-3 text-4xl font-semibold leading-[1.05] tracking-[-0.03em] md:text-5xl">
        Watch it in 30 seconds.
      </motion.h2>
      <motion.div {...reveal} className="mt-10">
        <TutorialAd />
      </motion.div>
    </section>
  );
}

function Closing() {
  return (
    <footer className="mx-auto max-w-7xl px-4 pb-10 pt-24 md:px-8">
      <motion.div {...reveal} className="flex flex-col items-start gap-8 rounded-3xl bg-surface p-8 shadow-card md:flex-row md:items-end md:justify-between md:p-12">
        <h2 className="max-w-[16ch] text-4xl font-semibold leading-[1.05] tracking-[-0.03em] md:text-5xl">Run your next meeting through it.</h2>
        <PrimaryCta />
      </motion.div>
      <div className="mt-10 flex flex-col gap-3 text-[13px] text-muted sm:flex-row sm:items-center sm:justify-between">
        <Logo />
        <p>Open source under the MIT license. Built on AWS Amplify.</p>
      </div>
    </footer>
  );
}

export function Landing() {
  return (
    <>
      <Nav />
      <main>
        <Intro />
        <Statement />
        <MacbookScroll />
        <Watch />
        <Signature />
      </main>
      <Closing />
    </>
  );
}
