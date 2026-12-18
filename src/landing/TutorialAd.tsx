// L-03: a 31 s muted, looping product "ad". No video file: real UI components animated by one
// rAF clock, with task data from the real engine (extract() in the worker) on the scripted meeting.
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { LayoutGroup, motion, useInView, useReducedMotion } from 'motion/react';
import { ArrowCounterClockwise, ClockCounterClockwise, Microphone, Pause, Play, WifiSlash } from '@phosphor-icons/react';
import { Mark } from '../components/Logo.tsx';
import { extract } from '../engine/client.ts';
import type { Action } from '../engine/types.ts';
import { TODAY } from './demoData.ts';
import { Glass } from './Glass.tsx';
import { TypedCard } from './TypedCard.tsx';

const SCRIPT_LINES = [
  { who: 'Maya', text: 'Quick sync on the launch.' },
  { who: 'Maya', text: 'I will send the churn report to finance by Friday.' },
  { who: 'Priya', text: 'We decided to ship the new onboarding in January.' },
  { who: 'Tomas', text: 'I can fix the CSV import crash tomorrow, it is blocking two customers.' },
  { who: 'Priya', text: 'Maybe look at the pricing page copy too.' },
];
const SCRIPT = SCRIPT_LINES.map((l) => `${l.who}: ${l.text}`).join('\n');
const ROSTER = ['Maya', 'Priya', 'Tomas'];

const SCENES = [
  { start: 0, title: 'Record', caption: 'Press record. The audio never leaves your laptop.' },
  { start: 5000, title: 'Live tasks', caption: 'Tasks appear while people are still talking.' },
  { start: 13000, title: 'Review', caption: 'Each task has an owner, a date and a confidence. Unsure ones are flagged.' },
  { start: 20000, title: 'Board', caption: 'Approve, and the tasks land on the team board.' },
  { start: 26000, title: 'Memory', caption: 'Deskmind remembers promises across meetings. Zero network requests.' },
] as const;
const TOTAL = 31000;
const LINE_START = 5600;
const LINE_GAP = 1500;
const TICK = 50;

function sceneAt(t: number): number {
  let s = 0;
  for (let i = 0; i < SCENES.length; i++) if (t >= SCENES[i].start) s = i;
  return s;
}

/** Index of the script line that contains raw offset `at`. */
function lineOf(at: number): number {
  let pos = 0;
  for (let i = 0; i < SCRIPT_LINES.length; i++) {
    const len = SCRIPT_LINES[i].who.length + 2 + SCRIPT_LINES[i].text.length + 1;
    if (at < pos + len) return i;
    pos += len;
  }
  return SCRIPT_LINES.length - 1;
}

const LEVELS = [0.4, 0.8, 0.55, 1, 0.7, 0.35, 0.9, 0.6, 0.45, 0.85, 0.5, 0.75, 0.6, 0.9, 0.5, 0.7];
const SPRING = { type: 'spring', duration: 0.6, bounce: 0.12 } as const;

