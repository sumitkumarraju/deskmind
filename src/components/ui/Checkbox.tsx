import { useState } from 'react';
import { Check } from '@phosphor-icons/react';
import { cn } from '../../lib/cn.ts';

type Props = {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  disabled?: boolean;
  id?: string;
  /** `accent` fills with the accent and plays a short glow pulse each time it becomes checked. */
  tone?: 'ink' | 'accent';
};

/** 16px checkbox with an ink fill when checked and a 44px hit area on coarse pointers. */
export function Checkbox({ checked, onChange, label, disabled, id, tone = 'ink' }: Props) {
  // Count unchecked -> checked flips (click, keyboard or "Select all") so the pulse replays each time,
  // but never on mount.
  const [prev, setPrev] = useState(checked);
  const [pulse, setPulse] = useState(0);
  if (prev !== checked) {
    setPrev(checked);
    if (checked) setPulse((p) => p + 1);
  }
  const accent = tone === 'accent';
  const animate = accent && checked && pulse > 0;

  return (
    <label
      className={cn(
        'relative inline-grid shrink-0 cursor-pointer place-items-center [@media(pointer:coarse)]:p-3',
        disabled && 'pointer-events-none opacity-40',
      )}
    >
      <input
        id={id}
        type="checkbox"
        className="peer sr-only"
        checked={checked}
        disabled={disabled}
        aria-label={label}
        onChange={(e) => onChange(e.currentTarget.checked)}
      />
      <span
        key={accent ? pulse : undefined}
        aria-hidden
        className={cn(
          'relative grid size-4 place-items-center rounded-[4px] border transition-colors duration-150 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--focus)] peer-focus-visible:outline-solid',
          !checked && 'border-line-strong bg-surface',
          checked && !accent && 'border-ink bg-ink',
          checked && accent && 'border-accent-text bg-accent',
          animate && 'tick-pop',
        )}
      >
        {animate && <span className="tick-ring pointer-events-none absolute inset-0 rounded-[4px]" />}
        <Check
          size={12}
          weight="bold"
          className={cn(
            'transition-opacity duration-[120ms] motion-reduce:transition-none',
            accent ? 'text-accent-ink' : 'text-bg',
            checked ? 'opacity-100' : 'opacity-0',
          )}
        />
      </span>
    </label>
  );
}
