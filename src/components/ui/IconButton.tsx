import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';
import { cn } from '../../lib/cn.ts';

type Props = {
  label: string;
  children: ReactNode;
  tooltip?: boolean;
  ref?: Ref<HTMLButtonElement>;
} & ButtonHTMLAttributes<HTMLButtonElement>;

/** Icon-only button. Always labelled; shows a CSS tooltip after 500 ms of hover on fine pointers. */
export function IconButton({ label, children, tooltip = true, className, type = 'button', ref, ...rest }: Props) {
  return (
    <button
      ref={ref}
      type={type}
      aria-label={label}
      className={cn(
        'press group relative inline-grid size-8 shrink-0 place-items-center rounded-lg text-muted hover:bg-sunken hover:text-ink disabled:pointer-events-none disabled:opacity-40 [@media(pointer:coarse)]:size-11',
        className,
      )}
      {...rest}
    >
      {children}
      {tooltip && (
        <span
          role="tooltip"
          className="hide-coarse pointer-events-none absolute left-1/2 top-full z-[60] mt-2 -translate-x-1/2 whitespace-nowrap rounded-lg bg-ink px-2 py-1 text-[12px] font-normal leading-4 text-bg opacity-0 transition-opacity delay-0 duration-150 group-hover:opacity-100 group-hover:delay-500"
        >
          {label}
        </span>
      )}
    </button>
  );
}
