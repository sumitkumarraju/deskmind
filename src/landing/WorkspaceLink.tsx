import type { AnchorHTMLAttributes, MouseEvent } from 'react';
import { navigate } from '../lib/router.ts';
import { getAccount, workspaceTarget } from '../lib/session.ts';

// "Open workspace" CTA: straight to /app with an account, else /login?next=/app, which asks for
// one. A guest session does not count. A build without accounts sends /login on to /app (main.tsx).
// Plain clicks navigate with the History API (no reload); modified clicks keep the browser default.
export function WorkspaceLink({ onClick, ...rest }: Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'>) {
  const href = workspaceTarget(getAccount() !== null);
  const handle = (e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e);
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate(workspaceTarget(getAccount() !== null));
  };
  return <a {...rest} href={href} onClick={handle} />;
}
