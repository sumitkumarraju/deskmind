import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { CaretLeft, CaretRight } from '@phosphor-icons/react';
import { addDays, formatIso, lastDayOfMonth, parseIsoDate, todayIso, weekday, type Ymd } from '../../engine/dates.ts';
import { cn } from '../../lib/cn.ts';
import { placePopover } from '../../lib/place.ts';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

type Props = {
  /** Accessible name; the button reads "Due date: 24 Dec". */
  label: string;
  value: string | null;
  onChange(v: string | null): void;
  /** What the button shows. */
  children: ReactNode;
  className?: string;
  id?: string;
};

function addMonths(d: Ymd, n: number): Ymd {
  const i = d.y * 12 + d.m - 1 + n;
  const y = Math.floor(i / 12);
  const m = (i % 12) + 1;
  return { y, m, d: Math.min(d.d, lastDayOfMonth(y, m)) };
}

/**
 * Date button with our own calendar. The browser's date popup is placed by the browser and can open
 * past the edge of the screen; this one is a native popover (above dialogs, closes on Esc or an
 * outside press) that is always placed inside the window.
 */
export function DateField({ label, value, onChange, children, className, id }: Props) {
  const uid = useId();
  const popId = `${uid}-calendar`;
  const button = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const today = todayIso();
  const start = () => parseIsoDate(value ?? '') ?? parseIsoDate(today)!;
  /** The day the keyboard is on; its month is the one shown. */
  const [cursor, setCursor] = useState<Ymd>(start);
  const focusDay = useRef(false);

  useEffect(() => {
    const el = pop.current;
    if (!open || !el) return;
    const place = () => {
      if (!button.current) return;
      const at = placePopover(button.current.getBoundingClientRect(), el.offsetWidth, el.offsetHeight, document.documentElement.clientWidth, window.innerHeight);
      el.style.left = `${at.left}px`;
      el.style.top = `${at.top}px`;
      el.style.visibility = 'visible';
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
      el.style.visibility = 'hidden';
    };
  }, [open]);

  useEffect(() => {
    if (!open || !focusDay.current) return;
    focusDay.current = false;
    pop.current?.querySelector<HTMLElement>('[data-day][tabindex="0"]')?.focus({ preventScroll: true });
  }, [open, cursor]);

  function pick(iso: string | null) {
    pop.current?.hidePopover();
    button.current?.focus();
    if (iso !== value) onChange(iso);
  }

  function onKeyDown(e: KeyboardEvent) {
    // The card or drawer behind has its own shortcuts.
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      pop.current?.hidePopover();
      button.current?.focus();
      return;
    }
    if (!(e.target as HTMLElement).hasAttribute('data-day')) return;
    const w = weekday(cursor);
    const next =
      e.key === 'ArrowLeft' ? addDays(cursor, -1)
      : e.key === 'ArrowRight' ? addDays(cursor, 1)
      : e.key === 'ArrowUp' ? addDays(cursor, -7)
      : e.key === 'ArrowDown' ? addDays(cursor, 7)
      : e.key === 'Home' ? addDays(cursor, -w)
      : e.key === 'End' ? addDays(cursor, 6 - w)
      : e.key === 'PageUp' ? addMonths(cursor, -1)
      : e.key === 'PageDown' ? addMonths(cursor, 1)
      : null;
    if (!next) return;
    e.preventDefault();
    focusDay.current = true;
    setCursor(next);
  }

  const first = { ...cursor, d: 1 };
  const cells = Array.from({ length: 42 }, (_, i) => addDays(first, i - weekday(first)));
  const cursorIso = formatIso(cursor);
  const nav = 'press grid size-8 place-items-center rounded-lg text-muted hover:bg-sunken hover:text-ink [@media(pointer:coarse)]:size-10';
  const quick = 'press h-8 rounded-lg px-2.5 text-[12px] font-medium leading-4 text-ink hover:bg-sunken [@media(pointer:coarse)]:h-10';

  return (
    <>
      <button ref={button} type="button" id={id} popoverTarget={popId} aria-haspopup="dialog" aria-expanded={open} className={className}>
        <span className="sr-only">{label}: </span>
        {children}
      </button>
      <div
        ref={pop}
        id={popId}
        popover="auto"
        role="dialog"
        aria-label={label}
        style={{ visibility: 'hidden' }}
        onKeyDown={onKeyDown}
        onToggle={(e) => {
          const shown = e.newState === 'open';
          if (shown) {
            focusDay.current = true;
            setCursor(start());
          }
          setOpen(shown);
        }}
        className="fixed inset-auto m-0 w-[272px] max-w-[calc(100vw-16px)] max-h-[calc(100dvh-16px)] cursor-default overflow-auto rounded-2xl border border-line bg-surface p-3 text-ink shadow-popover [@media(pointer:coarse)]:w-[312px]"
      >
        <div className="mb-2 flex items-center justify-between">
          <button type="button" aria-label="Previous month" className={nav} onClick={() => setCursor(addMonths(cursor, -1))}>
            <CaretLeft size={14} weight="bold" aria-hidden />
          </button>
          <p aria-live="polite" className="text-[14px] font-medium leading-5">
            {MONTHS[cursor.m - 1]} {cursor.y}
          </p>
          <button type="button" aria-label="Next month" className={nav} onClick={() => setCursor(addMonths(cursor, 1))}>
            <CaretRight size={14} weight="bold" aria-hidden />
          </button>
        </div>
        <div aria-hidden className="grid grid-cols-7 text-center text-[11px] leading-6 text-muted">
          {DAYS.map((d) => (
            <span key={d}>{d.slice(0, 2)}</span>
          ))}
        </div>
        <div className="grid grid-cols-7">
          {cells.map((c) => {
            const iso = formatIso(c);
            const chosen = iso === value;
            return (
              <button
                key={iso}
                type="button"
                data-day={iso}
                tabIndex={iso === cursorIso ? 0 : -1}
                aria-label={`${DAYS[weekday(c)]} ${c.d} ${MONTHS[c.m - 1]} ${c.y}`}
                aria-pressed={chosen}
                aria-current={iso === today ? 'date' : undefined}
                onClick={() => pick(iso)}
                className={cn(
                  'press mx-auto grid size-8 place-items-center rounded-full text-[13px] tabular-nums leading-4 [@media(pointer:coarse)]:size-10',
                  chosen ? 'bg-accent font-medium text-accent-ink' : 'hover:bg-sunken',
                  !chosen && c.m !== cursor.m && 'text-muted',
                  !chosen && iso === today && 'font-semibold text-accent-text',
                )}
              >
                {c.d}
              </button>
            );
          })}
        </div>
        <div className="mt-2 flex items-center justify-between border-t border-line pt-2">
          <button type="button" className={quick} onClick={() => pick(today)}>
            Today
          </button>
          <button type="button" className={quick} onClick={() => pick(formatIso(addDays(parseIsoDate(today)!, 1)))}>
            Tomorrow
          </button>
          <button type="button" className={quick} onClick={() => pick(null)}>
            No date
          </button>
        </div>
      </div>
    </>
  );
}
