import { useState, type ReactNode } from 'react';
import { WarningCircle } from '@phosphor-icons/react';
import { TaskCard } from '../components/TaskCard.tsx';
import { TypeText, useTypeBatch } from '../components/ui/TypeText.tsx';
import type { Priority } from '../engine/types.ts';
import { TODAY } from './demoData.ts';

type Props = {
  title: string;
  owner: string | null;
  due: string | null;
  priority: Priority;
  confidence?: number;
  /** Show the "Check" flag for confidence under 60% (review step, D-04). */
  flag?: boolean;
  /** Type the title in once when the card mounts (UI-02). */
  typed?: boolean;
  children?: ReactNode;
};

let mounts = 0;

/** A TaskCard for the landing demos: optional typed title, Check flag and an extra chip row. */
export function TypedCard({ title, owner, due, priority, confidence, flag, typed = true, children }: Props) {
  const [key] = useState(() => `landing-card-${++mounts}`);
  const batch = useTypeBatch(key, [title.length], typed);
  const low = flag && confidence !== undefined && confidence < 0.6;
  return (
    <div className="relative">
      <TaskCard
        title={title}
        titleNode={<TypeText batch={batch} index={0} text={title} />}
        assignee={owner}
        due={due}
        priority={priority}
        confidence={confidence}
        today={TODAY}
      />
      {low && (
        <span className="absolute right-2 top-2 flex items-center gap-1 rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-medium text-accent-text">
          <WarningCircle size={12} weight="bold" aria-hidden />
          Check
        </span>
      )}
      {children}
    </div>
  );
}
