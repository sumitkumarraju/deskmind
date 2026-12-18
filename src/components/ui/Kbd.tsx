import { modLabel } from '../../lib/platform.ts';

/** Keyboard hint. `mod` renders ⌘ on Apple platforms and Ctrl elsewhere. Hidden on coarse pointers. */
export function Kbd({ keys }: { keys: string }) {
  const text = keys
    .split(/(\s+|\+)/)
    .map((part) => {
      const low = part.toLowerCase();
      if (low === 'mod') return modLabel();
      if (low === 'enter') return '↵';
      return part;
    })
    .join('');
  return <kbd className="hide-coarse rounded-[4px] bg-sunken px-1 font-mono text-[12px] leading-4 text-muted">{text}</kbd>;
}
