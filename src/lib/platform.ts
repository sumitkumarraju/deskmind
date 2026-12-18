// Platform helpers. Safe to import in Node (no window access at import time).

function hasWindow(): boolean {
  return typeof window !== 'undefined';
}

function media(query: string): boolean {
  if (!hasWindow() || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia(query).matches;
}

export function isApple(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent);
}

export function modLabel(): '⌘' | 'Ctrl' {
  return isApple() ? '⌘' : 'Ctrl';
}

export function isCoarsePointer(): boolean {
  return media('(pointer: coarse)');
}

export function prefersReducedMotion(): boolean {
  return media('(prefers-reduced-motion: reduce)');
}
