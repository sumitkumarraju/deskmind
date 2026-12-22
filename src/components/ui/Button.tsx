import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';
import { cn } from '../../lib/cn.ts';
import { Kbd } from './Kbd.tsx';

export type ButtonVariant = 'primary' | 'accent' | 'ink' | 'secondary' | 'ghost' | 'danger' | 'danger-ghost';
export type ButtonSize = 'sm' | 'md' | 'lg';

type Props = {
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: ReactNode;
  kbd?: string;
  ref?: Ref<HTMLButtonElement>;
} & ButtonHTMLAttributes<HTMLButtonElement>;

const VARIANT: Record<ButtonVariant, string> = {
  primary: 'bg-accent text-accent-ink hover:brightness-105',
  /** The one primary action on a screen: a liquid glass capsule in the accent hue (index.css). */
  accent: 'accent-glass',
  ink: 'bg-ink text-bg hover:opacity-90',
  secondary: 'bg-surface border border-line-strong text-ink hover:bg-sunken',
  ghost: 'text-muted hover:bg-sunken hover:text-ink',
  danger: 'bg-danger-fill text-white',
  'danger-ghost': 'text-danger hover:bg-danger-soft',
};

const SIZE: Record<ButtonSize, string> = {
  sm: 'h-8 px-3',
  md: 'h-9 px-3',
  lg: 'h-11 px-4',
};

export function Button({ variant = 'secondary', size = 'md', icon, kbd, className, children, type = 'button', ref, ...rest }: Props) {
  return (
    <button
      ref={ref}
      type={type}
      className={cn(
        'press inline-flex select-none items-center justify-center gap-2 rounded-lg text-[14px] font-medium leading-5 disabled:pointer-events-none disabled:opacity-40',
        variant === 'accent' ? SIZE[size].replace(/px-\d/, 'px-5') : SIZE[size],
        VARIANT[variant],
        className,
      )}
      {...rest}
    >
      {icon}
      {children}
      {kbd && <Kbd keys={kbd} />}
    </button>
  );
}
