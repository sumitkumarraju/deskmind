import { useEffect, useImperativeHandle, useLayoutEffect, useRef, type ReactNode, type Ref } from 'react';
import { motion, useReducedMotion } from 'motion/react';

type HighlightSource = { actions: { start: number; end: number }[]; decisions: { start: number; end: number }[] };

type Span = { start: number; end: number; kind: 'action' | 'decision'; order: number };

export type SelectSpan = { start: number; end: number; nonce: number };

function spans(result: HighlightSource | null): Span[] {
  if (!result) return [];
  return [
    ...result.actions.map((a, i) => ({ start: a.start, end: a.end, kind: 'action' as const, order: i })),
    ...result.decisions.map((d, i) => ({ start: d.start, end: d.end, kind: 'decision' as const, order: result.actions.length + i })),
  ].sort((a, b) => a.start - b.start);
}

// Editor typography (16/28 in the shared reading column, see .reading-gutter). Every layer must share
// it exactly so marks line up; the stable scrollbar gutter keeps the mirror as wide as the textarea.
const SHARED =
  'reading-gutter relative col-start-1 row-start-1 w-full whitespace-pre-wrap break-words pb-16 pt-4 text-[16px] leading-7 font-sans [scrollbar-gutter:stable]';
// A thin underline only: the text stays the loudest thing on the page.
const ACTION_MARK = 'bg-transparent text-transparent shadow-[inset_0_-1.5px_0_color-mix(in_oklab,var(--accent)_60%,transparent)]';
const DECISION_MARK = 'bg-transparent text-transparent shadow-[inset_0_-1.5px_0_color-mix(in_oklab,var(--ink)_24%,transparent)]';
const FLASH_MS = 900;

// A mirror layer behind a transparent textarea paints the highlights, so editing stays native.
// All text is rendered as React text nodes (never HTML strings).
export function HighlightEditor({
  value,
  onChange,
  result,
  label,
  className = '',
  onSubmit,
  placeholder,
  animateMarks = false,
  stale = false,
  selectSpan = null,
  textareaRef,
}: {
  value: string;
  onChange: (v: string) => void;
  result: HighlightSource | null;
  label: string;
  className?: string;
  onSubmit?: () => void;
  placeholder?: string;
  /** Action marks fade in on the typing stagger (D-15 editor sync). */
  animateMarks?: boolean;
  /** Results no longer match the text: render no marks. */
  stale?: boolean;
  /** Select, scroll to and flash a range; a new nonce repeats the jump. */
  selectSpan?: SelectSpan | null;
  textareaRef?: Ref<HTMLTextAreaElement>;
}) {
  const mirror = useRef<HTMLDivElement>(null);
  const flashLayer = useRef<HTMLDivElement>(null);
  const flashMark = useRef<HTMLElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const reduced = useReducedMotion();
  useImperativeHandle(textareaRef, () => area.current as HTMLTextAreaElement, []);

  const fade = animateMarks && !reduced;
  const marks = stale ? [] : spans(result);
  const parts: ReactNode[] = [];
  let cursor = 0;
  for (const s of marks) {
    if (s.start < cursor || s.end > value.length) continue;
    parts.push(value.slice(cursor, s.start));
    const text = value.slice(s.start, s.end);
    const key = `${s.kind}:${s.start}:${s.end}`;
    if (s.kind === 'action' && fade) {
      parts.push(
        <motion.mark key={key} className={ACTION_MARK} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.15, delay: s.order * 0.06 }}>
          {text}
        </motion.mark>,
      );
    } else {
      parts.push(
        <mark key={key} className={s.kind === 'action' ? ACTION_MARK : DECISION_MARK}>
          {text}
        </mark>,
      );
    }
    cursor = s.end;
  }
  parts.push(value.slice(cursor) + '\n');

  // Text can arrive while someone types (a recording's transcript is added to the end of its note).
  // The browser then moves the caret to the end, so it is put back.
  const caret = useRef({ text: value, start: 0, end: 0 });
  const keepCaret = (ta: HTMLTextAreaElement) => {
    caret.current = { text: ta.value, start: ta.selectionStart, end: ta.selectionEnd };
  };
  useLayoutEffect(() => {
    const ta = area.current;
    const was = caret.current;
    if (ta && ta === document.activeElement && value !== was.text && value.startsWith(was.text.trimEnd())) {
      ta.setSelectionRange(was.start, was.end);
    }
    if (ta) keepCaret(ta);
  }, [value]);

  const flash = selectSpan && selectSpan.end <= value.length && selectSpan.start < selectSpan.end ? selectSpan : null;
  const flashNonce = flash?.nonce ?? null;

  function syncScroll(top: number) {
    if (mirror.current) mirror.current.scrollTop = top;
    if (flashLayer.current) flashLayer.current.scrollTop = top;
  }

  // A jump request is identified by its nonce. Runs a frame later so it lands after the
  // shell's route-change focus (a parent effect in the same commit).
  useEffect(() => {
    if (flashNonce === null) return undefined;
    const raf = requestAnimationFrame(() => {
      const ta = area.current;
      const mark = flashMark.current;
      if (!ta || !mark) return;
      const start = Number(mark.dataset.start);
      const end = Number(mark.dataset.end);
      ta.focus({ preventScroll: true });
      ta.setSelectionRange(start, end);
      ta.scrollTop = Math.max(0, mark.offsetTop - ta.clientHeight / 3);
      syncScroll(ta.scrollTop);
      mark.animate([{ opacity: 1 }, { opacity: 0 }], { duration: reduced ? 0 : FLASH_MS, easing: 'ease-out', fill: 'forwards' });
    });
    return () => cancelAnimationFrame(raf);
  }, [flashNonce, reduced]);

  return (
    <div className={`grid overflow-hidden ${className}`}>
      <div ref={mirror} aria-hidden className={`${SHARED} pointer-events-none overflow-hidden text-transparent`}>
        {parts}
      </div>
      <div ref={flashLayer} aria-hidden className={`${SHARED} pointer-events-none overflow-hidden text-transparent`}>
        {flash && (
          <>
            {value.slice(0, flash.start)}
            <mark
              key={flash.nonce}
              ref={flashMark}
              data-start={flash.start}
              data-end={flash.end}
              className="rounded-[4px] bg-accent-soft text-transparent"
              style={{ opacity: 0 }}
            >
              {value.slice(flash.start, flash.end)}
            </mark>
            {value.slice(flash.end) + '\n'}
          </>
        )}
      </div>
      <textarea
        ref={area}
        aria-label={label}
        value={value}
        placeholder={placeholder}
        spellCheck={false}
        onChange={(e) => {
          keepCaret(e.target);
          onChange(e.target.value);
        }}
        onSelect={(e) => keepCaret(e.currentTarget)}
        onScroll={(e) => syncScroll(e.currentTarget.scrollTop)}
        onKeyDown={(e) => {
          if (onSubmit && e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            onSubmit();
          }
        }}
        className={`${SHARED} resize-none overflow-auto bg-transparent text-ink caret-accent outline-none placeholder:text-muted`}
      />
    </div>
  );
}
