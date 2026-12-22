// One-off messages from a Deskmind page to the extension: is it installed, and what the workspace
// holds. chrome.runtime exists on a page only when an installed extension trusts its origin.
import { EXTENSION_ID, type SiteMessage } from './protocol.ts';

type Runtime = { lastError?: unknown; sendMessage?(id: string, m: SiteMessage, reply: (r: unknown) => void): void };

export function tellExtension(m: SiteMessage): Promise<unknown> {
  const runtime = (globalThis as { chrome?: { runtime?: Runtime } }).chrome?.runtime;
  if (typeof runtime?.sendMessage !== 'function') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      runtime.sendMessage?.(EXTENSION_ID, m, (r) => {
        // Reading lastError marks "no such extension" as handled.
        resolve(runtime.lastError ? null : r);
      });
    } catch {
      resolve(null);
    }
  });
}

export async function extensionInstalled(): Promise<boolean> {
  const r = await tellExtension({ type: 'ping' });
  return typeof r === 'object' && r !== null && (r as { type?: unknown }).type === 'installed';
}
