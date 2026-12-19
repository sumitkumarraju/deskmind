import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { CalendarBlank, Check, ClockCounterClockwise, Warning } from '@phosphor-icons/react';
import { Checkbox } from '../components/ui/Checkbox.tsx';
import { Combobox } from '../components/ui/Combobox.tsx';
import { Segmented } from '../components/ui/Segmented.tsx';
import { Spotlight } from '../components/ui/Spotlight.tsx';
import { TypeText, type TypeBatch } from '../components/ui/TypeText.tsx';
import type { Priority } from '../engine/types.ts';
import { cn } from '../lib/cn.ts';
import type { PriorMentions } from '../lib/commitments.ts';
import { formatDay, formatDue } from '../lib/format.ts';
import { LOW_CONFIDENCE, type ReviewItem } from '../lib/review.ts';

export type ReviewPatch = Partial<Pick<ReviewItem, 'title' | 'owner' | 'due' | 'priority' | 'include'>>;

// Selected priority is a solid, colour-coded fill (AA text on each): Low blue, Med amber, High accent.
const PRIORITIES = [
  { value: 'low', label: 'Low', tone: { pill: 'bg-prio-low', text: 'text-prio-low-ink' } },
  { value: 'medium', label: 'Med', tone: { pill: 'bg-prio-med', text: 'text-prio-med-ink' } },
  { value: 'high', label: 'High', tone: { pill: 'bg-accent', text: 'text-accent-ink' } },
] as const;

// Same box for the typing title and the real field, so the swap is invisible (D-15 "Editable fields").
// The field is a one-row textarea that grows with its text, so long titles wrap instead of being cut
// mid-word in narrow panels (375 px phones, the 1024 three-column layout). 1px border + 5px padding +
// 20px line keeps the one-line height at 32px, as before.
const TITLE_BOX = 'block min-h-8 w-full min-w-0 rounded-lg border px-2 py-[5px] text-[14px] font-medium leading-5 max-md:text-[16px]';

const FIELD_SIZING = typeof CSS !== 'undefined' && CSS.supports?.('field-sizing', 'content');

type Props = {
  item: ReviewItem;
  index: number;
  members: string[];
  batch: TypeBatch;
  today: string;
  onChange(patch: ReviewPatch): void;
  /** Commitment memory (S-04): earlier mentions of this promise by the same owner. */
  prior?: PriorMentions | null;
  /** Just added to the board: plays the one-shot "sent to board" glow before settling as On board. */
  sent?: boolean;
};

/** Chip copy for a repeated or slipped promise: short label plus the full sentence. */
function priorChip(prior: PriorMentions): { label: string; sentence: string; warn: boolean } {
  const first = formatDay(prior.firstDate);
  const when = first === 'Today' ? 'today' : `on ${first}`;
  const times = prior.count === 1 ? 'once' : `${prior.count} times`;
  if (prior.slipCount >= 2) {
    return { label: `Slipped ${prior.slipCount} times`, sentence: `Promised before (${times}, first ${when}) and slipped ${prior.slipCount} times.`, warn: true };
  }
  if (prior.slipCount === 1) {
    return { label: 'Slipped once', sentence: `Promised before (${times}, first ${when}) and slipped once.`, warn: true };
  }
  return { label: `Mentioned before · ${first}`, sentence: `Mentioned before in an earlier meeting (${times}, first ${when}).`, warn: false };
}

