// L-06 signature features: live capture (S-01), commitment memory (S-03) and the on-device proof.
// Every panel runs real code: the incremental engine, buildThreads, and the browser's resource timing.
import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useInView, useReducedMotion } from 'motion/react';
import { ArrowRight, ClockCounterClockwise, ShieldCheck } from '@phosphor-icons/react';
import { Avatar } from '../components/TaskCard.tsx';
import { extract } from '../engine/client.ts';
import { appendSlice, createLive, finalizeLive, mergeLive, type LiveItem, type LiveState } from '../engine/incremental.ts';
import { buildThreads, openPromisesByPerson } from '../lib/commitments.ts';
import { formatDay } from '../lib/format.ts';
import type { Note, Task } from '../lib/persist.ts';
import { addDays, TODAY } from './demoData.ts';
import { Glass } from './Glass.tsx';
import { TypedCard } from './TypedCard.tsx';

const EASE = [0.23, 1, 0.32, 1] as const;
const reveal = {
  initial: { opacity: 0, transform: 'translateY(16px)' },
  whileInView: { opacity: 1, transform: 'translateY(0px)' },
  viewport: { once: true, amount: 0.2 },
  transition: { duration: 0.6, ease: EASE },
};

// ---------- (a) live capture ----------

const LIVE_SCRIPT =
  'Okay, quick one before lunch. Ines will book the venue for the offsite by Friday. We agreed to keep the budget under ten thousand. Omar: I will draft the agenda tomorrow. Ines, please send the invite to the whole team next week.';
const LIVE_ROSTER = ['Ines', 'Omar'];
const SLICE_WORDS = 5;
const SLICE_MS = 1600;

function slices(text: string): string[] {
  const w = text.split(' ');
  const out: string[] = [];
  for (let i = 0; i < w.length; i += SLICE_WORDS) out.push(w.slice(i, i + SLICE_WORDS).join(' '));
  return out;
}
const SLICES = slices(LIVE_SCRIPT);

function LiveCapture() {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { amount: 0.3 });
  const reduce = useReducedMotion() ?? false;
  const [state, setState] = useState<LiveState>(createLive);
  const [run, setRun] = useState(0);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!inView) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let s = createLive();

    if (reduce) {
      // Static result: one full pass, no timers.
      const all = appendSlice(s, LIVE_SCRIPT).state;
      extract(LIVE_SCRIPT, { roster: LIVE_ROSTER, meetingDate: TODAY })
        .then((r) => alive && setState(finalizeLive(all, r)))
        .catch(() => alive && setFailed(true));
      return () => {
        alive = false;
      };
    }

    const step = async (i: number) => {
      if (!alive) return;
      if (i >= SLICES.length) {
        timer = setTimeout(() => alive && setRun((n) => n + 1), 4000);
        return;
      }
      const w = appendSlice(s, SLICES[i]);
      s = w.state;
      // Extract only finished sentences in the window so a cut-off clause never becomes a card.
      const done = /^[\s\S]*[.!?](?=\s|$)/.exec(w.window)?.[0];
      if (done) {
        try {
          const r = await extract(done, { roster: LIVE_ROSTER, meetingDate: TODAY });
          if (!alive) return;
          s = mergeLive(s, r, w.windowStart);
        } catch {
          if (alive) setFailed(true);
          return;
        }
      }
      setState(s);
      timer = setTimeout(() => void step(i + 1), SLICE_MS);
    };
    timer = setTimeout(() => {
      setState(s);
      void step(0);
    }, 400);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [inView, run, reduce]);

  const actions = state.items.filter((it) => it.kind === 'action');
  const decisions = state.items.filter((it) => it.kind === 'decision');

  return (
    <div ref={ref} className="mt-6 grid gap-4 @lg:grid-cols-[1fr_1.1fr]">
      <div className="rounded-xl border border-line bg-bg/60 p-4">
        <span className="flex items-center gap-2 text-[12px] font-medium text-muted">
          <span className="size-2 rounded-full bg-accent motion-safe:animate-pulse" aria-hidden />
          Transcript, on this device
        </span>
        <p className="mt-3 min-h-[7lh] text-[14px] leading-6 text-ink" aria-hidden>
          {state.text}
          <span className="ml-0.5 inline-block h-[1em] w-[2px] translate-y-[3px] bg-accent motion-safe:animate-pulse" />
        </p>
        <p className="sr-only">{LIVE_SCRIPT}</p>
      </div>
      <div className="flex flex-col gap-2" aria-live="off">
        <AnimatePresence initial={false}>
          {actions.map((it: LiveItem) => (
            <motion.div key={`${run}-${it.id}`} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.3, ease: EASE }}>
              <TypedCard title={it.title} owner={it.owner} due={it.due} priority={it.priority} />
            </motion.div>
          ))}
          {decisions.map((it) => (
            <motion.p
              key={`${run}-${it.id}`}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="rounded-xl border border-dashed border-line-strong/60 px-3 py-2 text-[13px] text-ink"
            >
              <span className="font-medium text-accent-text">Decision </span>
              {it.title}
            </motion.p>
          ))}
        </AnimatePresence>
        {state.items.length === 0 && <p className="py-6 text-center text-[13px] text-muted">{failed ? 'The engine could not start in this browser.' : 'Listening for tasks...'}</p>}
      </div>
    </div>
  );
}

