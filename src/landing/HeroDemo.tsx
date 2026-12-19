// L-04 "Try it": pick a sample or paste your own meeting; the real engine extracts in this tab.
// Input is rendered only as text (textarea value and React text nodes), capped at 20,000 chars.
import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useInView, useReducedMotion } from 'motion/react';
import { Lightning } from '@phosphor-icons/react';
import { extract } from '../engine/client.ts';
import type { Action } from '../engine/types.ts';
import { TODAY } from './demoData.ts';
import { TypedCard } from './TypedCard.tsx';

const MAX = 20000;
const EASE = [0.23, 1, 0.32, 1] as const;

const SAMPLES = [
  {
    name: 'Standup',
    roster: ['Leo', 'Nina', 'Sam'],
    text: `Daily standup, Tuesday.
Leo: I finished the search filters yesterday.
Leo: Today I will review Nina's pull request.
Nina: I'll write the migration guide by Thursday.
Sam: I will look into the flaky deploy pipeline this afternoon.
Nina: Sam, please update the status page before the release on Friday.`,
  },
  {
    name: 'Sales call',
    roster: ['Jordan', 'Ava'],
    text: `Sales call with Northwind.
They want a pilot for 20 seats starting next month.
Jordan will send the pilot agreement by Wednesday.
Ava: I'll set up their sandbox workspace tomorrow.
Jordan will share our SOC 2 summary with their security team by Friday.
We agreed to a 30 day trial.`,
  },
  {
    name: 'Design review',
    roster: ['Kai', 'Rosa'],
    text: `Design review, mobile checkout.
We decided to drop the guest checkout step.
Kai will redo the payment screen mockups by Monday.
Rosa: I'll test the new flow with five customers next week.
Kai, can you export the icon set for the developers by Friday?
Rosa will write up the findings in the team doc.`,
  },
] as const;

type Outcome = { actions: Action[]; ms: number; run: number };

