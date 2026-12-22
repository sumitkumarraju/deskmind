// Note list ordering and links, shared by NoteList and NotesView (kept out of the .tsx files for fast refresh).
import { formatRoute } from '../lib/routes.ts';
import type { Note } from '../lib/store.ts';

/** Notes newest-first by last edit; shared with NotesView so "next note" matches what the list shows. */
export function sortNotes(notes: readonly Note[]): Note[] {
  return [...notes].sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0));
}

let titleFocus: string | null = null;

/** Ask the note view to focus and select this note's title once it renders (new notes). */
export function requestTitleFocus(id: string): void {
  titleFocus = id;
}

export function consumeTitleFocus(id: string): boolean {
  if (titleFocus !== id) return false;
  titleFocus = null;
  return true;
}

export function noteHref(id: string): string {
  return formatRoute({ view: 'note', id, decisionStart: null, query: null });
}

/** Moves keyboard focus to a list item (used after delete). Returns false when it is not rendered. */
export function focusNoteItem(id: string): boolean {
  // The sidebar and the narrow-screen list both render items; pick the one on screen.
  const el = Array.from(document.querySelectorAll<HTMLElement>(`[data-note-item="${CSS.escape(id)}"]`)).find((x) => x.offsetParent !== null);
  if (!el) return false;
  el.focus();
  return true;
}
