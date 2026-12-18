import { useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Microphone, WarningCircle } from '@phosphor-icons/react';
import { Avatar, TaskCard } from '../components/TaskCard.tsx';
import { TypeText, useTypeBatch } from '../components/ui/TypeText.tsx';
import type { Priority } from '../engine/types.ts';
import { addDays, nextFriday, STORY_LINES, TODAY } from './demoData.ts';

export type StoryStep = 0 | 1 | 2;

type Card = { title: string; owner: string | null; due: string | null; priority: Priority; confidence: number };

// Static data that mirrors what the engine returns for STORY_LINES (see TutorialAd for the live version).
const CARDS: Card[] = [
  { title: 'Send the pricing deck to Acorn', owner: 'Priya', due: nextFriday(TODAY), priority: 'medium', confidence: 0.98 },
  { title: 'Fix the CSV import crash', owner: 'Tomas', due: addDays(TODAY, 1), priority: 'high', confidence: 0.91 },
  { title: 'Look at the pricing page copy', owner: null, due: null, priority: 'low', confidence: 0.46 },
];

const LEVELS = [0.4, 0.8, 0.55, 1, 0.7, 0.35, 0.9, 0.6, 0.45, 0.85, 0.5, 0.75, 0.6, 0.9];

function Chrome({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex h-full flex-col bg-bg text-ink">
      <div className="flex h-7 shrink-0 items-center gap-1.5 border-b border-line px-3">
        <span className="size-2 rounded-full bg-line-strong/60" />
        <span className="size-2 rounded-full bg-line-strong/60" />
        <span className="size-2 rounded-full bg-line-strong/60" />
        <span className="ml-2 truncate text-[11px] text-muted">{title}</span>
      </div>
      <div className="min-h-0 flex-1 overflow-hidden p-2 @md:p-3 @lg:p-4">{children}</div>
    </div>
  );
}

function Line({ who, children }: { who: string; children: ReactNode }) {
  return (
    <p className="text-[12px] leading-5 @lg:text-[13px]">
      <span className="font-medium text-muted">{who}: </span>
      {children}
    </p>
  );
}

function CaptureScreen() {
  return (
    <Chrome title="Thursday design review">
      <div className="grid h-full gap-3 @lg:grid-cols-[0.8fr_1.2fr] @lg:gap-5">
        <div className="flex items-center gap-3 rounded-xl border border-line bg-surface p-3 @lg:flex-col @lg:justify-center">
          <span className="relative grid size-10 shrink-0 place-items-center rounded-full bg-accent text-accent-ink @lg:size-14">
            <span className="absolute inset-0 rounded-full bg-accent opacity-40 motion-safe:animate-ping" />
            <Microphone size={20} weight="fill" aria-hidden className="relative" />
          </span>
          <div className="flex min-w-0 flex-col gap-1.5 @lg:items-center">
            <span className="font-mono text-[11px] tabular-nums text-muted">Recording 04:12</span>
            <span aria-hidden className="flex h-5 items-end gap-0.5">
              {LEVELS.map((h, i) => (
                <span
                  key={i}
                  className="w-1 origin-bottom rounded-full bg-accent motion-safe:animate-[pulse-bar_1.2s_ease-in-out_infinite]"
                  style={{ height: `${h * 100}%`, animationDelay: `${i * 80}ms` }}
                />
              ))}
            </span>
          </div>
        </div>
        <div className="flex flex-col gap-1.5 overflow-hidden">
          {STORY_LINES.map((l, i) => (
            <Line key={i} who={l.who}>
              {l.text}
              {i === STORY_LINES.length - 1 && <span aria-hidden className="ml-0.5 inline-block h-3 w-[2px] translate-y-0.5 bg-accent motion-safe:animate-pulse" />}
            </Line>
          ))}
        </div>
      </div>
    </Chrome>
  );
}

const MARKS = [null, 'I will send the pricing deck to Acorn by Friday.', 'I can fix the CSV import crash tomorrow', 'look at the pricing page copy'];

