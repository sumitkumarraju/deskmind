import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { CalendarBlank, CaretDown, Check, ClockCounterClockwise, UserCircleDashed, Warning } from '@phosphor-icons/react';
import { Checkbox } from '../components/ui/Checkbox.tsx';
import { Combobox } from '../components/ui/Combobox.tsx';
import { Segmented } from '../components/ui/Segmented.tsx';
import { IconButton } from '../components/ui/IconButton.tsx';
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

// The title field is a one-row textarea that grows with its text, so long titles wrap instead of being cut
// mid-word in narrow panels (375 px phones).
const TITLE_BOX = '-ml-2 block min-h-8 w-[calc(100%+8px)] min-w-0 rounded-lg border px-2 py-[5px] text-[14px] font-medium leading-5 max-md:text-[16px]';

const CHIP_LABEL: Record<Priority, string> = { low: 'Low', medium: 'Med', high: 'High' };
const CHIP_TONE = Object.fromEntries(PRIORITIES.map((p) => [p.value, cn(p.tone.pill, p.tone.text)])) as Record<Priority, string>;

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
  /** Expanded to edit its title, owner, date and priority. */
  open: boolean;
  onToggle(): void;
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
export function ReviewCard({ item, index, members, batch, today, onChange, prior, sent = false, open, onToggle }: Props) {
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
  const toggle = useRef<HTMLButtonElement>(null);
  const focusTitle = useRef(false);
  const fieldsId = useId();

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

  // A click on the title opens the card ready to edit it.
  useEffect(() => {
    if (!open || !focusTitle.current) return;
    focusTitle.current = false;
    input.current?.focus();
  }, [open]);

  // Browsers without field-sizing (Firefox) grow the textarea by hand.
  useLayoutEffect(() => {
    const el = input.current;
    if (FIELD_SIZING || !el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [item.title, open]);

  const pct = Math.round(item.confidence * 100);
  const low = item.confidence < LOW_CONFIDENCE;

  function openDatePicker() {
    const el = dateInput.current;
    if (!el) return;
    try {
      el.showPicker();
    } catch {
      el.focus();
    }
  }

  // Clicking anywhere on the card expands it; its own controls keep their clicks. Keyboard and
  // screen-reader users have the Edit button.
  function onCardClick(e: MouseEvent<HTMLDivElement>) {
    const t = e.target as HTMLElement;
    if (t.closest('button, input, textarea, label, a, [role="listbox"], [data-fields]')) return;
    if (window.getSelection()?.toString()) return;
    if (!open && t.closest('[data-title]')) focusTitle.current = true;
    onToggle();
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key !== 'Escape' || !open || e.defaultPrevented) return;
    e.stopPropagation();
    toggle.current?.focus();
    onToggle();
  }

  return (
    <div
      role="group"
      aria-label={item.title}
      aria-describedby={[low ? descId : '', chip ? priorId : ''].filter(Boolean).join(' ') || undefined}
      data-state={item.onBoard ? undefined : item.include ? 'on' : 'off'}
      data-onboard={item.onBoard ? '' : undefined}
      onClick={onCardClick}
      onKeyDown={onKeyDown}
      className={cn('review-card cursor-pointer rounded-xl border px-3 py-2.5', low ? 'border-dashed border-line-strong' : 'border-line', sent && 'review-sent')}
    >
      {low && (
        <span id={descId} className="sr-only">
          Low confidence. Check the owner, date and wording.
        </span>
      )}
      <div className="flex items-start gap-3">
        <div className="flex h-5 items-center [@media(pointer:coarse)]:-m-3 [@media(pointer:coarse)]:h-11">
          <Checkbox
            checked={item.include && !item.onBoard}
            disabled={item.onBoard}
            label={`Include “${item.title}”`}
            tone="accent"
            onChange={(include) => onChange({ include })}
          />
        </div>
        <div className="min-w-0 flex-1">
          {open && !typing ? (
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
                'resize-none overflow-hidden border-line-strong bg-surface text-ink outline-none [field-sizing:content] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--focus)]',
              )}
            />
          ) : (
            <p data-title className={cn('break-words text-[14px] font-medium leading-5', item.include && !item.onBoard ? 'text-ink' : 'text-muted')}>
              {typing ? <TypeText batch={batch} index={index} text={item.title} /> : item.title}
            </p>
          )}
          {titleError && <p className="pt-1 text-[12px] leading-4 text-danger">A task needs a title.</p>}

          {/* The quiet line: owner, date, priority, then anything that needs attention. Fades in after the title types. */}
          <div
            className={cn(
              'mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12px] leading-4 text-muted transition-opacity duration-150',
              typing && 'opacity-0',
            )}
            aria-hidden={typing || undefined}
          >
            {!open &&
              (item.owner ? (
                <span>
                  <span className="sr-only">Owner: </span>
                  {item.owner}
                </span>
              ) : (
                <span className={cn('inline-flex items-center gap-1', !item.onBoard && 'font-medium text-accent-text')}>
                  <UserCircleDashed size={14} aria-hidden />
                  No owner
                </span>
              ))}
            {!open && item.due && (
              <span className="tabular-nums">
                <span className="sr-only">Due </span>
                {formatDue(item.due, today)}
              </span>
            )}
            {!open && (
              <span className={cn('rounded-full px-2 py-px font-medium', item.onBoard ? 'bg-sunken text-muted' : CHIP_TONE[item.priority])}>
                {CHIP_LABEL[item.priority]}
                <span className="sr-only"> priority</span>
              </span>
            )}
            {low && (
              <span className="inline-flex items-center gap-1 font-medium text-ink">
                <Warning size={14} aria-hidden className="text-accent-text" />
                Check this · {pct}%
              </span>
            )}
            {chip && (
              <span title={chip.sentence} className={cn('inline-flex items-center gap-1', chip.warn && 'text-accent-text')}>
                <ClockCounterClockwise size={12} weight="bold" aria-hidden />
                <span aria-hidden>{chip.label}</span>
                <span id={priorId} className="sr-only">
                  {chip.sentence}
                </span>
              </span>
            )}
            {item.onBoard && (
              <span className={cn('inline-flex items-center gap-1 font-medium text-ink', sent && 'tick-pop')}>
                <Check size={12} weight="bold" aria-hidden />
                On board
              </span>
            )}
          </div>
        </div>
        <IconButton
          ref={toggle}
          label={`${open ? 'Close' : 'Edit'} task “${item.title}”`}
          tooltip={false}
          aria-expanded={open}
          aria-controls={fieldsId}
          onClick={onToggle}
          className="-my-1 -mr-1.5 size-7 hover:bg-ink/5"
        >
          <CaretDown size={14} aria-hidden className={cn('motion-safe:transition-transform', open && 'rotate-180')} />
        </IconButton>
      </div>

      {open && !typing && (
        <div id={fieldsId} data-fields className="cursor-default pb-1 pl-7 pt-2">
          <div className="flex flex-wrap items-start gap-2">
            <div className="min-w-32 flex-1">
              <Combobox compact label="Owner" value={item.owner} options={members} onChange={(owner) => onChange({ owner })} />
            </div>
            <div>
              <button
                type="button"
                onClick={openDatePicker}
                className="press inline-flex h-8 items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-2.5 text-[12px] leading-4 text-ink hover:bg-sunken [@media(pointer:coarse)]:h-11"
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
            </div>
          </div>
          <Segmented<Priority>
            label="Priority"
            size="sm"
            layoutId={`prio-${item.key}`}
            value={item.priority}
            options={PRIORITIES}
            onChange={(priority) => onChange({ priority })}
            className="mt-2 flex w-full"
          />
          <p className="mt-2 text-[12px] leading-4 text-muted">
            {item.duePhrase && <>Date from “{item.duePhrase}” · </>}
            <span className="tabular-nums">{pct}%</span> model confidence
          </p>
        </div>
      )}
    </div>
  );
}
