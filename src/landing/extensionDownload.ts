import { useEffect, useState } from 'react';
import { callSupported } from '../lib/call/capture.ts';
import { extensionInstalled } from '../lib/call/site.ts';

export const EXTENSION_ZIP = '/extension/deskmind-extension.zip';

/** Written next to the zip by scripts/build-extension.ts. */
type Build = { origin: string; version: string; bytes: number };
export type Offer = { state: 'ready'; build: Build | null } | { state: 'installed' } | { state: 'unsupported' } | { state: 'missing' };

/** What to offer this visitor. Starts from what is known at once, so the layout settles on the first frame. */
export function useExtensionOffer(): Offer {
  const [offer, setOffer] = useState<Offer>(() => (callSupported() ? { state: 'ready', build: null } : { state: 'unsupported' }));
  useEffect(() => {
    if (!callSupported()) return undefined;
    let live = true;
    void (async () => {
      let next: Offer;
      try {
        const build = (await (await fetch('/extension/build.json')).json()) as Build;
        // A build made for another address would open the wrong site, so it is not offered.
        next = build.origin === location.origin ? { state: 'ready', build } : { state: 'missing' };
      } catch {
        next = { state: 'missing' };
      }
      if (await extensionInstalled()) next = { state: 'installed' };
      if (live) setOffer(next);
    })();
    return () => {
      live = false;
    };
  }, []);
  return offer;
}
