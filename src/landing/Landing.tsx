import { useState } from 'react';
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
import { HeroDemo } from './HeroDemo.tsx';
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
    <header className="sticky top-0 z-20 border-b border-line/60 bg-bg/80 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 md:px-8">
        <Logo />
        <nav aria-label="Main" className="hidden items-center gap-7 text-[14px] text-muted md:flex">
          <a href="#how" className="transition-colors duration-150 hover:text-ink">How it works</a>
          <a href="#features" className="transition-colors duration-150 hover:text-ink">Features</a>
          <a href="#privacy" className="transition-colors duration-150 hover:text-ink">Privacy</a>
        </nav>
        <a href="/app" className="press rounded-full border border-line px-4 py-1.5 text-[14px] hover:border-ink">
          Sign in
        </a>
      </div>
    </header>
  );
}

function Hero() {
  return (
    <section className="mx-auto grid max-w-7xl items-center gap-12 px-4 pb-20 pt-12 md:px-8 md:pt-20 lg:grid-cols-[1fr_1.05fr] lg:gap-16">
      <div>
        <motion.h1
          initial={{ opacity: 0, transform: 'translateY(12px)' }}
          animate={{ opacity: 1, transform: 'translateY(0px)' }}
          transition={{ duration: 0.7, ease: EASE }}
          className="text-[clamp(2.5rem,4.4vw,4rem)] font-semibold leading-[1.02] tracking-[-0.035em]"
        >
          Meeting notes in.
          <br />
          <span className="text-muted">Assigned tasks out.</span>
        </motion.h1>
        <motion.p
          initial={{ opacity: 0, transform: 'translateY(12px)' }}
          animate={{ opacity: 1, transform: 'translateY(0px)' }}
          transition={{ duration: 0.7, delay: 0.08, ease: EASE }}
          className="mt-6 max-w-[44ch] text-[17px] leading-relaxed text-muted"
        >
          Deskmind finds every action, owner and deadline in your notes, with AI that never leaves your browser.
        </motion.p>
        <motion.div
          initial={{ opacity: 0, transform: 'translateY(12px)' }}
          animate={{ opacity: 1, transform: 'translateY(0px)' }}
          transition={{ duration: 0.7, delay: 0.16, ease: EASE }}
          className="mt-9 flex flex-wrap items-center gap-5"
        >
          <PrimaryCta />
          <a href="#how" className="text-[15px] text-muted underline decoration-line underline-offset-4 transition-colors duration-150 hover:text-ink">
            How it works
          </a>
        </motion.div>
      </div>
      <motion.div
        initial={{ opacity: 0, transform: 'translateY(24px)' }}
        animate={{ opacity: 1, transform: 'translateY(0px)' }}
        transition={{ duration: 0.8, delay: 0.2, ease: EASE }}
      >
        <HeroDemo />
      </motion.div>
    </section>
  );
}

function Statement() {
  return (
    <section className="mx-auto max-w-5xl px-4 py-28 md:px-8 md:py-40">
      <ScrollWords
        className="text-[28px] font-medium leading-[1.25] tracking-[-0.02em] md:text-[44px]"
        text="Most AI tools send your meeting notes to someone else's servers. Deskmind runs its models inside your browser tab, so the only copy of your notes is the one your team chooses to keep."
      />
    </section>
  );
}

const STEPS = [
  {
    verb: 'Capture',
    body: 'Paste a transcript, type notes live, or record the meeting. Speech becomes text on your laptop.',
  },
  {
    verb: 'Extract',
    body: 'Our own extraction model marks every action, owner and due date, and keeps decisions apart.',
  },
  {
    verb: 'Ship',
    body: 'Pick what matters and send it to the team board. Everyone sees it update live.',
  },
];

function StepVisual({ index }: { index: number }) {
  if (index === 0)
    return (
      <div className="rounded-2xl border border-line bg-surface p-5 shadow-card">
        <div className="flex items-center gap-2 text-[13px] text-muted">
          <Microphone size={16} weight="fill" className="text-accent" aria-hidden />
          Recording, 04:12
        </div>
        <p className="mt-4 text-[15px] leading-7">
          “Okay, so <mark className="rounded bg-accent-soft px-0.5 text-ink">Priya will send the pricing deck to Acorn by Friday</mark>, and we still
          need someone on the CSV crash…”
        </p>
      </div>
    );
  if (index === 1)
    return (
      <div className="grid gap-2">
        <TaskCard title="Send the pricing deck to Acorn" assignee="Priya" due="2026-12-18" priority="medium" />
        <TaskCard title="Fix the CSV import crash" assignee="Tomas" due={null} priority="high" />
      </div>
    );
  return (
    <div className="grid grid-cols-3 gap-2 rounded-2xl border border-line bg-sunken p-2">
      {['To do', 'In progress', 'Done'].map((c, i) => (
        <div key={c} className="flex flex-col gap-2">
          <span className="px-1 pt-1 text-[12px] text-muted">{c}</span>
          {i === 0 && <TaskCard title="Send pricing deck" assignee="Priya" due={null} priority="medium" />}
          {i === 1 && <TaskCard title="Fix CSV crash" assignee="Tomas" due={null} priority="high" />}
          {i === 2 && <TaskCard title="Book offsite venue" assignee="Marco" due={null} priority="low" muted />}
        </div>
      ))}
    </div>
  );
}

function HowItWorks() {
  const [active, setActive] = useState(0);
  return (
    <section id="how" className="mx-auto grid max-w-7xl gap-12 px-4 py-24 md:px-8 lg:grid-cols-[0.9fr_1.1fr] lg:gap-20">
      <div className="lg:sticky lg:top-28 lg:self-start">
        <p className="font-mono text-[12px] uppercase tracking-[0.16em] text-muted">How it works</p>
        <h2 className="mt-4 text-4xl font-semibold leading-[1.05] tracking-[-0.03em] md:text-5xl">From conversation to board in one pass.</h2>
        <ol className="mt-10 hidden flex-col gap-1 lg:flex">
          {STEPS.map((s, i) => (
            <li
              key={s.verb}
              className={`border-l-2 py-2 pl-4 text-[22px] font-medium tracking-tight transition-colors duration-300 ${
                active === i ? 'border-accent text-ink' : 'border-line text-muted/60'
              }`}
            >
              {s.verb}
            </li>
          ))}
        </ol>
      </div>
      <div className="flex flex-col gap-16 lg:gap-0">
        {STEPS.map((s, i) => (
          <motion.div
            key={s.verb}
            onViewportEnter={() => setActive(i)}
            viewport={{ amount: 0.6 }}
            className="flex flex-col justify-center gap-6 lg:min-h-[72dvh]"
          >
            <div>
              <h3 className="text-[22px] font-medium tracking-tight lg:hidden">{s.verb}</h3>
              <p className="mt-2 max-w-[46ch] text-[17px] leading-relaxed text-muted lg:mt-0">{s.body}</p>
            </div>
            <motion.div {...reveal}>
              <StepVisual index={i} />
            </motion.div>
          </motion.div>
        ))}
      </div>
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
        <Hero />
        <Statement />
        <HowItWorks />
        <Features />
        <Privacy />
      </main>
      <Closing />
    </>
  );
}