/** `className` lets the landing page share one min-height with the Deferred placeholder. */
export function HeroDemo({ className = '' }: { className?: string }) {
  const ref = useRef<HTMLElement>(null);
  const inView = useInView(ref, { once: true, amount: 0.4 });
  const reduce = useReducedMotion() ?? false;
  const [sample, setSample] = useState(0);
  const [text, setText] = useState('');
  const [typing, setTyping] = useState(false);
  const [out, setOut] = useState<Outcome | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const request = useRef(0);
  const typeRaf = useRef(0);
  const runs = useRef(0);

  async function run(input: string, roster: readonly string[]) {
    const id = ++request.current;
    setBusy(true);
    const t0 = performance.now();
    try {
      const r = await extract(input.slice(0, MAX), { roster, meetingDate: TODAY });
      if (id !== request.current) return;
      setFailed(false);
      setOut({ actions: r.actions, ms: Math.max(1, Math.round(performance.now() - t0)), run: ++runs.current });
    } catch {
      if (id !== request.current) return;
      setOut(null);
      setFailed(true);
    } finally {
      if (id === request.current) setBusy(false);
    }
  }

  /** Types the sample into the textarea (about 1.2 s), then extracts it. */
  function pick(i: number) {
    cancelAnimationFrame(typeRaf.current);
    request.current++;
    setSample(i);
    setOut(null);
    setFailed(false);
    const s = SAMPLES[i];
    if (reduce) {
      setText(s.text);
      void run(s.text, s.roster);
      return;
    }
    setTyping(true);
    const t0 = performance.now();
    const step = (now: number) => {
      const n = Math.min(s.text.length, Math.floor(((now - t0) / 1200) * s.text.length));
      setText(s.text.slice(0, n));
      if (n < s.text.length) typeRaf.current = requestAnimationFrame(step);
      else {
        setTyping(false);
        void run(s.text, s.roster);
      }
    };
    typeRaf.current = requestAnimationFrame(step);
  }

  // Autoplay the first sample once, the first time the section is seen.
  const pickRef = useRef(pick);
  useEffect(() => {
    pickRef.current = pick;
  });
  useEffect(() => {
    if (!inView) return;
    const t = setTimeout(() => pickRef.current(0), 300);
    return () => clearTimeout(t);
  }, [inView]);

  useEffect(() => () => cancelAnimationFrame(typeRaf.current), []);

  function go() {
    if (!text.trim() || typing) return;
    void run(text, SAMPLES[sample].roster);
  }

  return (
    <section ref={ref} id="try" aria-labelledby="try-title" className={`mx-auto max-w-7xl px-4 py-24 md:px-8 md:py-32 ${className}`}>
      <p className="font-mono text-[12px] uppercase tracking-[0.16em] text-muted">Live demo</p>
      <h2 id="try-title" className="mt-3 text-4xl font-semibold leading-[1.05] tracking-[-0.03em] md:text-5xl">
        Try it on your own meeting.
      </h2>
      <p className="mt-4 max-w-[52ch] text-[17px] leading-relaxed text-muted">Pick a sample or paste notes. Extraction runs in this tab, nothing is sent anywhere.</p>

      <div className="mt-10 grid gap-4 lg:grid-cols-2">
        <div className="flex flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
          <div className="flex flex-wrap items-center gap-2 border-b border-line p-3" role="group" aria-label="Sample meetings">
            {SAMPLES.map((s, i) => (
              <button
                key={s.name}
                type="button"
                onClick={() => pick(i)}
                aria-pressed={sample === i}
                className={`press min-h-11 rounded-full px-4 text-[14px] font-medium transition-colors ${sample === i ? 'bg-ink text-bg' : 'bg-sunken text-ink hover:bg-line'}`}
              >
                {s.name}
              </button>
            ))}
          </div>
          <label htmlFor="try-input" className="sr-only">
            Meeting notes or transcript
          </label>
          <textarea
            id="try-input"
            value={text}
            maxLength={MAX}
            onChange={(e) => {
              cancelAnimationFrame(typeRaf.current);
              setTyping(false);
              request.current++;
              setText(e.target.value.slice(0, MAX));
              setOut(null);
              setFailed(false);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                go();
              }
            }}
            spellCheck={false}
            placeholder="Paste a transcript or type notes, for example: Marco will book the venue by Monday."
            className="min-h-[260px] flex-1 resize-none bg-transparent p-4 font-mono text-[14px] leading-6 text-ink placeholder:text-muted focus-visible:outline-offset-[-2px]"
          />
          <div className="flex items-center justify-between gap-3 border-t border-line p-3">
            <span className="font-mono text-[12px] tabular-nums text-muted">
              {text.length.toLocaleString()} / {MAX.toLocaleString()}
            </span>
            <button
              type="button"
              onClick={go}
              disabled={!text.trim() || typing}
              className="press inline-flex min-h-11 items-center gap-2 rounded-full bg-accent px-5 text-[14px] font-medium text-accent-ink hover:brightness-105 disabled:opacity-50"
            >
              <Lightning size={16} weight="fill" aria-hidden />
              Extract
              <span className="hidden font-mono text-[12px] opacity-80 sm:inline">Ctrl Enter</span>
            </button>
          </div>
        </div>

        {/* Sized for the autoplayed first sample's task list, so it fills in without pushing the page down. */}
        <div className="flex min-h-[464px] flex-col rounded-2xl border border-line bg-sunken p-4 min-[365px]:min-h-[444px] min-[405px]:min-h-[424px]">
          <p className="min-h-6 text-[14px] text-muted" role="status">
            {failed
              ? 'Extraction is unavailable in this browser.'
              : out
                ? `${out.actions.length} ${out.actions.length === 1 ? 'task' : 'tasks'} in ${out.ms} ms, on this device`
                : busy
                  ? 'Extracting...'
                  : typing
                    ? 'Reading the meeting...'
                    : ''}
          </p>
          <AnimatePresence mode="popLayout" initial={false}>
            {out && (
              <motion.ul key={out.run} className="mt-3 grid gap-2" exit={{ opacity: 0, transition: { duration: 0.12 } }}>
                {out.actions.map((a, i) => (
                  <motion.li
                    key={`${out.run}-${i}`}
                    initial={{ opacity: 0, transform: 'translateY(10px)' }}
                    animate={{ opacity: 1, transform: 'translateY(0px)' }}
                    transition={{ duration: 0.32, delay: i * 0.06, ease: EASE }}
                  >
                    <TypedCard title={a.title} owner={a.owner} due={a.due} priority={a.priority} confidence={a.confidence} flag />
                  </motion.li>
                ))}
                {out.actions.length === 0 && (
                  <li className="py-12 text-center text-[14px] text-muted">No action items found. Try "Marco will book the venue by Monday."</li>
                )}
              </motion.ul>
            )}
          </AnimatePresence>
        </div>
      </div>
    </section>
  );
}
