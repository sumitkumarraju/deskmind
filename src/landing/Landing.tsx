import { motion } from 'motion/react';
import {
  ArrowRight,
  ChatCircleText,
  CloudCheck,
  Desktop,
  Kanban,
  MagnifyingGlass,
  Microphone,
  WifiSlash,
} from '@phosphor-icons/react';
import { Logo } from '../components/Logo.tsx';
import { TaskCard } from '../components/TaskCard.tsx';
import { Glass } from './Glass.tsx';
import { Intro } from './Intro.tsx';
import { MacbookScroll } from './MacbookScroll.tsx';
import { ScrollWords } from './ScrollWords.tsx';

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

function Features() {
  return (
    <section id="features" className="mx-auto max-w-7xl px-4 py-24 md:px-8">
      <motion.h2 {...reveal} className="max-w-[18ch] text-4xl font-semibold leading-[1.05] tracking-[-0.03em] md:text-5xl">
        A full team workspace, with the AI kept local.
      </motion.h2>
      <div className="mt-14 grid grid-cols-1 gap-3 md:grid-cols-6 md:auto-rows-[minmax(220px,auto)]">
        <motion.article {...reveal} className="flex flex-col overflow-hidden rounded-3xl bg-accent-soft p-6 md:col-span-4 md:row-span-2 md:p-8">
          <Kanban size={22} weight="duotone" className="text-accent" aria-hidden />
          <h3 className="mt-4 text-2xl font-semibold tracking-tight">Live team board</h3>
          <p className="mt-2 max-w-[40ch] text-[15px] leading-relaxed text-muted">Tasks land with owners and dates already filled in. Teammates see moves the moment they happen.</p>
          <div className="mt-8 grid flex-1 grid-cols-1 gap-2 sm:grid-cols-3">
            <div className="flex flex-col gap-2">
              <TaskCard title="Draft welcome email sequence" assignee="Amara" due="2026-12-24" priority="medium" />
              <TaskCard title="Book offsite venue" assignee="Marco" due={null} priority="low" />
            </div>
            <div className="flex flex-col gap-2">
              <TaskCard title="Fix CSV import crash" assignee="Tomas" due={null} priority="high" />
            </div>
            <div className="flex flex-col gap-2">
              <TaskCard title="Send pricing deck to Acorn" assignee="Priya" due={null} priority="medium" muted />
            </div>
          </div>
        </motion.article>

        <motion.article {...reveal} className="rounded-3xl border border-line bg-surface p-6 md:col-span-2">
          <MagnifyingGlass size={22} weight="duotone" className="text-accent" aria-hidden />
          <h3 className="mt-4 text-xl font-semibold tracking-tight">Search by meaning</h3>
          <p className="mt-2 text-[14px] leading-relaxed text-muted">Ask for “what did we promise Acorn” and find the note, even without those words.</p>
        </motion.article>

        <motion.article {...reveal} className="relative overflow-hidden rounded-3xl bg-ink p-6 text-bg md:col-span-2">
          <Microphone size={22} weight="duotone" className="text-accent" aria-hidden />
          <h3 className="mt-4 text-xl font-semibold tracking-tight">Transcribe on device</h3>
          <p className="mt-2 text-[14px] leading-relaxed opacity-70">Record the meeting. Whisper turns it into text inside the browser.</p>
          <div aria-hidden className="mt-6 flex h-8 items-end gap-1">
            {[0.4, 0.8, 0.55, 1, 0.7, 0.35, 0.9, 0.6, 0.45, 0.85, 0.5, 0.75].map((h, i) => (
              <span
                key={i}
                className="w-1.5 origin-bottom rounded-full bg-accent motion-safe:animate-[pulse-bar_1.2s_ease-in-out_infinite]"
                style={{ height: `${h * 100}%`, animationDelay: `${i * 90}ms` }}
              />
            ))}
          </div>
        </motion.article>

        <motion.article
          {...reveal}
          className="rounded-3xl border border-line p-6 md:col-span-3"
          style={{ backgroundImage: 'radial-gradient(var(--line) 1px, transparent 1px)', backgroundSize: '16px 16px' }}
        >
          <ChatCircleText size={22} weight="duotone" className="text-accent" aria-hidden />
          <h3 className="mt-4 text-xl font-semibold tracking-tight">Ask your workspace</h3>
          <p className="mt-2 max-w-[42ch] text-[14px] leading-relaxed text-muted">A small language model answers questions across team notes and cites the source note.</p>
        </motion.article>

        <motion.article {...reveal} className="flex flex-col justify-between rounded-3xl bg-sunken p-6 md:col-span-3">
          <WifiSlash size={22} weight="duotone" className="text-accent" aria-hidden />
          <div>
            <h3 className="mt-4 text-xl font-semibold tracking-tight">Keeps working offline</h3>
            <p className="mt-2 max-w-[42ch] text-[14px] leading-relaxed text-muted">Models are cached after the first load. Extraction works on a plane.</p>
          </div>
        </motion.article>
      </div>
    </section>
  );
}

const STORED = ['Notes your team saves', 'Task titles, owners and dates', 'Team member names'];
const LOCAL = ['Audio recordings', 'Everything the models read and write', 'Questions you ask the workspace'];

function Privacy() {
  return (
    <section id="privacy" className="mx-auto max-w-7xl px-4 py-24 md:px-8">
      <motion.h2 {...reveal} className="text-4xl font-semibold leading-[1.05] tracking-[-0.03em] md:text-5xl">
        What leaves your device.
      </motion.h2>
      <div className="mt-12 grid gap-10 border-t border-line pt-10 md:grid-cols-2 md:gap-16">
        <motion.div {...reveal}>
          <h3 className="flex items-center gap-2 text-[15px] font-medium">
            <CloudCheck size={18} weight="duotone" aria-hidden /> Stored in your team's AWS database
          </h3>
          <ul className="mt-5 flex flex-col gap-3 text-[17px] text-muted">
            {STORED.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
        </motion.div>
        <motion.div {...reveal}>
          <h3 className="flex items-center gap-2 text-[15px] font-medium">
            <Desktop size={18} weight="duotone" className="text-accent" aria-hidden /> Never leaves the browser
          </h3>
          <ul className="mt-5 flex flex-col gap-3 text-[17px] text-ink">
            {LOCAL.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
        </motion.div>
      </div>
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
        <Features />
        <Privacy />
      </main>
      <Closing />
    </>
  );
}
