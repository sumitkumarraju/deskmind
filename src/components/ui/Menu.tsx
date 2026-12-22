import { createContext, use, useEffect, useRef, useState, type KeyboardEvent, type ReactNode, type Ref } from 'react';
import { cn } from '../../lib/cn.ts';

type TriggerProps = {
  ref: Ref<HTMLButtonElement>;
  'aria-haspopup': 'menu';
  'aria-expanded': boolean;
  onClick(): void;
};

const CloseMenu = createContext<() => void>(() => {});

type Props = {
  label: string;
  trigger(props: TriggerProps): ReactNode;
  children: ReactNode;
  className?: string;
  /** Position and width of the panel, e.g. `right-0 top-full mt-1`. */
  panelClassName?: string;
};

/**
 * Small popup menu. Focus moves to the checked (or first) item on open, arrows / Home / End move,
 * Esc closes and returns focus, Tab and an outside press close.
 */
export function Menu({ label, trigger, children, className, panelClassName }: Props) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  const items = () => Array.from(root.current?.querySelectorAll<HTMLElement>('[data-menu-item]') ?? []);

  useEffect(() => {
    if (!open) return undefined;
    const all = items();
    (all.find((el) => el.getAttribute('aria-checked') === 'true') ?? all[0])?.focus();
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open]);

  function onKeyDown(e: KeyboardEvent) {
    if (!open) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      button.current?.focus();
      return;
    }
    if (e.key === 'Tab') {
      setOpen(false);
      return;
    }
    const all = items();
    const i = all.indexOf(document.activeElement as HTMLElement);
    const n = all.length;
    const next = e.key === 'ArrowDown' ? (i + 1) % n : e.key === 'ArrowUp' ? (i - 1 + n) % n : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : -1;
    if (next < 0 || !n) return;
    e.preventDefault();
    all[next].focus();
  }

  // Choosing an item returns focus to the trigger first, so a dialog it opens restores focus there.
  const close = () => {
    setOpen(false);
    button.current?.focus();
  };

  return (
    <div ref={root} className={cn('relative', className)} onKeyDown={onKeyDown}>
      {trigger({ ref: button, 'aria-haspopup': 'menu', 'aria-expanded': open, onClick: () => setOpen((o) => !o) })}
      {open && (
        <div role="menu" aria-label={label} className={cn('absolute z-50 min-w-48 rounded-xl border border-line bg-surface p-1 shadow-popover', panelClassName)}>
          <CloseMenu value={close}>{children}</CloseMenu>
        </div>
      )}
    </div>
  );
}

type ItemProps = {
  icon?: ReactNode;
  children: ReactNode;
  onSelect(): void;
  /** Set for single-choice menus (a radio item). */
  checked?: boolean;
  danger?: boolean;
  trailing?: ReactNode;
};

export function MenuItem({ icon, children, onSelect, checked, danger, trailing }: ItemProps) {
  const close = use(CloseMenu);
  return (
    <button
      type="button"
      data-menu-item
      role={checked === undefined ? 'menuitem' : 'menuitemradio'}
      aria-checked={checked}
      tabIndex={-1}
      onClick={() => {
        close();
        onSelect();
      }}
      className={cn(
        'press flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-[14px] leading-5 [@media(pointer:coarse)]:h-11',
        danger ? 'text-danger hover:bg-danger-soft' : 'text-ink hover:bg-sunken',
        checked && 'bg-sunken',
      )}
    >
      {icon}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {trailing}
    </button>
  );
}
