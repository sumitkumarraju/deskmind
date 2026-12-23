import { Moon, Sun } from '@phosphor-icons/react';
import { toggleTheme, useDark } from '../lib/theme.ts';
import { IconButton } from './ui/IconButton.tsx';

/** Switches the whole site between light and dark. Shows the mode a press leads to. */
export function ThemeToggle({ className, tooltip }: { className?: string; tooltip?: boolean }) {
  const dark = useDark();
  return (
    <IconButton label={dark ? 'Switch to light mode' : 'Switch to dark mode'} tooltip={tooltip} onClick={toggleTheme} className={className}>
      {dark ? <Sun size={18} aria-hidden /> : <Moon size={18} aria-hidden />}
    </IconButton>
  );
}