export function TutorialAd() {
  const ref = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion() ?? false;
  const seen = useInView(ref, { once: true, margin: '200px' });
  const inView = useInView(ref, { amount: 0.25 });
  const [actions, setActions] = useState<Action[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [playing, setPlaying] = useState(!reduce);
  const [t, setT] = useState(reduce ? SCENES[2].start + 1000 : 0);
  const [loop, setLoop] = useState(0);
  const [visible, setVisible] = useState(true);
  const clock = useRef(t);
  const ready = actions !== null;

  useEffect(() => {
    if (!seen) return;
    let alive = true;
    extract(SCRIPT, { roster: ROSTER, meetingDate: TODAY })
      .then((r) => alive && setActions(r.actions.slice(0, 3)))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [seen]);

  useEffect(() => {
    const on = () => setVisible(document.visibilityState === 'visible');
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, []);

  // One clock for the whole ad. React state only moves in 50 ms steps; the progress bar is written per frame.
  useEffect(() => {
    if (!playing || !inView || !visible) return;
    let raf = 0;
    let last = performance.now();
    const frame = (now: number) => {
      let next = clock.current + Math.min(100, now - last);
      last = now;
      if (!ready && next >= SCENES[1].start) next = SCENES[1].start - 1; // hold on "Record" until the engine answers
      if (next >= TOTAL) {
        next = 0;
        setLoop((n) => n + 1);
      }
      clock.current = next;
      if (bar.current) bar.current.style.transform = `scaleX(${next / TOTAL})`;
      setT((prev) => (Math.abs(next - prev) >= TICK || next < prev ? next : prev));
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [playing, inView, visible, ready]);

  function seek(ms: number) {
    clock.current = ms;
    setT(ms);
    if (bar.current) bar.current.style.transform = `scaleX(${ms / TOTAL})`;
  }

  function replay() {
    setLoop((n) => n + 1);
    seek(0);
    setPlaying(true);
  }

  function onKey(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key !== ' ' || e.target !== e.currentTarget) return;
    e.preventDefault();
    setPlaying((p) => !p);
  }

  const scene = ready || t < SCENES[1].start ? sceneAt(t) : 0;
  const shownLines = scene >= 1 ? SCRIPT_LINES.filter((_, i) => t >= LINE_START + i * LINE_GAP).length : 0;
  const live = (actions ?? []).filter((a) => lineOf(a.start) < shownLines);
  const low = (actions ?? []).reduce<Action | null>((m, a) => (a.confidence < 0.6 && (!m || a.confidence < m.confidence) ? a : m), null);
  const slipped = (actions ?? []).find((a) => a.owner === 'Maya') ?? actions?.[0];

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
      <div
        ref={ref}
        role="region"
        aria-label="Deskmind product demo, muted. Press Space to play or pause."
        tabIndex={0}
        onKeyDown={onKey}
        className="overflow-hidden rounded-2xl border border-line bg-bg shadow-[0_30px_80px_-30px_rgb(0_0_0/0.35)]"
      >
        <Glass className="flex h-10 items-center gap-2 rounded-none border-x-0 border-t-0 px-4">
          <span aria-hidden className="size-2.5 rounded-full bg-[oklch(0.7_0.17_25)]" />
          <span aria-hidden className="size-2.5 rounded-full bg-[oklch(0.82_0.15_85)]" />
          <span aria-hidden className="size-2.5 rounded-full bg-[oklch(0.75_0.15_150)]" />
          <span className="ml-3 flex items-center gap-1.5 text-[13px] font-medium">
            <Mark size={14} /> Deskmind
          </span>
          <span className="ml-auto font-mono text-[11px] tabular-nums text-muted" aria-hidden>
            {SCENES[scene].title}
          </span>
        </Glass>
        <div className="@container relative aspect-[3/4] sm:aspect-[16/10]">
          <LayoutGroup id={`ad-${loop}`}>
            {scene === 0 && <RecordScene t={t} failed={failed} />}
            {scene === 1 && <LiveScene lines={shownLines} live={live} loop={loop} />}
            {scene >= 2 && (
              <BoardScene
                actions={actions ?? []}
                board={scene >= 3}
                memory={scene >= 4}
                low={low}
                slipped={slipped ?? null}
                reduce={reduce}
              />
            )}
          </LayoutGroup>
        </div>
        <div className="h-0.5 bg-line">
          <div ref={bar} className="h-full origin-left bg-accent" style={{ transform: `scaleX(${t / TOTAL})` }} />
        </div>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setPlaying((p) => !p)}
            aria-label={playing ? 'Pause demo' : 'Play demo'}
            className="press grid size-11 place-items-center rounded-full bg-ink text-bg hover:opacity-90"
          >
            {playing ? <Pause size={18} weight="fill" aria-hidden /> : <Play size={18} weight="fill" aria-hidden />}
          </button>
          <button
            type="button"
            onClick={replay}
            aria-label="Replay demo"
            className="press grid size-11 place-items-center rounded-full text-muted hover:bg-sunken hover:text-ink"
          >
            <ArrowCounterClockwise size={18} weight="bold" aria-hidden />
          </button>
          <div className="ml-1 flex items-center" role="group" aria-label="Scenes">
            {SCENES.map((s, i) => (
              <button
                key={s.title}
                type="button"
                onClick={() => seek(s.start + (i === 0 ? 0 : 400))}
                aria-label={`Scene ${i + 1}: ${s.title}`}
                aria-current={scene === i ? 'step' : undefined}
                className="group grid size-11 place-items-center rounded-full"
              >
                <span className={`block h-2 rounded-full transition-all duration-300 ${scene === i ? 'w-6 bg-accent' : 'w-2 bg-line-strong group-hover:bg-muted'}`} />
              </button>
            ))}
          </div>
        </div>
        <p aria-live="off" className="min-h-[2lh] text-[15px] leading-snug text-muted sm:ml-2 sm:min-h-0">
          {failed ? 'The demo engine could not start in this browser.' : SCENES[scene].caption}
        </p>
        <ol className="sr-only">
          {SCENES.map((s) => (
            <li key={s.title}>
              {s.title}: {s.caption}
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

function RecordScene({ t, failed }: { t: number; failed: boolean }) {
  const sec = Math.floor(t / 1000);
  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="absolute inset-0 flex flex-col items-center justify-center gap-5 p-6">
      <span className="relative grid size-20 place-items-center rounded-full bg-accent text-accent-ink @lg:size-24">
        <span className="absolute inset-0 rounded-full bg-accent opacity-30 motion-safe:animate-ping" />
        <Microphone size={34} weight="fill" aria-hidden className="relative" />
      </span>
      <span className="font-mono text-[14px] tabular-nums text-ink">00:{String(sec).padStart(2, '0')}</span>
      <span aria-hidden className="flex h-8 items-end gap-1">
        {LEVELS.map((h, i) => (
          <span
            key={i}
            className="w-1.5 origin-bottom rounded-full bg-accent motion-safe:animate-[pulse-bar_1.2s_ease-in-out_infinite]"
            style={{ height: `${h * 100}%`, animationDelay: `${i * 70}ms` }}
          />
        ))}
      </span>
      <span className="text-[13px] text-muted">{failed ? 'Engine unavailable' : 'Listening on this device'}</span>
    </motion.div>
  );
}

function LiveScene({ lines, live, loop }: { lines: number; live: Action[]; loop: number }) {
  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="absolute inset-0 grid grid-rows-[auto_1fr] gap-3 p-4 @xl:grid-cols-[1.1fr_1fr] @xl:grid-rows-1 @xl:gap-6 @xl:p-6">
      <div className="flex flex-col justify-end gap-2 overflow-hidden @xl:justify-start">
        {SCRIPT_LINES.slice(0, lines).map((l, i) => (
          <motion.p
            key={i}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3 }}
            className={`text-[13px] leading-5 @xl:text-[15px] @xl:leading-6 ${i < lines - 2 ? 'hidden @xl:block' : ''}`}
          >
            <span className="font-medium text-muted">{l.who}: </span>
            {l.text}
          </motion.p>
        ))}
      </div>
      <div className="flex min-h-0 flex-col gap-2">
        <span className="flex items-center gap-2 text-[12px] font-medium text-muted">
          <span className="size-2 rounded-full bg-accent motion-safe:animate-pulse" aria-hidden />
          Live tasks
        </span>
        {live.map((a, i) => (
          <motion.div key={`${loop}-${i}`} layoutId={`card-${a.start}`} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={SPRING}>
            <TypedCard title={a.title} owner={a.owner} due={a.due} priority={a.priority} />
          </motion.div>
        ))}
      </div>
    </motion.div>
  );
}

type BoardProps = { actions: Action[]; board: boolean; memory: boolean; low: Action | null; slipped: Action | null; reduce: boolean };

function BoardScene({ actions, board, memory, low, slipped, reduce }: BoardProps) {
  const card = (a: Action) => (
    <motion.div key={a.start} layoutId={`card-${a.start}`} transition={reduce ? { duration: 0 } : SPRING}>
      <TypedCard title={a.title} owner={a.owner} due={a.due} priority={a.priority} confidence={board ? undefined : a.confidence} flag={!board} typed={false}>
        {memory && a === slipped && (
          <motion.span
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            className="absolute right-2 top-2 flex items-center gap-1 rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-medium text-accent-text"
          >
            <ClockCounterClockwise size={12} weight="bold" aria-hidden />
            Slipped twice
          </motion.span>
        )}
      </TypedCard>
    </motion.div>
  );

  if (!board)
    return (
      <div className="absolute inset-0 flex flex-col gap-2 p-4 @xl:mx-auto @xl:max-w-xl @xl:justify-center @xl:p-6">
        <span className="text-[13px] font-medium">Review {actions.length} tasks</span>
        {actions.map(card)}
        <span className="mt-1 self-end rounded-full bg-accent px-3 py-1.5 text-[12px] font-medium text-accent-ink">
          Add {actions.filter((a) => a !== low).length} to board
        </span>
      </div>
    );

  const todo = actions.filter((a) => a.priority !== 'high');
  const doing = actions.filter((a) => a.priority === 'high');
  return (
    <div className="absolute inset-0 flex flex-col gap-3 p-4 @xl:p-6">
      <div className="grid flex-1 grid-cols-1 gap-2 @md:grid-cols-3 @xl:gap-3">
        {[
          { name: 'To do', items: todo },
          { name: 'In progress', items: doing },
          { name: 'Done', items: [] },
        ].map((col) => (
          <div key={col.name} className="flex flex-col gap-2 rounded-xl bg-sunken p-2">
            <span className="flex justify-between px-1 text-[11px] font-medium text-muted">
              {col.name} <span className="font-mono tabular-nums">{col.items.length}</span>
            </span>
            {col.items.map(card)}
          </div>
        ))}
      </div>
      {memory && (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className="flex w-fit items-center gap-2 self-center rounded-full border border-line bg-surface px-3 py-1.5 font-mono text-[12px] text-ink shadow-card"
        >
          <WifiSlash size={14} weight="bold" aria-hidden className="text-accent-text" />0 network requests
        </motion.div>
      )}
    </div>
  );
}
