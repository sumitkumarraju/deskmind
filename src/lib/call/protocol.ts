// Messages between the Deskmind page, the extension's service worker and its side panel.
// Imported by both sides (extension/src/*), so there is one definition of every shape. Pure: no DOM.
//
// Trust rules:
// - Only the extension starts a capture. No page message can ask for one.
// - The page talks to EXTENSION_ID only, which the browser enforces for runtime.connect(id).
// - The extension accepts a port only from the Deskmind origin's top frame (isDeskmindSender) and,
//   for a new call, only with the one-time code it put in that tab's address.
// - Everything received is rebuilt field by field with length caps; unknown fields are dropped.

/** Fixed by the public "key" in extension/manifest.json. A Chrome Web Store upload would get a new id. */
export const EXTENSION_ID = 'claidoceipabogacpfibjegbnlknppli';
export const PAGE_PORT = 'deskmind-page';
export const PANEL_PORT = 'deskmind-panel';
/** Held open by every workspace tab, so the extension can ask it for the list or to show a note. */
export const SITE_PORT = 'deskmind-site';
/** /app?call=<code> opens the workspace ready to record the call the extension was clicked on. */
export const CALL_PARAM = 'call';

const MAX_ITEMS = 200;
const MAX_GAPS = 60;
export const MAX_HISTORY = 20;
const MAX_TEXT = 300;
const MAX_ID = 80;
/** Upper bound on any time we accept (12 hours), so a bad value cannot break the layout. */
const MAX_SEC = 43_200;

export type CallPhase = 'opening' | 'microphone' | 'recording' | 'transcribing' | 'done' | 'error';

export type CallErrorCode =
  | 'no-access'
  | 'cannot-capture'
  | 'page-closed'
  | 'page-timeout'
  | 'no-tab-audio'
  | 'silent'
  | 'download'
  | 'failed';

export type CallItem = {
  id: string;
  kind: 'action' | 'decision';
  title: string;
  owner: string | null;
  /** ISO day. */
  due: string | null;
};
export type CallGap = { id: string; prompt: string };

export type CallSnapshot = {
  phase: CallPhase;
  elapsedSec: number;
  limitSec: number;
  /** 0 to 1. */
  level: number;
  /** False when only the call's own sound is recorded. */
  mic: boolean;
  /** Speech model: 0 to 1 while downloading, null once ready. */
  modelProgress: number | null;
  /** 0 to 1 while turning the recording into text, null when unknown. */
  progress: number | null;
  items: CallItem[];
  gaps: CallGap[];
  error: CallErrorCode | null;
};

export type PageMessage = { type: 'hello'; code: string } | { type: 'resume'; meetingTabId: number } | { type: 'state'; snapshot: CallSnapshot } | { type: 'ended' };
export type ExtensionMessage = { type: 'start'; streamId: string; meetingTabId: number } | { type: 'stop' } | { type: 'discard' };

/** A meeting in the workspace, as the panel's history shows it. Never the transcript. */
export type HistoryNote = { id: string; title: string; createdAt: string; tasks: number };
export type WorkspaceInfo = {
  /** False once the person has signed out: nothing of theirs may stay in the panel. */
  open: boolean;
  /** Display name of the signed-in account, null for a guest. */
  account: string | null;
  /** Newest first. */
  notes: HistoryNote[];
  /** False for a sign-in that ends with the browser: the extension must forget it then too. */
  keep: boolean;
};
/** One-off messages any Deskmind page may send. They say something about the page and ask for nothing. */
export type SiteMessage = { type: 'ping' } | { type: 'workspace'; info: WorkspaceInfo };

/** What the extension asks a workspace tab. `id` null: just the workspace. */
export type SiteRequest = { type: 'report' } | { type: 'show'; ask: number; id: string | null };
/** 'busy': that tab is recording and must not be moved. 'gone': the note no longer exists. */
export type ShowResult = 'ok' | 'busy' | 'gone';
export type SiteReply = { type: 'shown'; ask: number; result: ShowResult };

export const SIGNED_OUT: WorkspaceInfo = { open: false, account: null, notes: [], keep: true };

export type PanelMessage =
  | { type: 'start' | 'stop' | 'discard' | 'open' | 'reset' | 'openWorkspace' | 'signIn' }
  | { type: 'openNote'; id: string };
