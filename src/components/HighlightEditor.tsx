import { useRef } from 'react';
type HighlightSource = { actions: { start: number; end: number }[]; decisions: { start: number; end: number }[] };

type Span = { start: number; end: number; kind: 'action' | 'decision' };

function spans(result: HighlightSource | null): Span[] {
  if (!result) return [];
  return [
    ...result.actions.map((a) => ({ start: a.start, end: a.end, kind: 'action' as const })),
    ...result.decisions.map((d) => ({ start: d.start, end: d.end, kind: 'decision' as const })),
  ].sort((a, b) => a.start - b.start);
}

const SHARED = 'col-start-1 row-start-1 w-full whitespace-pre-wrap break-words p-4 text-[15px] leading-7 font-sans';

// A mirror layer behind a transparent textarea paints the highlights, so editing stays native.
export function HighlightEditor({
  value,
  onChange,
  result,
  label,
  className = '',
  onSubmit,
}: {
  value: string;
  onChange: (v: string) => void;
  result: HighlightSource | null;
  label: string;
  className?: string;
  onSubmit?: () => void;
}) {
  const mirror = useRef<HTMLDivElement>(null);
  const marks = spans(result);
  const parts: React.ReactNode[] = [];
  let cursor = 0;
  marks.forEach((s, i) => {
    if (s.start < cursor) return;
    parts.push(value.slice(cursor, s.start));
    parts.push(
      <mark
        key={i}
        className={
          s.kind === 'action'
            ? 'rounded-[4px] bg-accent-soft text-transparent shadow-[inset_0_-2px_0_var(--accent)]'
            : 'rounded-[4px] bg-sunken text-transparent shadow-[inset_0_-2px_0_var(--muted)]'
        }
      >
        {value.slice(s.start, s.end)}
      </mark>,
    );
    cursor = s.end;
  });
  parts.push(value.slice(cursor) + '\n');

  return (
    <div className={`grid overflow-hidden ${className}`}>
      <div ref={mirror} aria-hidden className={`${SHARED} pointer-events-none overflow-hidden text-transparent`}>
        {parts}
      </div>
      <textarea
        aria-label={label}
        value={value}
        spellCheck={false}
        onChange={(e) => onChange(e.target.value)}
        onScroll={(e) => {
          if (mirror.current) mirror.current.scrollTop = e.currentTarget.scrollTop;
        }}
        onKeyDown={(e) => {
          if (onSubmit && e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            onSubmit();
          }
        }}
        className={`${SHARED} relative resize-none overflow-auto bg-transparent text-ink caret-accent outline-none`}
      />
    </div>
  );
}
