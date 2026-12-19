// Summary right rail (P-02): Key moments jump the editor to the sentence that produced a task or
// decision; Talk time shows each speaker's share. Pure view over the engine result, text nodes only.
import { useMemo } from 'react';
import { Avatar } from '../components/TaskCard.tsx';
import type { MeetingResult } from '../engine/types.ts';
import { keyMoments, talkTime } from '../lib/insights.ts';

type Props = {
  body: string;
  result: MeetingResult;
  onJump(start: number, end: number): void;
};

export function NoteRail({ body, result, onJump }: Props) {
  const moments = useMemo(() => keyMoments(result, body), [result, body]);
  const talk = useMemo(() => talkTime(result.turns), [result]);

  if (moments.length === 0 && talk.length === 0) return null;

  return (
    <div className="flex flex-col gap-6">
      {moments.length > 0 && (
        <section aria-label="Key moments">
          <h3 className="text-[12px] font-medium leading-4 text-muted">Key moments</h3>
          <ul className="mt-2 flex flex-col gap-1">
            {moments.map((m) => (
              <li key={`${m.kind}:${m.start}:${m.end}`}>
                <button
                  type="button"
                  aria-label={`${m.label}, at ${m.at}`}
                  onClick={() => onJump(m.start, m.end)}
                  className="press flex w-full items-start gap-2 rounded-lg px-1.5 py-1.5 text-left hover:bg-sunken"
                >
                  <span className="shrink-0 whitespace-nowrap rounded-md bg-accent-soft px-1.5 font-mono text-[12px] leading-5 tabular-nums text-accent-text">
                    {m.at}
                  </span>
                  <span className="line-clamp-2 min-w-0 text-[13px] leading-5 text-ink">{m.label}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {talk.length > 0 && (
        <section aria-label="Talk time">
          <h3 className="text-[12px] font-medium leading-4 text-muted">Talk time</h3>
          <ul className="mt-2 flex flex-col gap-3">
            {talk.map((t) => (
              <li key={t.speaker} className="flex items-center gap-2">
                <span className="sr-only">{`${t.speaker} ${t.pct} percent`}</span>
                <Avatar name={t.speaker} />
                <span aria-hidden className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] leading-5 text-ink">{t.speaker}</span>
                  <span className="mt-1 block h-1 overflow-hidden rounded-full bg-sunken">
                    <span className="block h-full rounded-full bg-accent motion-safe:transition-[width] motion-safe:duration-300" style={{ width: `${t.pct}%` }} />
                  </span>
                </span>
                <span aria-hidden className="w-9 shrink-0 text-right font-mono text-[12px] leading-4 tabular-nums text-muted">
                  {t.pct}%
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
