import type { HTMLAttributes, ReactNode } from 'react';

type GlassTag = 'div' | 'header' | 'nav' | 'aside' | 'section' | 'article';

type GlassProps = HTMLAttributes<HTMLElement> & {
  as?: GlassTag;
  className?: string;
  children?: ReactNode;
};

// Liquid-glass surface for the nav and floating cards only (L-05). Styling lives in `.glass` (index.css).
export function Glass({ as = 'div', className = '', children, ...rest }: GlassProps) {
  const Tag = as;
  const radius = /(^|\s)rounded-/.test(className) ? '' : 'rounded-2xl';
  const position = /(^|\s)(fixed|absolute|sticky)(\s|$)/.test(className) ? '' : 'relative';
  return (
    <Tag {...rest} className={`glass ${position} isolate overflow-hidden ${radius} ${className}`}>
      {children}
    </Tag>
  );
}
