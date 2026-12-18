// Per-key trailing debounce with flush. Pure: timers are injectable for tests.

export type Timers = { setTimeout: (fn: () => void, ms: number) => unknown; clearTimeout: (h: unknown) => void };

const defaultTimers: Timers = {
  setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
  clearTimeout: (h) => globalThis.clearTimeout(h as ReturnType<typeof globalThis.setTimeout>),
};

export function createDebouncer(
  delayMs: number,
  write: (key: string) => void,
  timers: Timers = defaultTimers,
): { schedule(key: string): void; flush(): void; pending(): boolean; cancel(key: string): void } {
  const handles = new Map<string, unknown>();

  function fire(key: string) {
    handles.delete(key);
    write(key);
  }

  return {
    schedule(key) {
      const h = handles.get(key);
      if (h !== undefined) timers.clearTimeout(h);
      handles.set(key, timers.setTimeout(() => fire(key), delayMs));
    },
    flush() {
      for (const [key, h] of [...handles]) {
        timers.clearTimeout(h);
        fire(key);
      }
    },
    pending() {
      return handles.size > 0;
    },
    cancel(key) {
      const h = handles.get(key);
      if (h === undefined) return;
      timers.clearTimeout(h);
      handles.delete(key);
    },
  };
}
