import { Check, WarningCircle } from '@phosphor-icons/react';
import { useEffect, useRef, useState } from 'react';
import { cn } from '../../lib/cn.ts';

export type SaveStatus = 'saving' | 'saved' | 'error';

const HOLD_MS = 600;

/**
 * Autosave status (D-01). "Saved" is held in the ink colour for at least 600 ms after a
 * saving to saved change, then settles to the muted one, which still has AA contrast. Only "Not saved" is announced.
 */
export function SaveIndicator({ status }: { status: SaveStatus }) {
  const [fresh, setFresh] = useState(false);
  const prev = useRef<SaveStatus>(status);

  useEffect(() => {
    const was = prev.current;
    prev.current = status;
    if (was === 'saving' && status === 'saved') {
      setFresh(true);
      const t = window.setTimeout(() => setFresh(false), HOLD_MS);
      return () => window.clearTimeout(t);
    }
    setFresh(false);
    return undefined;
  }, [status]);

  return (
    <span aria-live="polite" className="inline-flex items-center gap-1 text-[12px] leading-4">
      <span
        aria-hidden
        className={cn(
          'inline-flex items-center gap-1 transition-colors duration-150',
          status === 'error' ? 'text-danger' : fresh ? 'text-ink' : 'text-muted',
        )}
      >
        {status === 'saving' && 'Saving…'}
        {status === 'saved' && (
          <>
            <Check size={12} weight="bold" />
            Saved
          </>
        )}
        {status === 'error' && (
          <>
            <WarningCircle size={12} weight="bold" />
            Not saved
          </>
        )}
      </span>
      <span className="sr-only">{status === 'error' ? 'Not saved' : ''}</span>
    </span>
  );
}
