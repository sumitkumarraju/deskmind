// Adapted from https://ui.aceternity.com/components/typewriter-effect and
// https://ui.aceternity.com/components/text-generate-effect (re-authored as a
// character reveal with a 2px accent caret; one rAF loop per batch, D-15).
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { prefersReducedMotion } from '../../lib/platform.ts';
import { charsAt, hasRevealed, markRevealed, schedule, type TypeSlot } from '../../lib/typing.ts';

const CARET_HOLD_MS = 120;
const FADE_MS = 150;

export type TypeBatch = {
  active: boolean;
  finishAll(): void;
  register(index: number, typed: HTMLElement | null, rest: HTMLElement | null, caret: HTMLElement | null): void;
  isDone(index: number): boolean;
  onItemDone(cb: (index: number) => void): () => void;
};

type Item = { typed: HTMLElement; rest: HTMLElement; caret: HTMLElement | null; text: string; shown: number };

type Controller = TypeBatch & { start(lengths: readonly number[]): () => void };

function createBatch(key: string, active: boolean): Controller {
  const items = new Map<number, Item>();
  const done = new Set<number>();
  const caretHideAt = new Map<number, number>();
  const listeners = new Set<(index: number) => void>();
  let slots: TypeSlot[] = [];
  let lengths: readonly number[] = [];
  let raf = 0;
  let finished = !active;

  function writeFull(item: Item) {
    item.typed.textContent = item.text;
    item.rest.textContent = '';
    item.shown = item.text.length;
  }

  function hideCaret(item: Item | undefined) {
    if (item?.caret) item.caret.style.opacity = '0';
  }

  function complete(index: number) {
    if (done.has(index)) return;
    done.add(index);
    for (const l of listeners) l(index);
  }

  function stop() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }

  function finishAll() {
    stop();
    for (let i = 0; i < lengths.length; i++) {
      const item = items.get(i);
      if (item) {
        writeFull(item);
        hideCaret(item);
      }
      complete(i);
    }
    for (const [i, item] of items) {
      writeFull(item);
      hideCaret(item);
      complete(i);
    }
    caretHideAt.clear();
    if (!finished) {
      finished = true;
      markRevealed(key);
    }
  }

  function start(next: readonly number[]): () => void {
    if (finished) return () => {};
    lengths = next;
    slots = schedule(next);
    const t0 = performance.now();
    const frame = (now: number) => {
      const elapsed = now - t0;
      let pending = false;
      for (let i = 0; i < slots.length; i++) {
        const slot = slots[i];
        const item = items.get(i);
        if (done.has(i)) continue;
        pending = true;
        if (elapsed < slot.start) continue;
        const len = item ? item.text.length : lengths[i];
        if (!slot.typed) {
          if (item) {
            writeFull(item);
            item.typed.animate([{ opacity: 0 }, { opacity: 1 }], { duration: FADE_MS, easing: 'ease-out' });
          }
          complete(i);
          continue;
        }
        const n = charsAt(slot, len, elapsed);
        if (item && n !== item.shown) {
          item.typed.textContent = item.text.slice(0, n);
          item.rest.textContent = item.text.slice(n);
          item.shown = n;
        }
        if (n >= len) {
          complete(i);
          caretHideAt.set(i, now + CARET_HOLD_MS);
        } else if (item?.caret && item.caret.style.opacity !== '1') {
          item.caret.style.opacity = '1';
        }
      }
      for (const [i, at] of caretHideAt) {
        if (now >= at) {
          hideCaret(items.get(i));
          caretHideAt.delete(i);
        } else {
          pending = true;
        }
      }
      if (pending) {
        raf = requestAnimationFrame(frame);
      } else {
        raf = 0;
        finished = true;
        markRevealed(key);
      }
    };
    raf = requestAnimationFrame(frame);
    return stop;
  }

  return {
    active,
    finishAll,
    start,
    isDone: (index) => !active || finished || done.has(index),
    register(index, typed, rest, caret) {
      if (!typed || !rest) {
        items.delete(index);
        return;
      }
      const text = (typed.textContent ?? '') + (rest.textContent ?? '');
      const item: Item = { typed, rest, caret, text, shown: (typed.textContent ?? '').length };
      items.set(index, item);
      if (!active || finished || done.has(index)) {
        writeFull(item);
        hideCaret(item);
      }
    },
    onItemDone(cb) {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
  };
}

/**
 * One typing batch (D-15). Inactive (everything shown at once) when disabled, already
 * revealed for this key (`noteId:resultHash`), or under reduced motion.
 */
export function useTypeBatch(key: string, lengths: readonly number[], enabled: boolean): TypeBatch {
  const lengthsRef = useRef(lengths);
  useLayoutEffect(() => {
    lengthsRef.current = lengths;
  });
  const batch = useMemo(() => createBatch(key, enabled && !hasRevealed(key) && !prefersReducedMotion()), [key, enabled]);
  useEffect(() => {
    if (!batch.active) return undefined;
    return batch.start(lengthsRef.current);
  }, [batch]);
  return batch;
}

/** A single typed string. Full text is always in the layout (untyped suffix is transparent). */
export function TypeText({ batch, index, text, className }: { batch: TypeBatch; index: number; text: string; className?: string }) {
  const typedRef = useRef<HTMLSpanElement>(null);
  const restRef = useRef<HTMLSpanElement>(null);
  const caretRef = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const typed = typedRef.current;
    const rest = restRef.current;
    if (!typed || !rest) return undefined;
    // Content is written only through textContent (never HTML), React renders no children here.
    const showAll = batch.isDone(index);
    typed.textContent = showAll ? text : '';
    rest.textContent = showAll ? '' : text;
    batch.register(index, typed, rest, caretRef.current);
    return () => batch.register(index, null, null, null);
  }, [batch, index, text]);

  return (
    <span className={className}>
      <span className="sr-only">{text}</span>
      <span aria-hidden>
        <span ref={typedRef} />
        <span ref={caretRef} className="mr-[-2px] inline-block h-[1em] w-[2px] bg-accent align-[-0.1em]" style={{ opacity: 0 }} />
        <span ref={restRef} style={{ color: 'transparent' }} />
      </span>
    </span>
  );
}
