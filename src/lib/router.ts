import { useMemo, useSyncExternalStore } from 'react';
import { parseRoute, type Route } from './routes.ts';

// History API router (D-11), no dependency. The snapshot is a string, so its identity is stable.

const listeners = new Set<() => void>();
let lastWasPop = false;

function notify() {
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

function snapshot(): string {
  return location.pathname + location.search;
}

function serverSnapshot(): string {
  return '/app';
}

if (typeof window !== 'undefined') {
  window.addEventListener('popstate', () => {
    lastWasPop = true;
    notify();
  });
}

export function navigate(to: string, opts: { replace?: boolean } = {}): void {
  if (to === location.pathname + location.search) return;
  if (opts.replace) history.replaceState(null, '', to);
  else history.pushState(null, '', to);
  lastWasPop = false;
  notify();
}

/** True when the latest location change came from back/forward (leave scroll alone). */
export function lastNavigationWasPop(): boolean {
  return lastWasPop;
}

export function useLocationKey(): string {
  return useSyncExternalStore(subscribe, snapshot, serverSnapshot);
}

export function useRoute(): Route {
  const key = useLocationKey();
  return useMemo(() => {
    const q = key.indexOf('?');
    return q < 0 ? parseRoute(key) : parseRoute(key.slice(0, q), key.slice(q));
  }, [key]);
}