// ---------- (b) commitment memory ----------

function fixture(): { tasks: Task[]; notes: Note[] } {
  const meet = [addDays(TODAY, -21), addDays(TODAY, -14), addDays(TODAY, -7)];
  const notes: Note[] = meet.map((d, i) => ({
    id: `n${i}`,
    title: ['Launch sync', 'Weekly planning', 'Launch retro'][i],
    body: '',
    createdAt: `${d}T10:00:00.000Z`,
    updatedAt: `${d}T10:00:00.000Z`,
    extraction: null,
    tags: [],
  }));
  const task = (id: string, n: number, title: string, assignee: string, due: string | null, status: Task['status'] = 'todo'): Task => ({
    id,
    title,
    status,
    assignee,
    due,
    priority: 'medium',
    sourceNoteId: `n${n}`,
    position: 0,
    notes: '',
    createdAt: `${meet[n]}T10:05:00.000Z`,
    blockedBy: [],
  });
  const tasks = [
    task('t1', 0, 'Send the churn report to finance', 'Maya', addDays(TODAY, -17)),
    task('t2', 1, 'Send churn report to finance', 'Maya', addDays(TODAY, -10)),
    task('t3', 2, 'Send the churn report to finance', 'Maya', addDays(TODAY, 3)),
    task('t4', 0, 'Fix the CSV import crash', 'Tomas', addDays(TODAY, -18), 'done'),
    task('t5', 1, 'Fix CSV import crash', 'Tomas', addDays(TODAY, -12), 'done'),
    task('t6', 2, 'Book the offsite venue', 'Priya', addDays(TODAY, 5)),
  ];
  return { tasks, notes };
}

function slipText(n: number): string {
  return n === 1 ? 'Slipped once' : n === 2 ? 'Slipped twice' : `Slipped ${n} times`;
}

function Memory() {
  const { threads, people } = useMemo(() => {
    const { tasks, notes } = fixture();
    const threads = buildThreads(tasks, notes, TODAY);
    return { threads, people: openPromisesByPerson(threads, tasks) };
  }, []);
  const main = threads.find((t) => t.slipCount > 0) ?? threads[0];
  if (!main) return null;
  return (
    <div className="mt-6 flex flex-col gap-5">
      <div className="rounded-xl border border-line bg-bg/60 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <Avatar name={main.owner} />
          <span className="text-[14px] font-medium">{main.title}</span>
          <span className="flex items-center gap-1 rounded-full bg-accent-soft px-2 py-0.5 text-[12px] font-medium text-accent-text">
            <ClockCounterClockwise size={12} weight="bold" aria-hidden />
            {slipText(main.slipCount)}
          </span>
        </div>
        <ol className="mt-4 grid gap-3 sm:grid-cols-3" aria-label={`${main.owner}'s promise across ${main.mentions.length} meetings`}>
          {main.mentions.map((m, i) => (
            <li key={m.taskId} className="relative flex flex-col gap-1 border-l-2 border-line pl-3">
              <span className="font-mono text-[12px] text-muted">{formatDay(m.date)}</span>
              <span className="text-[13px]">Mentioned in meeting {i + 1}</span>
              {m.due && (
                <span className={`flex items-center gap-1 text-[13px] ${i > 0 ? 'text-accent-text' : 'text-muted'}`}>
                  {i > 0 && <ArrowRight size={12} weight="bold" aria-hidden />}
                  {i > 0 ? 'Due pushed to ' : 'Due '}
                  {formatDay(m.due)}
                </span>
              )}
            </li>
          ))}
        </ol>
      </div>
      <ul className="flex flex-wrap gap-2" aria-label="Open promises by person">
        {people.map((p) => (
          <li key={p.person} className="flex items-center gap-2 rounded-full border border-line bg-surface py-1 pl-1 pr-3 text-[13px]">
            <Avatar name={p.person} />
            {p.person}
            <span className="text-muted">
              {p.open} open{p.slipped > 0 ? `, ${p.slipped} slipped` : ''}
            </span>
          </li>
        ))}
        {threads
          .filter((t) => t.status === 'done')
          .map((t) => (
            <li key={t.id} className="flex items-center gap-2 rounded-full border border-line bg-surface py-1 pl-1 pr-3 text-[13px]">
              <Avatar name={t.owner} />
              {t.owner}
              <span className="text-muted">kept a promise from {t.mentions.length} meetings</span>
            </li>
          ))}
      </ul>
    </div>
  );
}

