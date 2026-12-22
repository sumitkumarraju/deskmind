import { Avatar } from '../components/TaskCard.tsx';
import { cn } from '../lib/cn.ts';
import { boardCount, UNASSIGNED } from '../lib/board.ts';
import type { Task } from '../lib/store.ts';

type Props = {
  members: string[];
  tasks: Task[];
  selected: Set<string>;
  onChange(next: Set<string>): void;
};

const CHIP =
  'press inline-flex h-8 shrink-0 snap-start items-center gap-2 rounded-full px-3 text-[14px] leading-5 transition-colors duration-150 [@media(pointer:coarse)]:h-11';
const ON = 'bg-ink text-bg';
const OFF = 'liquid text-ink hover:brightness-105';

/** Assignee filter chips (D-07): All clears, member and Unassigned chips toggle (multi-select). */
export function AssigneeFilter({ members, tasks, selected, onChange }: Props) {
  const counts = new Map<string, number>();
  for (const t of tasks) {
    const k = t.assignee ?? UNASSIGNED;
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  // Owners that are not on the roster (free-text names) still get a chip.
  const names = [...members];
  for (const t of tasks) if (t.assignee && !names.includes(t.assignee)) names.push(t.assignee);

  function toggle(v: string) {
    const next = new Set(selected);
    if (next.has(v)) next.delete(v);
    else next.add(v);
    onChange(next);
  }

  const all = selected.size === 0;
  return (
    <div role="group" aria-label="Filter by assignee" className="-mx-4 flex snap-x scroll-px-4 gap-2 overflow-x-auto px-4 pb-3 md:mx-0 md:flex-wrap md:overflow-visible md:px-0 md:pb-0">
      <button type="button" aria-pressed={all} onClick={() => onChange(new Set())} className={cn(CHIP, all ? ON : OFF)}>
        All
        <span className={cn('font-mono text-[12px] leading-4 tabular-nums', all ? 'opacity-80' : 'text-muted')}>{boardCount(tasks)}</span>
      </button>
      {names.map((name) => {
        const on = selected.has(name);
        return (
          <button key={name} type="button" aria-pressed={on} onClick={() => toggle(name)} className={cn(CHIP, 'pl-1', on ? ON : OFF)}>
            <Avatar name={name} />
            {name}
            <span className={cn('font-mono text-[12px] leading-4 tabular-nums', on ? 'opacity-80' : 'text-muted')}>{counts.get(name) ?? 0}</span>
          </button>
        );
      })}
      <button type="button" aria-pressed={selected.has(UNASSIGNED)} onClick={() => toggle(UNASSIGNED)} className={cn(CHIP, selected.has(UNASSIGNED) ? ON : OFF)}>
        Unassigned
        <span className={cn('font-mono text-[12px] leading-4 tabular-nums', selected.has(UNASSIGNED) ? 'opacity-80' : 'text-muted')}>
          {counts.get(UNASSIGNED) ?? 0}
        </span>
      </button>
    </div>
  );
}
