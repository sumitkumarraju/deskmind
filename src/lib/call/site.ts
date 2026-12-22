// One-off messages from a Deskmind page to the extension: is it installed, and what the workspace
// holds. chrome.runtime exists on a page only when an installed extension trusts its origin.
import { EXTENSION_ID, SITE_PORT, parseSiteRequest, type ShowResult, type SiteMessage, type SiteReply } from './protocol.ts';

type Port = {
  postMessage(m: SiteReply): void;
  disconnect(): void;
  onMessage: { addListener(l: (m: unknown) => void): void };
  onDisconnect: { addListener(l: () => void): void };
};
type Runtime = {
  lastError?: unknown;
  sendMessage?(id: string, m: SiteMessage, reply: (r: unknown) => void): void;
  connect?(id: string, info: { name: string }): Port;
};
const runtimeOf = () => (globalThis as { chrome?: { runtime?: Runtime } }).chrome?.runtime;

export function tellExtension(m: SiteMessage): Promise<unknown> {
  const runtime = runtimeOf();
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

/** A port that closes sooner than this was refused or has no extension behind it: do not retry. */
const REFUSED_MS = 3000;

/**
 * Lets the extension reach this tab: to ask for the list again, and to show a note here instead of
 * opening another tab. The browser stops the extension's idle worker after about 30 seconds, which
 * closes the port, so it is opened again; that is a few milliseconds of work each time.
 */
export function listenToExtension(on: { report(): void; show(id: string | null): ShowResult }): () => void {
  let port: Port | null = null;
  let closed = false;
  const open = () => {
    const runtime = runtimeOf();
    if (closed || port || typeof runtime?.connect !== 'function') return;
    const openedAt = Date.now();
    let p: Port;
    try {
      p = runtime.connect(EXTENSION_ID, { name: SITE_PORT });
    } catch {
      return;
    }
    port = p;
    p.onMessage.addListener((raw) => {
      const m = parseSiteRequest(raw);
      if (!m || closed) return;
      if (m.type === 'report') on.report();
      else p.postMessage({ type: 'shown', ask: m.ask, result: on.show(m.id) });
    });
    p.onDisconnect.addListener(() => {
      void runtime.lastError; // reading it marks "no such extension" as handled
      port = null;
      if (Date.now() - openedAt >= REFUSED_MS) open();
    });
  };
  // Also catches an extension that was installed or reloaded while this tab was open.
  const onVisible = () => document.visibilityState === 'visible' && open();
  document.addEventListener('visibilitychange', onVisible);
  open();
  return () => {
    closed = true;
    document.removeEventListener('visibilitychange', onVisible);
    port?.disconnect();
  };
}
