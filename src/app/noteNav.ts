// Note list ordering and links, shared by NoteList and NotesView (kept out of the .tsx files for fast refresh).
import { formatRoute } from '../lib/routes.ts';
import type { Note } from '../lib/store.ts';

/** Notes newest-first by last edit; shared with NotesView so "next note" matches what the list shows. */
export function sortNotes(notes: readonly Note[]): Note[] {
  return [...notes].sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0));
}

export function noteHref(id: string): string {
  return formatRoute({ view: 'note', id, decisionStart: null, query: null });
}

/** Moves keyboard focus to a list item (used after delete). Returns false when it is not rendered. */
export function focusNoteItem(id: string): boolean {
  const el = document.querySelector<HTMLElement>(`[data-note-item="${CSS.escape(id)}"]`);
  if (!el || el.offsetParent === null) return false;
  el.focus();
  return true;
}
