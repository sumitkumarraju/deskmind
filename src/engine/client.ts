// Main-thread client for the extraction worker (D-11). The worker (and with it the bundled weights)
// is created lazily on first use; Vite emits it as its own chunk.
import type { ExtractOptions, MeetingResult } from './types.ts';

type Pending = { resolve: (r: MeetingResult) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> };

let worker: Worker | null = null;
let seq = 0;
const pending = new Map<number, Pending>();

function rejectAll(err: Error): void {
  for (const [id, p] of pending) {
    clearTimeout(p.timer);
    p.reject(err);
    pending.delete(id);
  }
}

function reset(err: Error): void {
  if (worker) {
    worker.terminate();
    worker = null;
  }
  rejectAll(err);
}

function getWorker(): Worker {
  if (worker) return worker;
  const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  w.onmessage = (e: MessageEvent) => {
    const msg = e.data as { id?: unknown; result?: MeetingResult; error?: unknown } | null;
    if (!msg || typeof msg.id !== 'number') return;
    const p = pending.get(msg.id);
    if (!p) return; // unknown or already timed out
    pending.delete(msg.id);
    clearTimeout(p.timer);
    if (msg.error !== undefined) p.reject(new Error(String(msg.error)));
    else if (msg.result) p.resolve(msg.result);
    else p.reject(new Error('empty response from extraction worker'));
  };
  w.onerror = (e: ErrorEvent) => {
    e.preventDefault();
    reset(new Error(`extraction worker failed: ${e.message || 'unknown error'}`));
  };
  worker = w;
  return w;
}

export function extract(input: string, opts: ExtractOptions = {}, timeoutMs = 15000): Promise<MeetingResult> {
  if (typeof Worker === 'undefined') return Promise.reject(new Error('Web Workers are not available'));
  let w: Worker;
  try {
    w = getWorker();
  } catch (err) {
    return Promise.reject(err instanceof Error ? err : new Error(String(err)));
  }
  const id = ++seq;
  return new Promise<MeetingResult>((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`extraction timed out after ${timeoutMs} ms`));
      // A stuck worker is replaced; everything else in flight fails with it.
      reset(new Error('extraction worker was restarted after a timeout'));
    }, timeoutMs);
    pending.set(id, { resolve, reject, timer });
    w.postMessage({ id, input, opts: { meetingDate: opts.meetingDate, roster: opts.roster ? [...opts.roster] : undefined, locale: opts.locale } });
  });
}
