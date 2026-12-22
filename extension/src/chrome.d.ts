// The few extension APIs this extension uses, typed by hand to avoid another dependency.
type ChromeEvent<A extends unknown[]> = { addListener(l: (...args: A) => void): void };
type ChromeSender = { id?: string; origin?: string; url?: string; frameId?: number; tab?: { id?: number } };
type ChromePort = {
  name: string;
  sender?: ChromeSender;
  postMessage(m: unknown): void;
  disconnect(): void;
  onMessage: ChromeEvent<[unknown]>;
  onDisconnect: ChromeEvent<[]>;
};
type ChromeStorageArea = {
  get(key: string): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(key: string): Promise<void>;
};
type ChromeTab = { id?: number; windowId: number };

declare const chrome: {
  runtime: {
    id: string;
    connect(info: { name: string }): ChromePort;
    onConnect: ChromeEvent<[ChromePort]>;
    onConnectExternal: ChromeEvent<[ChromePort]>;
    onMessageExternal: ChromeEvent<[unknown, ChromeSender, (reply: unknown) => void]>;
    getManifest(): { version: string };
  };
  action: {
    onClicked: ChromeEvent<[ChromeTab]>;
    setBadgeText(o: { text: string }): Promise<void>;
    setBadgeBackgroundColor(o: { color: string }): Promise<void>;
    setBadgeTextColor(o: { color: string }): Promise<void>;
  };
  sidePanel: {
    setOptions(o: { tabId?: number; path?: string; enabled?: boolean }): Promise<void>;
    open(o: { tabId: number }): Promise<void>;
  };
  storage: { local: ChromeStorageArea; session: ChromeStorageArea };
  tabCapture: { getMediaStreamId(o: { targetTabId: number; consumerTabId: number }): Promise<string> };
  tabs: {
    create(o: { url: string; active: boolean }): Promise<ChromeTab>;
    update(id: number, o: { active: boolean }): Promise<ChromeTab | undefined>;
    onRemoved: ChromeEvent<[number]>;
  };
  windows: { update(id: number, o: { focused: boolean }): Promise<unknown> };
};

/** The one Deskmind site this build talks to, set by scripts/build-extension.ts. */
declare const DESKMIND_ORIGIN: string;
declare const DESKMIND_ACCOUNTS: boolean;
