import type { Icon } from '@phosphor-icons/react';
import type { ReactNode } from 'react';
import { cn } from '../../lib/cn.ts';

export type EmptyStateProps = {
  icon: Icon;
  heading: string;
  body?: string;
  actions?: ReactNode;
  headingId?: string;
  compact?: boolean;
};

type BaseProps = EmptyStateProps & { tone?: 'default' | 'error' };

export function StateBlock({ icon: IconCmp, heading, body, actions, headingId, compact, tone = 'default' }: BaseProps) {
  const error = tone === 'error';
  return (
    <div className={cn('flex flex-col items-center px-8 text-center', compact ? 'pt-8' : 'pt-12')}>
      <div className={cn('grid size-10 place-items-center rounded-xl', error ? 'bg-danger-soft' : 'bg-sunken')}>
        <IconCmp size={24} aria-hidden className={error ? 'text-danger' : 'text-muted'} />
      </div>
      <h2 id={headingId} className="mt-4 text-[20px] font-medium leading-6 tracking-[-0.01em] text-ink">
        {heading}
      </h2>
      {body && <p className="mt-2 max-w-[44ch] text-[14px] leading-5 text-muted">{body}</p>}
      {actions && <div className="mt-6 flex flex-wrap justify-center gap-2">{actions}</div>}
    </div>
  );
}

/** Designed empty state: icon tile, heading, optional body and up to two actions. */
export function EmptyState(props: EmptyStateProps) {
  return <StateBlock {...props} />;
}
