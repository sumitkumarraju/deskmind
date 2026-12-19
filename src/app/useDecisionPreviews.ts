// Background decision counts for notes that were never extracted (UI review issue 9). The sidebar
// "Decisions" badge used to read only saved extractions, so the sample workspace showed 0 until
// the Decisions view extracted its notes. The counts stay in memory and are never saved to the
// note: a saved extraction would make the note open with its review already done.
import { useEffect, useRef, useState } from 'react';
import { extract } from '../engine/client.ts';
import { todayIso } from '../engine/dates.ts';
import { bodyHash } from '../lib/review.ts';
import type { Note } from '../lib/store.ts';

// Wait for typing to pause before re-counting an edited, never-extracted note.
const SETTLE_MS = 600;

type Idle = (cb: () => void, opts?: { timeout: number }) => number;

export function useDecisionPreviews(notes: readonly Note[], members: readonly string[]): ReadonlyMap<string, number> {
  const [previews, setPreviews] = useState<ReadonlyMap<string, number>>(() => new Map());
  const done = useRef(new Set<string>()); // note id + body hash already counted (or failed)

  useEffect(() => {
    const todo = notes
      .filter((n) => !n.extraction && n.body.trim())
      .map((n) => ({ id: n.id, body: n.body, date: todayIso(new Date(n.createdAt)), key: `${n.id}:${bodyHash(n.body)}` }))
      .filter((x) => !done.current.has(x.key));
    if (todo.length === 0) return undefined;
    let cancelled = false;
    const run = async () => {
      for (const x of todo) {
        if (cancelled) return;
        done.current.add(x.key);
        try {
          const r = await extract(x.body, { roster: [...members], meetingDate: x.date });
          setPreviews((prev) => new Map(prev).set(x.id, r.decisions.length));
        } catch {
          return; // engine down: the badge stays hidden rather than showing a wrong 0
        }
      }
    };
    // First load: start once the browser is idle, so the worker spin-up stays off the critical path.
    const idle = (globalThis as { requestIdleCallback?: Idle }).requestIdleCallback;
    const first = previews.size === 0;
    const timer = first && idle ? null : setTimeout(() => void run(), first ? 0 : SETTLE_MS);
    const idleId = first && idle ? idle(() => void run(), { timeout: 1500 }) : null;
    return () => {
      cancelled = true;
      if (timer !== null) clearTimeout(timer);
      if (idleId !== null) (globalThis as { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback?.(idleId);
    };
  }, [notes, members]); // eslint-disable-line react-hooks/exhaustive-deps

  return previews;
}
