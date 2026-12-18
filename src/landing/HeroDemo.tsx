import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useInView } from 'motion/react';
import { Lightning } from '@phosphor-icons/react';
import { HighlightEditor } from '../components/HighlightEditor.tsx';
import { TaskCard } from '../components/TaskCard.tsx';
import { extract } from '../engine/client.ts';
import type { MeetingResult } from '../engine/types.ts';
import { todayIso } from '../engine/dates.ts';

const SAMPLE = `Thursday design review.

We agreed to ship the new onboarding in January.
Priya will send the pricing deck to Acorn by Friday.
Tomas: fix the CSV import crash, it is blocking two customers.
@Amara draft the welcome email sequence by next week.`;

const EASE = [0.23, 1, 0.32, 1] as const;
const ROSTER = ['Priya', 'Tomas', 'Marco', 'Amara'];

export function HeroDemo() {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, amount: 0.6 });
  const [text, setText] = useState(SAMPLE);
  const [result, setResult] = useState<MeetingResult | null>(null);
  const [failed, setFailed] = useState(false);
  const [run, setRun] = useState(0);
  const request = useRef(0);

  async function runExtract(input: string) {
    const id = ++request.current;
    try {
      const r = await extract(input, { roster: ROSTER, meetingDate: todayIso() });
      if (id !== request.current) return; // stale response
      setFailed(false);
      setResult(r);
      setRun((n) => n + 1);
    } catch {
      if (id !== request.current) return;
      setResult(null);
      setFailed(true);
    }
  }

  useEffect(() => {
    if (!inView) return;
    const t = setTimeout(() => void runExtract(SAMPLE), 700);
    return () => clearTimeout(t);
  }, [inView]);

  function go() {
    void runExtract(text);
  }

  return (
    <div ref={ref} className="overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
      <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
        <span className="text-[13px] font-medium">Thursday design review</span>
        <button
          type="button"
          onClick={go}
          className="press flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-[13px] font-medium text-accent-ink hover:brightness-105"
        >
          <Lightning size={14} weight="fill" aria-hidden />
          Extract tasks
        </button>
      </div>
      <HighlightEditor
        label="Sample meeting note, editable"
        value={text}
        onChange={(v) => {
          setText(v);
          request.current++;
          setResult(null);
          setFailed(false);
        }}
        onSubmit={go}
        result={result}
        className="h-[196px] border-b border-line"
      />
      <div className="min-h-[188px] bg-sunken p-3">
        <AnimatePresence mode="popLayout" initial={false}>
          {result ? (
            <motion.ul key={run} className="grid gap-2 sm:grid-cols-2" exit={{ opacity: 0, transition: { duration: 0.12 } }}>
              {result.actions.slice(0, 4).map((a, i) => (
                <motion.li
                  key={`${run}-${i}`}
                  initial={{ opacity: 0, transform: 'translateY(10px) scale(0.98)' }}
                  animate={{ opacity: 1, transform: 'translateY(0px) scale(1)' }}
                  transition={{ duration: 0.32, delay: 0.08 + i * 0.06, ease: EASE }}
                >
                  <TaskCard title={a.title} assignee={a.owner} due={a.due} priority={a.priority} />
                </motion.li>
              ))}
              {result.actions.length === 0 && (
                <li className="col-span-full py-12 text-center text-[13px] text-muted">No action items yet. Try “Marco will book the venue by Monday.”</li>
              )}
            </motion.ul>
          ) : failed ? (
            <motion.p key="failed" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="py-16 text-center text-[13px] text-muted">
              Extraction is unavailable in this browser.
            </motion.p>
          ) : (
            <motion.p key="idle" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="py-16 text-center text-[13px] text-muted">
              Edit the note, then extract. It runs in this tab.
            </motion.p>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
