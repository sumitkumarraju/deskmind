// The page's end of the line to the Deskmind extension. Only pages on the extension's configured
// origin have chrome.runtime.connect, and it reaches EXTENSION_ID only, so no other page or
// extension can sit on this port.
import { EXTENSION_ID, PAGE_PORT, isActive, parseExtensionMessage, type CallSnapshot, type ExtensionMessage, type PageMessage } from './protocol.ts';

type Port = {
  postMessage(m: PageMessage): void;
  disconnect(): void;
  onMessage: { addListener(l: (m: unknown) => void): void };
  onDisconnect: { addListener(l: () => void): void };
};
type Runtime = { connect(id: string, info: { name: string }): Port };

export type CallBridge = {
  publish(s: CallSnapshot): void;
  /** Closes the line. A recording that was thrown away leaves nothing for the panel to show. */
  close(discarded?: boolean): void;
};

const RECONNECT_MS = 500;
const MAX_RETRIES = 10;

/**
 * Says hello with the one-time code and passes the extension's commands on. If the browser restarts
 * the extension's service worker mid-call, the port is reopened and the call carries on.
 * Returns null when the extension is not installed or does not trust this origin; onRefused runs when
 * it is there but did not ask for this call (an old or made-up code).
 */
export function openBridge(code: string, onCommand: (m: ExtensionMessage) => void, onRefused: () => void): CallBridge | null {
  const runtime = (globalThis as { chrome?: { runtime?: Partial<Runtime> } }).chrome?.runtime;
  if (typeof runtime?.connect !== 'function') return null;
  const connect = runtime.connect.bind(runtime) as Runtime['connect'];

  let port: Port | null = null;
  let meetingTabId: number | null = null;
  let last: CallSnapshot | null = null;
  let closed = false;
  let retries = 0;

  const send = (m: PageMessage) => {
    try {
      port?.postMessage(m);
    } catch {
      // The port closed between two ticks; onDisconnect reopens it.
    }
  };

  const open = () => {
    if (closed) return;
    try {
      port = connect(EXTENSION_ID, { name: PAGE_PORT });
    } catch {
      return; // removed or disabled: the page keeps recording on its own
    }
    port.onMessage.addListener((raw) => {
      const m = parseExtensionMessage(raw);
      if (!m || closed) return;
      retries = 0;
      if (m.type === 'start') {
        if (meetingTabId !== null) return; // one call per page
        meetingTabId = m.meetingTabId;
      }
      onCommand(m);
    });
    port.onDisconnect.addListener(() => {
      port = null;
      if (closed) return;
      if (meetingTabId === null) {
        closed = true;
        onRefused();
        return;
      }
      if (!isActive(last?.phase) || retries >= MAX_RETRIES) return;
      retries += 1;
      setTimeout(open, RECONNECT_MS);
    });
    if (meetingTabId === null) send({ type: 'hello', code });
    else {
      send({ type: 'resume', meetingTabId });
      if (last) send({ type: 'state', snapshot: last });
    }
  };
  open();

  return {
    publish(snapshot) {
      last = snapshot;
      send({ type: 'state', snapshot });
    },
    close(discarded = false) {
      if (closed) return;
      if (discarded) send({ type: 'ended' });
      closed = true;
      port?.disconnect();
      port = null;
    },
  };
}
