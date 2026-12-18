import type { AnchorHTMLAttributes, MouseEvent } from 'react';
import { navigate } from '../lib/router.ts';
import { isSignedIn, workspaceTarget } from '../lib/session.ts';

// "Open workspace" CTA: straight to /app when this device is signed in, else /login?next=/app.
// Plain clicks navigate with the History API (no reload); modified clicks keep the browser default.
export function WorkspaceLink({ onClick, ...rest }: Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'>) {
  const href = workspaceTarget(isSignedIn());
  const handle = (e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e);
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate(workspaceTarget(isSignedIn()));
  };
  return <a {...rest} href={href} onClick={handle} />;
}
