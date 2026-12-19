import type { AnchorHTMLAttributes, MouseEvent } from 'react';
import { navigate } from '../lib/router.ts';
import { isSignedIn, saveSession } from '../lib/session.ts';

export const DEMO_HREF = '/app?demo=1';

// "Try the demo": a signed-out visitor gets a guest session for this tab (no account, no network),
// then the workspace loads the bilingual sample meeting and extracts it on this device.
export function DemoLink({ onClick, ...rest }: Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'>) {
  const handle = (e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e);
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    if (!isSignedIn()) saveSession({ name: '', remember: false });
    navigate(DEMO_HREF);
  };
  return <a {...rest} href={DEMO_HREF} onClick={handle} />;
}