// ---------- (c) privacy proof ----------

function crossOriginSince(t0: number): number {
  if (typeof performance === 'undefined' || !performance.getEntriesByType) return 0;
  return performance
    .getEntriesByType('resource')
    .filter((e) => e.startTime >= t0)
    .filter((e) => {
      try {
        return new URL(e.name).origin !== location.origin;
      } catch {
        return false;
      }
    }).length;
}

function Privacy() {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref);
  const [t0] = useState(() => performance.now());
  const [count, setCount] = useState(0);
  const [since, setSince] = useState(0);
  useEffect(() => {
    if (!inView) return;
    const tick = () => {
      setCount(crossOriginSince(t0));
      setSince(Math.round((performance.now() - t0) / 1000));
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [inView, t0]);
  return (
    <div ref={ref} className="mt-6 flex flex-col gap-4">
      <div className="rounded-xl border border-line bg-bg/60 p-4 font-mono">
        <p className="text-[12px] text-muted">network, last {since} s</p>
        <p className="mt-1 text-[44px] font-semibold leading-none tabular-nums tracking-tight text-ink">{count}</p>
        <p className="mt-2 text-[13px] text-ink">network: {count} requests to AI providers</p>
      </div>
      <p className="text-[14px] leading-relaxed text-muted">
        Counted live from this page's resource timing while the demos above run. Whisper and our extractor run in your browser.
      </p>
    </div>
  );
}

// ---------- section ----------

export function Signature() {
  return (
    <section id="features" aria-labelledby="features-title" className="mx-auto max-w-7xl px-4 py-24 md:px-8 md:py-32">
      <motion.p {...reveal} className="font-mono text-[12px] uppercase tracking-[0.16em] text-muted">
        What makes it different
      </motion.p>
      <motion.h2 {...reveal} id="features-title" className="mt-3 max-w-[20ch] text-4xl font-semibold leading-[1.05] tracking-[-0.03em] md:text-5xl">
        It listens, it remembers, and it stays on your laptop.
      </motion.h2>
      <div className="mt-12 grid grid-cols-1 gap-3 lg:grid-cols-12">
        <motion.div {...reveal} className="lg:col-span-7">
          <Glass as="article" className="@container h-full rounded-3xl p-6 md:p-8">
            <h3 className="text-2xl font-semibold tracking-tight">Tasks appear while you talk</h3>
            <p className="mt-2 max-w-[48ch] text-[15px] leading-relaxed text-muted">
              Every few seconds the newest words go through our engine. Cards type in before the meeting ends.
            </p>
            <LiveCapture />
          </Glass>
        </motion.div>
        <motion.div {...reveal} className="lg:col-span-5">
          <Glass as="article" className="h-full rounded-3xl p-6 md:p-8">
            <ShieldCheck size={24} weight="duotone" className="text-accent-text" aria-hidden />
            <h3 className="mt-3 text-2xl font-semibold tracking-tight">Nothing leaves this device</h3>
            <p className="mt-2 text-[15px] leading-relaxed text-muted">No AI provider ever sees your meeting. You can check it right here.</p>
            <Privacy />
          </Glass>
        </motion.div>
        <motion.div {...reveal} className="lg:col-span-12">
          <Glass as="article" className="rounded-3xl p-6 md:p-8">
            <h3 className="text-2xl font-semibold tracking-tight">It remembers promises</h3>
            <p className="mt-2 max-w-[60ch] text-[15px] leading-relaxed text-muted">
              The same owner making the same promise in a later meeting is linked into one thread. Pushed dates count as slips, so nothing quietly
              disappears.
            </p>
            <Memory />
          </Glass>
        </motion.div>
      </div>
    </section>
  );
}