/** `snapshot` null: nothing is being recorded. */
export type PanelUpdate = { type: 'state'; snapshot: CallSnapshot | null } | { type: 'workspace'; info: WorkspaceInfo } | { type: 'gone' };

const PHASES: readonly CallPhase[] = ['opening', 'microphone', 'recording', 'transcribing', 'done', 'error'];
const ERRORS: readonly CallErrorCode[] = ['no-access', 'cannot-capture', 'page-closed', 'page-timeout', 'no-tab-audio', 'silent', 'download', 'failed'];

type Raw = Record<string, unknown>;

function record(x: unknown): Raw | null {
  return typeof x === 'object' && x !== null && !Array.isArray(x) ? (x as Raw) : null;
}

function text(x: unknown, max = MAX_TEXT): string | null {
  return typeof x === 'string' && x.trim() !== '' ? x.slice(0, max) : null;
}

function between(x: unknown, min: number, max: number): number | null {
  return typeof x === 'number' && Number.isFinite(x) ? Math.min(max, Math.max(min, x)) : null;
}

const isTabId = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x) && x >= 0;
const isDay = (x: unknown): x is string => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x);

const isNoteId = (x: unknown): x is string => typeof x === 'string' && /^[\w-]{1,100}$/.test(x);

/** One-time code for the tab the extension opens: 32 hex characters. */
export function isCallCode(x: unknown): x is string {
  return typeof x === 'string' && /^[0-9a-f]{32}$/.test(x);
}

export function blankSnapshot(phase: CallPhase, patch: Partial<CallSnapshot> = {}): CallSnapshot {
  return { phase, elapsedSec: 0, limitSec: 0, level: 0, mic: true, modelProgress: null, progress: null, items: [], gaps: [], error: null, ...patch };
}

export function parseSnapshot(x: unknown): CallSnapshot | null {
  const r = record(x);
  if (!r || !PHASES.includes(r.phase as CallPhase) || !Array.isArray(r.items) || !Array.isArray(r.gaps)) return null;
  const elapsedSec = between(r.elapsedSec, 0, MAX_SEC);
  const limitSec = between(r.limitSec, 0, MAX_SEC);
  const level = between(r.level, 0, 1);
  if (elapsedSec === null || limitSec === null || level === null || typeof r.mic !== 'boolean') return null;
  const items: CallItem[] = [];
  for (const raw of r.items.slice(0, MAX_ITEMS)) {
    const i = record(raw);
    const id = i && text(i.id, MAX_ID);
    const title = i && text(i.title);
    if (!i || !id || !title || (i.kind !== 'action' && i.kind !== 'decision')) return null;
    items.push({ id, kind: i.kind, title, owner: text(i.owner, 80), due: isDay(i.due) ? i.due : null });
  }
  const gaps: CallGap[] = [];
  for (const raw of r.gaps.slice(0, MAX_GAPS)) {
    const g = record(raw);
    const id = g && text(g.id, MAX_ID * 2);
    const prompt = g && text(g.prompt);
    if (!id || !prompt) return null;
    gaps.push({ id, prompt });
  }
  return {
    phase: r.phase as CallPhase,
    elapsedSec,
    limitSec,
    level,
    mic: r.mic,
    modelProgress: between(r.modelProgress, 0, 1),
    progress: between(r.progress, 0, 1),
    items,
    gaps,
    error: ERRORS.includes(r.error as CallErrorCode) ? (r.error as CallErrorCode) : null,
  };
}

export function parsePageMessage(x: unknown): PageMessage | null {
  const r = record(x);
  if (!r) return null;
  if (r.type === 'hello') return isCallCode(r.code) ? { type: 'hello', code: r.code } : null;
  if (r.type === 'resume') return isTabId(r.meetingTabId) ? { type: 'resume', meetingTabId: r.meetingTabId } : null;
  if (r.type === 'ended') return { type: 'ended' };
  if (r.type !== 'state') return null;
  const snapshot = parseSnapshot(r.snapshot);
  return snapshot ? { type: 'state', snapshot } : null;
}

