// Service worker: starts a call when the user asks from the side panel, hands the tab's sound to the
// Deskmind page and relays state between the two. It holds no audio and makes no network request.
import {
  CALL_PARAM,
  PAGE_PORT,
  PANEL_PORT,
  blankSnapshot,
  isActive,
  isDeskmindSender,
  isPanelSender,
  parsePageMessage,
  parsePanelMessage,
  type CallErrorCode,
  type CallSnapshot,
  type ExtensionMessage,
  type PanelUpdate,
} from '../../src/lib/call/protocol.ts';

type Call = {
  meetingTabId: number;
  deskTabId: number | null;
  /** One-time code for the tab being opened; null once that tab has answered. */
  code: string | null;
  page: ChromePort | null;
  snapshot: CallSnapshot;
};

const OPEN_TIMEOUT_MS = 20_000;

let call: Call | null = null;
const panels = new Map<ChromePort, number>();

/** A finished call belongs to its own tab's panel; a live one shows in every open panel. */
function visibleTo(tabId: number): CallSnapshot | null {
  if (!call) return null;
  return isActive(call.snapshot.phase) || call.meetingTabId === tabId ? call.snapshot : null;
}

function update(port: ChromePort, tabId: number): void {
  const msg: PanelUpdate = { type: 'state', snapshot: visibleTo(tabId) };
  try {
    port.postMessage(msg);
  } catch {
    panels.delete(port);
  }
}

function broadcast(): void {
  for (const [port, tabId] of panels) update(port, tabId);
}

function badge(): void {
  const on = call !== null && (call.snapshot.phase === 'recording' || call.snapshot.phase === 'microphone');
  void chrome.action.setBadgeText({ text: on ? 'REC' : '' });
}

async function focusTab(tabId: number | null): Promise<void> {
  if (tabId === null) return;
  try {
    const tab = await chrome.tabs.update(tabId, { active: true });
    if (tab) await chrome.windows.update(tab.windowId, { focused: true });
  } catch {
    // The tab is gone.
  }
}

function setSnapshot(c: Call, snapshot: CallSnapshot): void {
  const before = c.snapshot.phase;
  c.snapshot = snapshot;
  if (before !== snapshot.phase) {
    badge();
    // The browser's microphone question is only visible in the Deskmind tab, so go there and back.
    if (snapshot.phase === 'microphone') void focusTab(c.deskTabId);
    else if (before === 'microphone' && snapshot.phase === 'recording') void focusTab(c.meetingTabId);
  }
  broadcast();
}

function fail(c: Call, error: CallErrorCode): void {
  if (call !== c) return;
  setSnapshot(c, { ...c.snapshot, phase: 'error', level: 0, error });
}

function newCode(): string {
  return [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function startCall(meetingTabId: number): Promise<void> {
  if (call && isActive(call.snapshot.phase)) return;
  const code = newCode();
  const c: Call = { meetingTabId, deskTabId: null, code, page: null, snapshot: blankSnapshot('opening') };
  call = c;
  broadcast();
  try {
    const tab = await chrome.tabs.create({ url: `${DESKMIND_ORIGIN}/app?${CALL_PARAM}=${code}`, active: false });
    c.deskTabId ??= tab.id ?? null;
  } catch {
    fail(c, 'page-timeout');
    return;
  }
  setTimeout(() => {
    if (c.code !== null) {
      c.code = null;
      fail(c, 'page-timeout');
    }
  }, OPEN_TIMEOUT_MS);
}

/** The tab we opened has answered with its code: give it the meeting tab's sound. */
async function connectCall(c: Call, port: ChromePort, deskTabId: number): Promise<void> {
  c.code = null;
  c.page = port;
  c.deskTabId = deskTabId;
  try {
    // Works only for a tab whose toolbar button the user clicked, and only that page can use the id.
    const streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: c.meetingTabId, consumerTabId: deskTabId });
    port.postMessage({ type: 'start', streamId, meetingTabId: c.meetingTabId } satisfies ExtensionMessage);
  } catch (e) {
    fail(c, /invoked/i.test(String(e)) ? 'no-access' : 'cannot-capture');
  }
}

void chrome.action.setBadgeBackgroundColor({ color: '#c2500f' });
void chrome.action.setBadgeTextColor({ color: '#ffffff' });

// The click is what grants access to the meeting tab (activeTab), so the panel is opened from here
// and not with openPanelOnActionClick, which would keep the click from reaching this listener.
chrome.action.onClicked.addListener((tab) => {
  if (tab.id === undefined) return;
  void chrome.sidePanel.setOptions({ tabId: tab.id, path: `panel.html?tab=${tab.id}`, enabled: true });
  void chrome.sidePanel.open({ tabId: tab.id });
});

chrome.runtime.onConnect.addListener((port) => {
  const tab = isPanelSender(port.sender, chrome.runtime.id) ? new URL(port.sender?.url ?? '').searchParams.get('tab') : null;
  if (port.name !== PANEL_PORT || !tab || !/^\d+$/.test(tab)) {
    port.disconnect();
    return;
  }
  const tabId = Number(tab);
  panels.set(port, tabId);
  port.onDisconnect.addListener(() => panels.delete(port));
  port.onMessage.addListener((raw) => {
    const m = parsePanelMessage(raw);
    if (!m) return;
    if (m.type === 'start') void startCall(tabId);
    else if (m.type === 'open') void focusTab(call?.deskTabId ?? null);
    else if (m.type === 'reset') {
      if (call && !isActive(call.snapshot.phase)) call = null;
      broadcast();
    } else call?.page?.postMessage(m satisfies ExtensionMessage);
  });
  update(port, tabId);
});

chrome.runtime.onConnectExternal.addListener((port) => {
  const deskTabId = port.sender?.tab?.id;
  if (port.name !== PAGE_PORT || deskTabId === undefined || !isDeskmindSender(port.sender, DESKMIND_ORIGIN)) {
    port.disconnect();
    return;
  }
  let mine: Call | null = null;
  port.onMessage.addListener((raw) => {
    const m = parsePageMessage(raw);
    if (!m) return;
    if (m.type === 'hello') {
      if (mine || !call || call.code === null || m.code !== call.code) {
        port.disconnect();
        return;
      }
      mine = call;
      void connectCall(call, port, deskTabId);
    } else if (m.type === 'resume') {
      // The browser restarted this worker during a call: take the page's word for what it is doing.
      // It gets no new access, it can only show its own state.
      if (mine || (call && call.deskTabId !== deskTabId)) {
        port.disconnect();
        return;
      }
      call ??= { meetingTabId: m.meetingTabId, deskTabId, code: null, page: null, snapshot: blankSnapshot('recording') };
      call.page = port;
      mine = call;
      badge();
    } else if (!mine || mine !== call) return;
    else if (m.type === 'ended') {
      call = null;
      badge();
      broadcast();
    } else setSnapshot(mine, m.snapshot);
  });
  port.onDisconnect.addListener(() => {
    if (!mine || mine !== call || mine.page !== port) return;
    mine.page = null;
    if (isActive(mine.snapshot.phase)) fail(mine, 'page-closed');
  });
});

chrome.tabs.onRemoved.addListener((tabId) => {
  if (call && call.deskTabId === tabId) call.deskTabId = null;
});
