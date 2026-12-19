// Adapted from https://ui.aceternity.com/components/tabs (animated pill re-authored on motion/react, Deskmind tokens)
import { motion } from 'motion/react';
import { useRef, useState, type KeyboardEvent } from 'react';
import { cn } from '../../lib/cn.ts';

/** `tone` colours the selected pill (fill class) and its label (text class), e.g. colour-coded priority. */
type Option<T extends string> = { value: T; label: string; count?: number; tone?: { pill: string; text: string } };

type Props<T extends string> = {
  label: string;
  value: T;
  options: readonly Option<T>[];
  onChange: (v: T) => void;
  layoutId: string;
  size?: 'sm' | 'md';
  className?: string;
};

const POINTER_TRANSITION = { duration: 0.2, ease: [0.77, 0, 0.175, 1] as const };
const SNAP = { duration: 0 };

/**
 * Radiogroup with a sliding pill. Pointer changes animate; keyboard changes snap (D-14).
 * Roving tabindex, ArrowLeft/ArrowRight (and Up/Down) change the selection.
 */
export function Segmented<T extends string>({ label, value, options, onChange, layoutId, size = 'md', className }: Props<T>) {
  const [viaKeyboard, setViaKeyboard] = useState(false);
  const refs = useRef<Array<HTMLButtonElement | null>>([]);

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const idx = options.findIndex((o) => o.value === value);
    let next = -1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (idx + 1) % options.length;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = (idx - 1 + options.length) % options.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = options.length - 1;
    if (next < 0) return;
    e.preventDefault();
    setViaKeyboard(true);
    onChange(options[next].value);
    refs.current[next]?.focus();
  }

  return (
    <div
      role="radiogroup"
      aria-label={label}
      onKeyDown={onKeyDown}
      className={cn(
        'inline-flex rounded-lg bg-sunken p-[2px] [@media(pointer:coarse)]:h-11',
        size === 'sm' ? 'h-8' : 'h-9',
        className,
      )}
    >
      {options.map((o, i) => {
        const checked = o.value === value;
        return (
          <button
            key={o.value}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={checked}
            tabIndex={checked ? 0 : -1}
            onPointerDown={() => setViaKeyboard(false)}
            onClick={() => {
              if (!checked) onChange(o.value);
            }}
            className={cn(
              'press relative flex h-full flex-1 items-center justify-center gap-1 rounded-[6px] px-3 text-[14px] font-medium leading-5 transition-colors duration-150',
              checked ? (o.tone?.text ?? 'text-ink') : 'text-muted hover:text-ink',
            )}
          >
            {checked && (
              <motion.span
                layoutId={layoutId}
                aria-hidden
                transition={viaKeyboard ? SNAP : POINTER_TRANSITION}
                className={cn('absolute inset-0 rounded-[6px] shadow-card', o.tone?.pill ?? 'bg-surface')}
              />
            )}
            <span className="relative whitespace-nowrap">{o.label}</span>
            {o.count !== undefined && <span className={cn('relative font-mono text-[12px] tabular-nums', checked && o.tone ? 'opacity-80' : 'text-muted')}>{o.count}</span>}
          </button>
        );
      })}
    </div>
  );
}
