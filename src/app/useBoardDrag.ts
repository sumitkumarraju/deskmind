// Pointer and touch drag for the board (D-07). HTML5 drag and drop does not work on touch,
// so this uses pointer events with setPointerCapture. Per-frame work (overlay transform,
// hit-testing, auto-scroll) runs in one requestAnimationFrame loop that writes the DOM
// through refs; React state only changes when the drag starts, ends, or the target
// column/index changes (Performance Guardrails, T-02-32).
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { COLS, dropIndex, type Col, type Loc } from '../lib/board.ts';
import { prefersReducedMotion } from '../lib/platform.ts';

export type DragDrop = { id: string; to: { col: Col; index: number } };
export type DragActive = { id: string; overCol: Col | null; index: number; origin: Loc; height: number };

type Opts = {
  /** Column list elements; cards inside carry data-task-id. */
  columnEls: () => Record<Col, HTMLElement | null>;
  onDrop: (d: DragDrop) => void;
  /** Called on start, when the target column or index changes, and with null at the end. */
  onActiveChange?: (state: DragActive | null) => void;
  /** Extra drop targets (mobile column segments): hovering one for 400 ms calls onSegmentHold. */
  segmentEls?: () => Array<{ col: Col; el: HTMLElement }>;
  onSegmentHold?: (col: Col) => void;
  disabled?: boolean;
};

const MOUSE_SLOP_PX = 4;
const TOUCH_HOLD_MS = 250;
const TOUCH_SLOP_PX = 8;
const EDGE_PX = 48;
const MAX_SCROLL_PX = 16;
const SEGMENT_HOLD_MS = 400;
const SETTLE_MS = 200;
const EASE_IN_OUT = 'cubic-bezier(0.77, 0, 0.175, 1)';

type Snap = { list: HTMLElement; section: HTMLElement; mids: number[]; count: number };

type Session = {
  phase: 'pending' | 'active' | 'settling';
  id: string;
  el: HTMLElement;
  pointerId: number;
  touch: boolean;
  x0: number;
  y0: number;
  x: number;
  y: number;
  timer: number;
  raf: number;
  overlay: HTMLElement | null;
  rect: DOMRect | null;
  origin: Loc | null;
  snaps: Partial<Record<Col, Snap>>;
  scroller: HTMLElement | null;
  over: { col: Col | null; index: number };
  seg: { col: Col; since: number; fired: boolean } | null;
  reduced: boolean;
  cleanup: () => void;
};

function scrollParent(el: HTMLElement): HTMLElement {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const oy = getComputedStyle(p).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && p.scrollHeight > p.clientHeight) return p;
  }
  return (document.scrollingElement as HTMLElement | null) ?? document.documentElement;
}

function edgeSpeed(y: number, top: number, bottom: number): number {
  if (y < top + EDGE_PX) return -Math.ceil(((top + EDGE_PX - y) / EDGE_PX) * MAX_SCROLL_PX);
  if (y > bottom - EDGE_PX) return Math.ceil(((y - (bottom - EDGE_PX)) / EDGE_PX) * MAX_SCROLL_PX);
  return 0;
}

