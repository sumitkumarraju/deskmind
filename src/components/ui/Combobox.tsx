import { useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Avatar } from '../TaskCard.tsx';
import { cn } from '../../lib/cn.ts';

type Props = {
  label: string;
  value: string | null;
  options: readonly string[];
  onChange: (v: string | null) => void;
  id?: string;
  compact?: boolean;
  /** `owner` (default): roster names + free text + Unassigned. `option`: pick from `options` only, input clears after a pick. */
  kind?: 'owner' | 'option';
  placeholder?: string;
};

type Option = { key: string; kind: 'name' | 'free' | 'none'; value: string | null; text: string };

const MAX_NAME = 40;

/**
 * Owner picker (D-04). ARIA 1.2 combobox with a listbox: roster names, then a
 * "Use “text”" free-text option, then "Unassigned". Arrow keys move, Enter picks, Esc reverts.
 */
export function Combobox({ label, value, options, onChange, id, compact, kind = 'owner', placeholder }: Props) {
  const owner = kind === 'owner';
  const autoId = useId();
  const inputId = id ?? `${autoId}-input`;
  const listId = `${autoId}-list`;
  const errorId = `${autoId}-error`;
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(value ?? '');
  const [dirty, setDirty] = useState(false);
  const [active, setActive] = useState(0);

  const trimmed = text.trim();
  const tooLong = owner && trimmed.length > MAX_NAME;

  const items = useMemo<Option[]>(() => {
    const q = dirty ? trimmed.toLowerCase() : '';
    const names = options.filter((n) => !q || n.toLowerCase().includes(q));
    const list: Option[] = names.map((n) => ({ key: `n:${n}`, kind: 'name', value: n, text: n }));
    if (!owner) return list;
    const exact = options.some((n) => n.toLowerCase() === trimmed.toLowerCase());
    if (dirty && trimmed && !exact) list.push({ key: 'free', kind: 'free', value: trimmed, text: `Use “${trimmed}”` });
    list.push({ key: 'none', kind: 'none', value: null, text: 'Unassigned' });
    return list;
  }, [options, trimmed, dirty, owner]);

  const activeIndex = Math.max(0, Math.min(active, items.length - 1));
  const showList = open && items.length > 0;
  const optionId = (i: number) => `${autoId}-opt-${i}`;

  function revert() {
    setText(value ?? '');
    setDirty(false);
    setOpen(false);
  }

  function pick(o: Option) {
    if (o.kind === 'free' && o.text.length > 0 && (o.value ?? '').length > MAX_NAME) return;
    onChange(o.value);
    setText(owner ? (o.value ?? '') : '');
    setDirty(false);
    setOpen(false);
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        setActive(0);
        return;
      }
      const step = e.key === 'ArrowDown' ? 1 : -1;
      setActive((activeIndex + step + items.length) % items.length);
    } else if (e.key === 'Enter') {
      if (!showList) return;
      e.preventDefault();
      const o = items[activeIndex];
      if (o) pick(o);
    } else if (e.key === 'Escape') {
      if (!open && !dirty) return;
      e.preventDefault();
      e.stopPropagation();
      revert();
    }
  }

  return (
    <div className="relative">
      <label htmlFor={inputId} className={compact ? 'sr-only' : 'mb-1 block text-[12px] font-medium leading-4 text-muted'}>
        {label}
      </label>
      <input
        ref={inputRef}
        id={inputId}
        role="combobox"
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={showList ? optionId(activeIndex) : undefined}
        aria-invalid={tooLong || undefined}
        aria-describedby={tooLong ? errorId : undefined}
        autoComplete="off"
        spellCheck={false}
        value={text}
        placeholder={placeholder ?? (owner ? 'Unassigned' : undefined)}
        onChange={(e) => {
          setText(e.currentTarget.value);
          setDirty(true);
          setOpen(true);
          setActive(0);
        }}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onBlur={() => {
          if (open || dirty) revert();
        }}
        onKeyDown={onKeyDown}
        className={cn(
          'w-full border bg-surface text-ink placeholder:text-muted focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 max-md:text-[16px]',
          tooLong ? 'border-danger' : 'border-line-strong',
          compact ? 'h-8 rounded-lg px-2 text-[12px] leading-4 [@media(pointer:coarse)]:h-11' : 'h-9 rounded-lg px-3 text-[14px] leading-5',
        )}
      />
      {tooLong && (
        <p id={errorId} className="mt-1 text-[12px] leading-4 text-danger">
          Keep names under 40 characters.
        </p>
      )}
      <ul
        id={listId}
        role="listbox"
        aria-label={label}
        hidden={!showList}
        className="absolute inset-x-0 top-full z-50 mt-1 max-h-60 min-w-[200px] overflow-auto rounded-xl border border-line bg-surface p-1 shadow-popover"
      >
        {items.map((o, i) => (
          <li
            key={o.key}
            id={optionId(i)}
            role="option"
            aria-selected={i === activeIndex}
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => pick(o)}
            onPointerMove={() => i !== activeIndex && setActive(i)}
            className={cn(
              'flex h-9 cursor-pointer items-center gap-2 rounded-lg px-2 text-[14px] leading-5 [@media(pointer:coarse)]:h-11',
              i === activeIndex ? 'bg-sunken text-ink' : 'text-ink',
              o.kind !== 'name' && 'text-muted',
            )}
          >
            {o.kind === 'name' && owner && <Avatar name={o.text} />}
            <span className="truncate">{o.text}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
