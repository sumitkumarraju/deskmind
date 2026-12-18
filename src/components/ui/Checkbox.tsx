import { Check } from '@phosphor-icons/react';
import { cn } from '../../lib/cn.ts';

type Props = {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  disabled?: boolean;
  id?: string;
};

/** 16px checkbox with an ink fill when checked and a 44px hit area on coarse pointers. */
export function Checkbox({ checked, onChange, label, disabled, id }: Props) {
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
        aria-hidden
        className={cn(
          'grid size-4 place-items-center rounded-[4px] border transition-colors duration-150 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--focus)] peer-focus-visible:outline-solid',
          checked ? 'border-ink bg-ink' : 'border-line-strong bg-surface',
        )}
      >
        {checked && <Check size={12} weight="bold" className="text-bg" />}
      </span>
    </label>
  );
}
