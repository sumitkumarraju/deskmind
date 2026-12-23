import { useSyncExternalStore } from 'react';

// Light and dark mode. The page follows the device until the person picks a mode; the pick is kept
// in this browser. The resolved mode is `data-theme` on <html>, which index.css and Tailwind's
// `dark:` read. index.html sets it before the first paint with the same rule as `resolveTheme`.

export type Theme = 'light' | 'dark';

export const THEME_KEY = 'deskmind:theme';

export function resolveTheme(saved: string | null, deviceDark: boolean): Theme {
  if (saved === 'light' || saved === 'dark') return saved;
  return deviceDark ? 'dark' : 'light';
}

const listeners = new Set<() => void>();
let watching = false;

function readSaved(): string | null {
  try {
    return localStorage.getItem(THEME_KEY);
  } catch {
    return null;
  }
}

function deviceQuery(): MediaQueryList {
  return window.matchMedia('(prefers-color-scheme: dark)');
}

export function getTheme(): Theme {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
}

function apply(theme: Theme): void {
  if (theme === document.documentElement.dataset.theme) return;
  document.documentElement.dataset.theme = theme;
  for (const l of listeners) l();
}

/** Follows the device setting (while nothing is picked) and a pick made in another tab. */
export function watchTheme(): void {
  if (watching) return;
  watching = true;
  const sync = () => apply(resolveTheme(readSaved(), deviceQuery().matches));
  sync();
  deviceQuery().addEventListener('change', sync);
  window.addEventListener('storage', (e) => {
    if (e.key === THEME_KEY || e.key === null) sync();
  });
}

export function toggleTheme(): void {
  const next: Theme = getTheme() === 'dark' ? 'light' : 'dark';
  try {
    localStorage.setItem(THEME_KEY, next);
  } catch {
    // Storage blocked: the mode still changes for this visit.
  }
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (still || !document.startViewTransition) apply(next);
  else document.startViewTransition(() => apply(next));
}

function subscribe(onChange: () => void): () => void {
  listeners.add(onChange);
  return () => listeners.delete(onChange);
}

export function useDark(): boolean {
  return useSyncExternalStore(subscribe, () => getTheme() === 'dark', () => false);
}