/** One extracted task in the review step (D-04, D-05): editable before it is added to the board. */
export function ReviewCard({ item, index, members, batch, today, onChange, prior, sent = false }: Props) {
  const descId = useId();
  const priorId = useId();
  const chip = prior ? priorChip(prior) : null;
  // Typing state lives in the batch (rAF loop, no React state per frame); re-render once this item finishes.
  const [, setDoneTick] = useState(0);
  const typing = batch.active && !batch.isDone(index);
  const [titleError, setTitleError] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const dateInput = useRef<HTMLInputElement>(null);
  const lastTitle = useRef(item.title);
  const focusAfterTyping = useRef(false);

  useEffect(() => {
    if (!typing) return undefined;
    const bump = () => setDoneTick((t) => t + 1);
    if (batch.isDone(index)) {
      queueMicrotask(bump); // finished between render and subscribe
      return undefined;
    }
    return batch.onItemDone((i) => {
      if (i === index) bump();
    });
  }, [batch, index, typing]);

  useEffect(() => {
    if (typing || !focusAfterTyping.current) return;
    focusAfterTyping.current = false;
    input.current?.focus();
  }, [typing]);

  // Browsers without field-sizing (Firefox) grow the textarea by hand.
  useLayoutEffect(() => {
    const el = input.current;
    if (FIELD_SIZING || !el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [item.title, typing]);

  const pct = Math.round(item.confidence * 100);
  const low = item.confidence < LOW_CONFIDENCE;
  const excluded = !item.include && !item.onBoard;

  function openDatePicker() {
    const el = dateInput.current;
    if (!el) return;
    try {
      el.showPicker();
    } catch {
      el.focus();
    }
  }

  return (
    <Spotlight
      aria-describedby={[low ? descId : '', chip ? priorId : ''].filter(Boolean).join(' ') || undefined}
      data-state={item.onBoard ? undefined : item.include ? 'on' : 'off'}
      data-onboard={item.onBoard ? '' : undefined}
      className={cn(
        'review-card rounded-xl border bg-surface p-3 shadow-card',
        low ? 'border-dashed border-line-strong' : 'border-line',
        item.onBoard && 'opacity-70',
        sent && 'review-sent',
      )}
    >
      {low && (
        <span id={descId} className="sr-only">
          Low confidence. Check the owner, date and wording.
        </span>
      )}
      <div>
        {/* Row 1: include, title, confidence */}
        <div className="flex items-start gap-2">
          <div className="pt-2">
            <Checkbox
              checked={item.include && !item.onBoard}
              disabled={item.onBoard}
              label={`Include “${item.title}”`}
              tone="accent"
              onChange={(include) => onChange({ include })}
            />
          </div>
          <div className="min-w-0 flex-1">
            {typing ? (
              <div
                className={cn(TITLE_BOX, 'cursor-text break-words border-transparent text-ink')}
                onClick={() => {
                  focusAfterTyping.current = true;
                  batch.finishAll();
                }}
              >
                <TypeText batch={batch} index={index} text={item.title} />
              </div>
            ) : (
              <textarea
                ref={input}
                rows={1}
                aria-label="Task title"
                aria-invalid={titleError || undefined}
                value={item.title}
                onKeyDown={(e) => {
                  // A title is one line: Enter adds no line break, as in the old input.
                  if (e.key === 'Enter') e.preventDefault();
                }}
                onFocus={() => {
                  if (item.title.trim()) lastTitle.current = item.title;
                }}
                onChange={(e) => {
                  setTitleError(false);
                  onChange({ title: e.target.value.replace(/\s*\n\s*/g, ' ') });
                }}
                onBlur={() => {
                  if (item.title.trim()) {
                    lastTitle.current = item.title;
                    return;
                  }
                  setTitleError(true);
                  onChange({ title: lastTitle.current });
                }}
                className={cn(
                  TITLE_BOX,
                  excluded ? 'text-muted' : 'text-ink',
                  'resize-none overflow-hidden border-transparent bg-transparent outline-none transition-colors duration-150 [field-sizing:content] hover:border-line-strong focus:border-line-strong',
                )}
              />
            )}
            {titleError && <p className="px-2 pt-1 text-[12px] leading-4 text-danger">A task needs a title.</p>}
            {(low || chip) && (
              <div className="flex flex-wrap items-center gap-2 px-2 pt-1">
                {low && (
                  <p className="flex items-center gap-1 text-[12px] font-medium leading-4 text-ink">
                    <Warning size={14} aria-hidden className="text-accent-text" />
                    Check this
                  </p>
                )}
                {chip && (
                  <span
                    title={chip.sentence}
                    className={cn(
                      'inline-flex items-center gap-1 rounded-full px-2 py-[2px] text-[12px] font-medium leading-4',
                      chip.warn ? 'bg-accent-soft text-accent-text' : 'bg-sunken text-muted',
                    )}
                  >
                    <ClockCounterClockwise size={12} weight="bold" aria-hidden />
                    <span aria-hidden>{chip.label}</span>
                    <span id={priorId} className="sr-only">
                      {chip.sentence}
                    </span>
                  </span>
                )}
              </div>
            )}
            {item.onBoard && (
              <p className="px-2 pt-1">
                <span
                  className={cn(
                    'inline-flex items-center gap-1 rounded-full bg-sunken px-2 py-[2px] text-[12px] font-medium leading-4 text-ink',
                    sent && 'tick-pop',
                  )}
                >
                  <Check size={12} weight="bold" aria-hidden className="text-accent-text" />
                  On board
                </span>
              </p>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2 pt-2">
            <span className="font-mono text-[12px] leading-4 tabular-nums text-muted" aria-hidden>
              {pct}%
            </span>
            <span className="sr-only">Model confidence {pct}%</span>
            <span aria-hidden className="h-[3px] w-6">
              <span className={cn('block h-full rounded-full', low ? 'bg-accent' : 'bg-muted')} style={{ width: `${pct}%` }} />
            </span>
          </div>
        </div>

        {/* Row 2: owner, due, priority. Fades in when the title finishes typing. */}
        <div
          className={cn(
            'mt-2 flex flex-wrap items-start gap-2 pl-6 transition-opacity duration-150',
            typing ? 'opacity-0' : excluded ? 'opacity-[0.85]' : 'opacity-100',
          )}
          aria-hidden={typing || undefined}
        >
          <Combobox compact label="Owner" value={item.owner} options={members} onChange={(owner) => onChange({ owner })} />
          <div className="flex flex-col">
            <button
              type="button"
              onClick={openDatePicker}
              className="press inline-flex h-8 items-center gap-1 rounded-lg border border-line px-2 text-[12px] leading-4 text-ink hover:bg-sunken [@media(pointer:coarse)]:h-11"
            >
              <CalendarBlank size={14} aria-hidden />
              <span className="sr-only">Due date: </span>
              {item.due ? formatDue(item.due, today) : 'No date'}
            </button>
            <input
              ref={dateInput}
              type="date"
              tabIndex={-1}
              aria-label="Due date"
              value={item.due ?? ''}
              onChange={(e) => onChange({ due: e.target.value || null })}
              className="sr-only"
            />
            {item.duePhrase && <span className="pt-1 text-[12px] leading-4 text-muted">from “{item.duePhrase}”</span>}
          </div>
          <Segmented<Priority>
            label="Priority"
            size="sm"
            layoutId={`prio-${item.key}`}
            value={item.priority}
            options={PRIORITIES}
            onChange={(priority) => onChange({ priority })}
          />
        </div>
      </div>
    </Spotlight>
  );
}
