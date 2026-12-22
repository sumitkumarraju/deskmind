/** Calls `tick` about five times a second, also while the tab is in the background. Returns stop(). */
export function startTicker(tick: () => void): () => void {
  const worker = new Worker(new URL('./ticker.worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = tick;
  return () => worker.terminate();
}
