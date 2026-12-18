// Adapted from https://ui.aceternity.com/components/card-spotlight (gradient only:
// a CSS radial tint on ::before following the pointer, nothing else).
import { useEffect, useRef, useState, type HTMLAttributes, type PointerEvent, type ReactNode, type Ref } from 'react';
import { cn } from '../../lib/cn.ts';

type Props = { children: ReactNode; className?: string; disabled?: boolean; ref?: Ref<HTMLDivElement> } & HTMLAttributes<HTMLDivElement>;

const FINE_HOVER = '(hover: hover) and (pointer: fine)';

export function Spotlight({ children, className, disabled, onPointerMove, ...rest }: Props) {
  const raf = useRef(0);
  const [fine] = useState(() => typeof window !== 'undefined' && window.matchMedia(FINE_HOVER).matches);

  useEffect(() => () => cancelAnimationFrame(raf.current), []);

  function handleMove(e: PointerEvent<HTMLDivElement>) {
    onPointerMove?.(e);
    if (disabled || raf.current) return;
    const el = e.currentTarget;
    const { clientX, clientY } = e;
    raf.current = requestAnimationFrame(() => {
      raf.current = 0;
      const r = el.getBoundingClientRect();
      el.style.setProperty('--x', `${clientX - r.left}px`);
      el.style.setProperty('--y', `${clientY - r.top}px`);
    });
  }

  return (
    <div
      {...rest}
      data-spotlight-off={disabled ? '' : undefined}
      onPointerMove={fine ? handleMove : onPointerMove}
      className={cn('spotlight', className)}
    >
      {children}
    </div>
  );
}
