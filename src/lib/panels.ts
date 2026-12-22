// Remembered open/closed state for collapsible workspace panels. Each has its own localStorage key;
// blocked storage falls back to the default for this visit.
import { useState } from 'react';

export function useRememberedOpen(key: string, fallback: boolean): [boolean, (open: boolean) => void] {
  const [open, setOpen] = useState(() => {
    try {
      const v = localStorage.getItem(key);
      return v === null ? fallback : v === '1';
    } catch {
      return fallback;
    }
  });
  const set = (next: boolean) => {
    setOpen(next);
    try {
      localStorage.setItem(key, next ? '1' : '0');
    } catch {
      // blocked storage: remembered until the view closes
    }
  };
  return [open, set];
}
