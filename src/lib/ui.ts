import { useSyncExternalStore } from 'react';

// Cross-view UI command bus: shell, notes view, palette and record dialog talk through here
// without importing each other. No window access at import time, so node tests can import it.

export type UiState = {
  paletteOpen: boolean;
  recordOpen: boolean;
  /** One-time code from the browser extension: the dialog records the call it was opened for. */
  recordCall: string | null;
  importPending: boolean;
  autoExtract: string | null;
  /** Sidebar folder filter (a note tag), null shows all notes. */
  folder: string | null;
  /** "Try the demo" pressed; the workspace shell consumes it (and asks before replacing real work). */
  demoPending: boolean;
};

let ui: UiState = { paletteOpen: false, recordOpen: false, recordCall: null, importPending: false, autoExtract: null, folder: null, demoPending: false };
const listeners = new Set<() => void>();

function update(patch: Partial<UiState>) {
  const next = { ...ui, ...patch };
  if (
    next.paletteOpen === ui.paletteOpen &&
    next.recordOpen === ui.recordOpen &&
    next.recordCall === ui.recordCall &&
    next.importPending === ui.importPending &&
    next.autoExtract === ui.autoExtract &&
    next.folder === ui.folder &&
    next.demoPending === ui.demoPending
  ) {
    return;
  }
  ui = next;
  listeners.forEach((l) => l());
}

export function subscribeUi(l: () => void): () => void {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function getUi(): UiState {
  return ui;
}

export function useUi(): UiState {
  return useSyncExternalStore(subscribeUi, getUi, getUi);
}

export function openPalette(): void {
  update({ paletteOpen: true });
}

export function closePalette(): void {
  update({ paletteOpen: false });
}

export function togglePalette(): void {
  update({ paletteOpen: !ui.paletteOpen });
}

export function openRecord(): void {
  update({ recordOpen: true });
}

export function openRecordForCall(code: string): void {
  update({ recordOpen: true, recordCall: code });
}

export function closeRecord(): void {
  update({ recordOpen: false, recordCall: null });
}

/** Consume-once request: survives navigation until NotesView mounts and consumes it. */
export function requestImport(): void {
  update({ importPending: true });
}

export function consumeImportRequest(): boolean {
  if (!ui.importPending) return false;
  update({ importPending: false });
  return true;
}

export function requestAutoExtract(noteId: string): void {
  update({ autoExtract: noteId });
}

export function consumeAutoExtract(noteId: string): boolean {
  if (ui.autoExtract !== noteId) return false;
  update({ autoExtract: null });
  return true;
}

export function setFolder(tag: string | null): void {
  update({ folder: tag });
}

export function requestDemo(): void {
  update({ demoPending: true });
}

export function consumeDemoRequest(): boolean {
  if (!ui.demoPending) return false;
  update({ demoPending: false });
  return true;
}
