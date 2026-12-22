import { useEffect, useState, type AnchorHTMLAttributes, type MouseEvent } from 'react';
import { extensionInstalled } from '../lib/call/site.ts';
import { navigate } from '../lib/router.ts';

/** Link to the extension page, without a reload on a plain click. */
export function ExtensionLink({ onClick, ...rest }: Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'>) {
  const handle = (e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e);
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate('/extension');
  };
  return <a {...rest} href="/extension" onClick={handle} />;
}

/** "Add extension", or that it is already there. The extension itself answers, so no permission is involved. */
export function ExtensionLabel() {
  const [installed, setInstalled] = useState(false);
  useEffect(() => {
    let live = true;
    void extensionInstalled().then((yes) => live && setInstalled(yes));
    return () => {
      live = false;
    };
  }, []);
  return installed ? 'Extension added' : 'Add extension';
}