export function useBoardDrag(opts: Opts): {
  onPointerDown: (e: ReactPointerEvent<HTMLElement>, id: string) => void;
  draggingId: string | null;
  wasDrag: () => boolean;
  remeasure: () => void;
} {
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const optsRef = useRef(opts);
  useLayoutEffect(() => {
    optsRef.current = opts;
  });
  const session = useRef<Session | null>(null);
  const suppressClick = useRef(false);

  const measure = useCallback((s: Session) => {
    const lists = optsRef.current.columnEls();
    const snaps: Partial<Record<Col, Snap>> = {};
    for (const col of COLS) {
      const list = lists[col];
      if (!list) continue;
      const section = (list.closest('[data-col]') as HTMLElement | null) ?? list;
      const cards = Array.from(list.querySelectorAll<HTMLElement>('[data-task-id]')).filter((c) => c.dataset.taskId !== s.id);
      const lr = list.getBoundingClientRect();
      // Hidden columns (mobile) still report their card count for segment drops.
      const mids = lr.width === 0 ? [] : cards.map((c) => {
        const r = c.getBoundingClientRect();
        return r.top + r.height / 2 - lr.top;
      });
      snaps[col] = { list, section, mids, count: cards.length };
    }
    s.snaps = snaps;
  }, []);

  const end = useCallback((s: Session) => {
    window.clearTimeout(s.timer);
    cancelAnimationFrame(s.raf);
    s.cleanup();
    s.overlay?.remove();
    s.overlay = null;
    if (s.el.hasPointerCapture?.(s.pointerId)) {
      try {
        s.el.releasePointerCapture(s.pointerId);
      } catch {
        // already released
      }
    }
    document.body.style.removeProperty('user-select');
    document.body.style.removeProperty('cursor');
    if (session.current === s) session.current = null;
  }, []);

  const frame = useCallback(function tick() {
    const s = session.current;
    if (!s || s.phase !== 'active' || !s.overlay || !s.rect || !s.origin) return;
    const { x, y } = s;
    const o = optsRef.current;
    s.overlay.style.transform = `translate3d(${x - s.x0}px, ${y - s.y0}px, 0)${s.reduced ? '' : ' scale(1.03) rotate(1.5deg)'}`;

    // Hit-test: mobile segments first, then columns by x (columns are full height).
    let col: Col | null = null;
    let index = 0;
    let onSegment: Col | null = null;
    for (const { col: c, el } of o.segmentEls?.() ?? []) {
      const r = el.getBoundingClientRect();
      if (r.width && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) {
        onSegment = c;
        break;
      }
    }
    if (onSegment) {
      col = onSegment;
      index = s.snaps[onSegment]?.count ?? 0;
      const now = performance.now();
      if (!s.seg || s.seg.col !== onSegment) s.seg = { col: onSegment, since: now, fired: false };
      else if (!s.seg.fired && now - s.seg.since >= SEGMENT_HOLD_MS) {
        s.seg.fired = true;
        o.onSegmentHold?.(onSegment);
      }
    } else {
      s.seg = null;
      for (const c of COLS) {
        const snap = s.snaps[c];
        if (!snap) continue;
        const r = snap.section.getBoundingClientRect();
        if (!r.width) continue;
        // Half the 16px grid gap on each side so the gutter never drops nowhere.
        if (x >= r.left - 8 && x <= r.right + 8) {
          col = c;
          index = dropIndex(snap.mids, y - snap.list.getBoundingClientRect().top);
          break;
        }
      }
    }

    if (col !== s.over.col || index !== s.over.index) {
      s.over = { col, index };
      o.onActiveChange?.({ id: s.id, overCol: col, index, origin: s.origin, height: s.rect.height });
    }

    // Auto-scroll the scroller (board on desktop, page on mobile) within 48px of an edge.
    const sc = s.scroller;
    if (sc) {
      const isRoot = sc === document.scrollingElement || sc === document.documentElement;
      const top = isRoot ? 0 : sc.getBoundingClientRect().top;
      const bottom = isRoot ? window.innerHeight : sc.getBoundingClientRect().bottom;
      const dy = edgeSpeed(y, top, bottom);
      if (dy) sc.scrollTop += dy;
    }

    s.raf = requestAnimationFrame(tick);
  }, []);

  const settle = useCallback(
    (s: Session, commit: boolean) => {
      s.phase = 'settling';
      cancelAnimationFrame(s.raf);
      const to = s.over.col && s.origin ? { col: s.over.col, index: s.over.index } : null;
      const finish = () => {
        const o = optsRef.current;
        if (commit && to) o.onDrop({ id: s.id, to });
        end(s);
        setDraggingId(null);
        o.onActiveChange?.(null);
      };
      const overlay = s.overlay;
      if (!overlay || !s.rect || s.reduced) {
        finish();
        return;
      }
      // Settle into the placeholder (target slot) or back onto the origin card.
      const list = commit && to ? s.snaps[to.col]?.list : null;
      const target = list?.querySelector<HTMLElement>('[data-drop-placeholder]') ?? s.el;
      const tr = target.getBoundingClientRect();
      const from = overlay.style.transform;
      const a = overlay.animate(
        [{ transform: from }, { transform: `translate3d(${tr.left - s.rect.left}px, ${tr.top - s.rect.top}px, 0)` }],
        { duration: SETTLE_MS, easing: EASE_IN_OUT, fill: 'forwards' },
      );
      a.onfinish = finish;
      a.oncancel = finish;
    },
    [end],
  );

  const activate = useCallback(
    (s: Session) => {
      const el = s.el;
      if (!el.isConnected) {
        end(s);
        return;
      }
      s.phase = 'active';
      try {
        el.setPointerCapture(s.pointerId);
      } catch {
        // The pointer may already be gone; window listeners still see the events.
      }
      if (s.touch) navigator.vibrate?.(10);
      const rect = el.getBoundingClientRect();
      s.rect = rect;
      s.reduced = prefersReducedMotion();

      measure(s);
      let origin: Loc | null = null;
      for (const col of COLS) {
        const list = s.snaps[col]?.list;
        if (list && list.contains(el)) {
          const all = Array.from(list.querySelectorAll<HTMLElement>('[data-task-id]'));
          origin = { col, index: Math.max(0, all.indexOf(el)) };
          break;
        }
      }
      if (!origin) {
        end(s);
        return;
      }
      s.origin = origin;
      s.over = { col: origin.col, index: origin.index };
      s.scroller = scrollParent(s.snaps[origin.col]!.section);

      // T-02-31: the overlay is a clone of already-rendered React DOM, never an HTML string.
      const overlay = el.cloneNode(true) as HTMLElement;
      for (const attr of ['id', 'tabindex', 'role', 'aria-roledescription', 'aria-describedby', 'aria-label', 'data-task-id']) overlay.removeAttribute(attr);
      overlay.setAttribute('aria-hidden', 'true');
      overlay.setAttribute('inert', '');
      overlay.setAttribute('data-spotlight-off', '');
      const st = overlay.style;
      st.position = 'fixed';
      st.left = `${rect.left}px`;
      st.top = `${rect.top}px`;
      st.width = `${rect.width}px`;
      st.height = `${rect.height}px`;
      st.margin = '0';
      st.zIndex = '70';
      st.pointerEvents = 'none';
      st.boxShadow = 'var(--shadow-pop)';
      st.borderRadius = '12px';
      st.outline = 'none';
      st.willChange = 'transform';
      st.cursor = 'grabbing';
      st.transform = `translate3d(${s.x - s.x0}px, ${s.y - s.y0}px, 0)${s.reduced ? '' : ' scale(1.03) rotate(1.5deg)'}`;
      document.body.appendChild(overlay);
      s.overlay = overlay;
      document.body.style.setProperty('user-select', 'none');
      document.body.style.setProperty('cursor', 'grabbing');

      suppressClick.current = true;
      setDraggingId(s.id);
      optsRef.current.onActiveChange?.({ id: s.id, overCol: origin.col, index: origin.index, origin, height: rect.height });
      s.raf = requestAnimationFrame(frame);
    },
    [end, frame, measure],
  );

  const onPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLElement>, id: string) => {
      // Ignore secondary buttons, extra touch points and any pointer while a drag is running.
      if (optsRef.current.disabled || session.current || !e.isPrimary || e.button !== 0) return;
      const touch = e.pointerType === 'touch';
      const s: Session = {
        phase: 'pending',
        id,
        el: e.currentTarget,
        pointerId: e.pointerId,
        touch,
        x0: e.clientX,
        y0: e.clientY,
        x: e.clientX,
        y: e.clientY,
        timer: 0,
        raf: 0,
        overlay: null,
        rect: null,
        origin: null,
        snaps: {},
        scroller: null,
        over: { col: null, index: 0 },
        seg: null,
        reduced: false,
        cleanup: () => {},
      };

      const onMove = (ev: PointerEvent) => {
        if (ev.pointerId !== s.pointerId) return;
        s.x = ev.clientX;
        s.y = ev.clientY;
        if (s.phase !== 'pending') return;
        const dist = Math.hypot(s.x - s.x0, s.y - s.y0);
        if (touch) {
          // Moved before the long-press: this is a scroll, let the page have it.
          if (dist >= TOUCH_SLOP_PX) end(s);
        } else if (dist >= MOUSE_SLOP_PX) activate(s);
      };
      const onUp = (ev: PointerEvent) => {
        if (ev.pointerId !== s.pointerId) return;
        if (s.phase === 'active') {
          // The click that ends a drag must not open the drawer.
          window.setTimeout(() => {
            suppressClick.current = false;
          }, 0);
          settle(s, true);
        } else if (s.phase === 'pending') end(s);
      };
      const onCancel = (ev: PointerEvent) => {
        if (ev.pointerId !== s.pointerId) return;
        if (s.phase === 'active') {
          suppressClick.current = false;
          settle(s, false);
        } else if (s.phase === 'pending') end(s);
      };
      const onKey = (ev: KeyboardEvent) => {
        if (ev.key !== 'Escape' || s.phase !== 'active') return;
        ev.preventDefault();
        ev.stopPropagation();
        suppressClick.current = false;
        settle(s, false);
      };
      // While a touch drag is active, stop the browser from scrolling (and cancelling the pointer).
      const onTouchMove = (ev: TouchEvent) => {
        if (s.phase !== 'pending') ev.preventDefault();
      };
      const onContextMenu = (ev: Event) => {
        if (touch) ev.preventDefault();
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onCancel);
      window.addEventListener('keydown', onKey, true);
      window.addEventListener('touchmove', onTouchMove, { passive: false });
      window.addEventListener('contextmenu', onContextMenu, true);
      s.cleanup = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onCancel);
        window.removeEventListener('keydown', onKey, true);
        window.removeEventListener('touchmove', onTouchMove);
        window.removeEventListener('contextmenu', onContextMenu, true);
      };
      session.current = s;
      if (touch) s.timer = window.setTimeout(() => s.phase === 'pending' && activate(s), TOUCH_HOLD_MS);
    },
    [activate, end, settle],
  );

  // Unmount mid-drag: drop everything (listeners, overlay, rAF, timers).
  useEffect(
    () => () => {
      const s = session.current;
      if (s) end(s);
    },
    [end],
  );

  const wasDrag = useCallback(() => suppressClick.current, []);
  const remeasure = useCallback(() => {
    const s = session.current;
    if (s && s.phase === 'active') measure(s);
  }, [measure]);

  return { onPointerDown, draggingId, wasDrag, remeasure };
}
