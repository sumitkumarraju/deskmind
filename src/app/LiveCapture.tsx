// Live capture list (S-01): tasks and decisions found while the meeting is still being recorded.
// Pure view: RecordDialog owns the recorder, the speech client and the engine calls, and passes
// the merged LiveState items in. Items keep their id for the whole recording, so nothing
// re-keys or reorders; each new item types itself in once.
import { useEffect, useRef, useState } from 'react';
import { Scales } from '@phosphor-icons/react';
import { TaskCard } from '../components/TaskCard.tsx';
import { TypeText, useTypeBatch } from '../components/ui/TypeText.tsx';
import { todayIso } from '../engine/dates.ts';
import type { LiveItem } from '../engine/incremental.ts';
import { prefersReducedMotion } from '../lib/platform.ts';

const HEADING_ID = 'live-tasks-heading';

export function LiveCapture({ items, listening }: { items: LiveItem[]; listening: boolean }) {
  // One nonce per recording so typing keys never collide with an earlier session.
  const [nonce] = useState(() => Math.random().toString(36).slice(2, 8));
  const [today] = useState(() => todayIso());
  const scrollRef = useRef<HTMLDivElement>(null);

  // Newest at the bottom: keep it in view as items arrive.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || items.length === 0) return;
    el.scrollTo({ top: el.scrollHeight, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
  }, [items.length]);

  return (
    <section aria-labelledby={HEADING_ID} className="mt-6 w-full text-left">
      <h3 id={HEADING_ID} className="text-[12px] font-medium leading-4 text-muted">
        Live tasks
      </h3>
      <div ref={scrollRef} aria-live="polite" className="mt-2 max-h-[220px] overflow-y-auto overscroll-contain">
        {items.length === 0 ? (
          <p className="flex items-center gap-2 py-2 text-[12px] leading-4 text-muted">
            <span aria-hidden className="size-2 shrink-0 rounded-full bg-accent motion-safe:animate-pulse" />
            {listening ? 'Listening. Tasks appear here as people commit to things.' : 'Live tasks start once the speech model is ready.'}
          </p>
        ) : (
          <ul className="flex flex-col gap-2 pb-1">
            {items.map((item) => (
              <li key={item.id}>
                <LiveRow item={item} typeKey={`live:${nonce}:${item.id}`} today={today} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function LiveRow({ item, typeKey, today }: { item: LiveItem; typeKey: string; today: string }) {
  const batch = useTypeBatch(typeKey, [item.title.length], true);
  const title = <TypeText batch={batch} index={0} text={item.title} />;
  if (item.kind === 'decision') {
    return (
      <div className="flex items-start gap-2 rounded-xl border border-line bg-surface px-3 py-2 text-[14px] leading-5 text-ink">
        <Scales size={16} aria-hidden className="mt-[2px] shrink-0 text-accent-text" />
        <span className="sr-only">Decision: </span>
        <span className="min-w-0">{title}</span>
      </div>
    );
  }
  return (
    <TaskCard
      title={item.title}
      titleNode={title}
      assignee={item.owner}
      due={item.due}
      priority={item.priority}
      confidence={item.confidence}
      today={today}
    />
  );
}
