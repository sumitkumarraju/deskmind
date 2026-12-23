const EDGE = 8;
const GAP = 4;

type Anchor = { left: number; top: number; bottom: number };

/** Top-left corner for a popup under its button, or above it, and always inside the window. */
export function placePopover(a: Anchor, w: number, h: number, vw: number, vh: number): { left: number; top: number } {
  const below = a.bottom + GAP;
  const above = a.top - GAP - h;
  const top = below + h <= vh - EDGE || above < EDGE ? below : above;
  return {
    left: Math.max(EDGE, Math.min(a.left, vw - EDGE - w)),
    top: Math.max(EDGE, Math.min(top, vh - EDGE - h)),
  };
}