function ExtractScreen() {
  const [key] = useState(() => `story-extract-${Math.round(performance.now())}`);
  const batch = useTypeBatch(key, CARDS.map((c) => c.title.length), true);
  return (
    <Chrome title="Review 3 tasks">
      <div className="grid h-full gap-4 @lg:grid-cols-[1fr_1fr]">
        <div className="hidden flex-col gap-1.5 @lg:flex">
          {STORY_LINES.map((l, i) => {
            const m = MARKS[i];
            const at = m ? l.text.indexOf(m) : -1;
            return (
              <Line key={i} who={l.who}>
                {at < 0 || !m ? (
                  l.text
                ) : (
                  <>
                    {l.text.slice(0, at)}
                    <mark className="rounded bg-accent-soft px-0.5 text-ink">{m}</mark>
                    {l.text.slice(at + m.length)}
                  </>
                )}
              </Line>
            );
          })}
        </div>
        <ul className="flex flex-col gap-1.5 @md:gap-2">
          {CARDS.map((c, i) => (
            <li key={c.title} className="relative">
              <TaskCard
                title={c.title}
                titleNode={<TypeText batch={batch} index={i} text={c.title} />}
                assignee={c.owner}
                due={c.due}
                priority={c.priority}
                confidence={c.confidence}
                today={TODAY}
              />
              {c.confidence < 0.6 && (
                <span className="absolute right-2 top-2 flex items-center gap-1 rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-medium text-accent-text">
                  <WarningCircle size={12} weight="bold" aria-hidden />
                  Check
                </span>
              )}
            </li>
          ))}
        </ul>
      </div>
    </Chrome>
  );
}

function MiniCard({ c, done }: { c: Card; done?: boolean }) {
  return (
    <div className="rounded-lg border border-line bg-surface p-2 shadow-card">
      <p className={`text-[11px] leading-4 @lg:text-[12px] ${done ? 'text-muted line-through' : ''}`}>{c.title}</p>
      <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-muted">
        {c.owner ? <Avatar name={c.owner} /> : <span className="size-6 rounded-full border border-dashed border-line-strong" aria-hidden />}
        <span className="truncate">{c.owner ?? 'Unassigned'}</span>
      </div>
    </div>
  );
}

const DONE: Card = { title: 'Book the offsite venue', owner: 'Marco', due: null, priority: 'low', confidence: 1 };

function BoardScreen() {
  const cols: { name: string; cards: Card[]; done?: boolean }[] = [
    { name: 'To do', cards: [CARDS[0], CARDS[2]] },
    { name: 'In progress', cards: [CARDS[1]] },
    { name: 'Done', cards: [DONE], done: true },
  ];
  return (
    <Chrome title="Team board">
      <div className="grid h-full grid-cols-3 gap-2 @lg:gap-3">
        {cols.map((col, ci) => (
          <div key={col.name} className="flex min-w-0 flex-col gap-2 rounded-xl bg-sunken p-1.5 @lg:p-2">
            <span className="flex items-center justify-between px-1 text-[11px] font-medium text-muted">
              {col.name}
              <span className="font-mono tabular-nums">{col.cards.length}</span>
            </span>
            {col.cards.map((c, i) => (
              <motion.div
                key={c.title}
                initial={{ opacity: 0, transform: 'translateY(8px)' }}
                animate={{ opacity: 1, transform: 'translateY(0px)' }}
                transition={{ duration: 0.35, delay: 0.1 + (ci + i) * 0.08, ease: [0.23, 1, 0.32, 1] }}
              >
                <MiniCard c={c} done={col.done} />
              </motion.div>
            ))}
          </div>
        ))}
      </div>
    </Chrome>
  );
}

/** The three how-it-works screens shown on the laptop, crossfaded by step. */
export function StoryScreens({ step }: { step: StoryStep }) {
  return (
    <div className="@container relative h-full">
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.div
          key={step}
          className="absolute inset-0"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.25, ease: 'easeOut' }}
        >
          {step === 0 ? <CaptureScreen /> : step === 1 ? <ExtractScreen /> : <BoardScreen />}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
