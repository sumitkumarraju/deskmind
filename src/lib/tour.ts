// First-run walkthrough: the three steps, the once-only flag and popover placement. Pure (storage
// and geometry are passed in) so node tests cover it; Walkthrough.tsx renders it.

export const TOUR_KEY = 'deskmind:tour-seen';

export type TourStep = { anchor: 'capture' | 'review' | 'board'; title: string; body: string };

export const TOUR_STEPS: readonly TourStep[] = [
  {
    anchor: 'capture',
    title: 'Record or import a meeting',
    body: 'Record on this device in English, Hindi and more, or import a Zoom, Meet or Teams transcript. Pasting notes works too.',
  },
  {
    anchor: 'review',
    title: 'Review what Deskmind found',
    body: 'Tasks, owners, due dates and decisions appear here. Untick anything wrong, then add the rest to the board.',
  },
  {
    anchor: 'board',
    title: 'Run the week from the Board',
    body: 'Tasks move from To do to Done. Blocked work shows its blocker chain and slipped promises are flagged.',
  },
];

type Store = Pick<Storage, 'getItem' | 'setItem'>;

/** True when the walkthrough was finished or skipped. Unreadable storage counts as not seen. */
export function tourSeen(store: Store | null): boolean {
  try {
    return store?.getItem(TOUR_KEY) === '1';
  } catch {
    return false;
  }
}

export function markTourSeen(store: Store | null): void {
  try {
    store?.setItem(TOUR_KEY, '1');
  } catch {
    // Blocked or full storage: it shows again next visit, never twice in this tab.
  }
}

export type Rect = { top: number; left: number; width: number; height: number };
export type Placement = { top: number; left: number; side: 'below' | 'above' | 'center' };

const GAP = 12;
const EDGE = 16;

/** Below the anchor when it fits, else above, else centered; always inside the viewport. */
export function placePopover(anchor: Rect | null, pop: { width: number; height: number }, vw: number, vh: number): Placement {
  const width = Math.min(pop.width, vw - EDGE * 2);
  const center = { top: Math.max(EDGE, (vh - pop.height) / 2), left: Math.max(EDGE, (vw - width) / 2), side: 'center' as const };
  if (!anchor) return center;
  const left = Math.min(Math.max(EDGE, anchor.left + anchor.width / 2 - width / 2), vw - width - EDGE);
  const below = anchor.top + anchor.height + GAP;
  if (below + pop.height <= vh - EDGE) return { top: below, left, side: 'below' };
  const above = anchor.top - GAP - pop.height;
  if (above >= EDGE) return { top: above, left, side: 'above' };
  // Tall anchors (a whole panel): sit inside it, near its top.
  if (anchor.height > pop.height + GAP * 2) return { top: Math.max(EDGE, anchor.top + GAP), left, side: 'below' };
  return center;
}