export function parseExtensionMessage(x: unknown): ExtensionMessage | null {
  const r = record(x);
  if (!r) return null;
  if (r.type === 'stop' || r.type === 'discard') return { type: r.type };
  if (r.type !== 'start' || !isTabId(r.meetingTabId)) return null;
  const streamId = text(r.streamId, 1000);
  return streamId ? { type: 'start', streamId, meetingTabId: r.meetingTabId } : null;
}

export function parsePanelMessage(x: unknown): PanelMessage | null {
  const r = record(x);
  const t = r?.type;
  if (r && t === 'openNote') return isNoteId(r.id) ? { type: 'openNote', id: r.id } : null;
  return t === 'start' || t === 'stop' || t === 'discard' || t === 'open' || t === 'reset' || t === 'openWorkspace' || t === 'signIn' ? { type: t } : null;
}

export function parseWorkspaceInfo(x: unknown): WorkspaceInfo | null {
  const r = record(x);
  if (!r || !Array.isArray(r.notes) || typeof r.keep !== 'boolean' || typeof r.open !== 'boolean') return null;
  if (!r.open) return SIGNED_OUT;
  const notes: HistoryNote[] = [];
  for (const raw of r.notes.slice(0, MAX_HISTORY)) {
    const n = record(raw);
    const tasks = n && between(n.tasks, 0, 9999);
    if (!n || !isNoteId(n.id) || tasks === null || typeof n.createdAt !== 'string' || Number.isNaN(Date.parse(n.createdAt))) return null;
    notes.push({ id: n.id, title: text(n.title) ?? 'Untitled note', createdAt: n.createdAt.slice(0, 40), tasks: Math.floor(tasks as number) });
  }
  return { open: true, account: text(r.account, 80), notes, keep: r.keep };
}

export function parseSiteRequest(x: unknown): SiteRequest | null {
  const r = record(x);
  if (r?.type === 'report') return { type: 'report' };
  if (r?.type !== 'show' || !isTabId(r.ask)) return null;
  if (r.id === null) return { type: 'show', ask: r.ask, id: null };
  return isNoteId(r.id) ? { type: 'show', ask: r.ask, id: r.id } : null;
}

export function parseSiteReply(x: unknown): SiteReply | null {
  const r = record(x);
  if (r?.type !== 'shown' || !isTabId(r.ask) || (r.result !== 'ok' && r.result !== 'busy' && r.result !== 'gone')) return null;
  return { type: 'shown', ask: r.ask, result: r.result };
}

export function parseSiteMessage(x: unknown): SiteMessage | null {
  const r = record(x);
  if (r?.type === 'ping') return { type: 'ping' };
  if (r?.type !== 'workspace') return null;
  const info = parseWorkspaceInfo(r.info);
  return info ? { type: 'workspace', info } : null;
}

export function parsePanelUpdate(x: unknown): PanelUpdate | null {
  const r = record(x);
  if (r?.type === 'gone') return { type: 'gone' };
  if (r?.type === 'workspace') {
    const info = parseWorkspaceInfo(r.info);
    return info ? { type: 'workspace', info } : null;
  }
  if (!r || r.type !== 'state') return null;
  if (r.snapshot === null) return { type: 'state', snapshot: null };
  const snapshot = parseSnapshot(r.snapshot);
  return snapshot ? { type: 'state', snapshot } : null;
}

/** The parts of chrome.runtime.MessageSender the checks need. */
export type Sender = { id?: string; origin?: string; url?: string; frameId?: number; tab?: { id?: number } };

/** A web page port is accepted only from the top frame of a tab on exactly the Deskmind origin. */
export function isDeskmindSender(s: Sender | undefined, origin: string): boolean {
  if (!s || s.id !== undefined || s.frameId !== 0 || s.tab?.id === undefined || s.origin !== origin) return false;
  try {
    return new URL(s.url ?? '').origin === origin;
  } catch {
    return false;
  }
}

/** An internal port is accepted only from this extension's own side panel page. */
export function isPanelSender(s: Sender | undefined, extensionId: string): boolean {
  return !!s && s.id === extensionId && !!s.url && s.url.startsWith(`chrome-extension://${extensionId}/panel.html`);
}

/** A call that still needs its page: closing it now would lose audio. */
export function isActive(phase: CallPhase | undefined): boolean {
  return phase === 'opening' || phase === 'microphone' || phase === 'recording' || phase === 'transcribing';
}
