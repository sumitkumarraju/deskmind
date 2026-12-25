// Meeting history for the profile page: what every saved meeting is, where it came from, and the
// transcript file it downloads as. Pure, so node tests can run it.
import { viewText, type TranscriptView } from './transcriptView.ts';
import { CALENDAR_TAG, isUpcoming } from './calendarNotes.ts';
import type { Note, NoteSource } from './persist.ts';
import { reportDate } from './report.ts';

export type HistoryKind = NoteSource | 'calendar' | 'note';
export type HistoryFilter = 'all' | 'recorded' | 'extension' | 'other';
export type HistoryItem = { note: Note; kind: HistoryKind; tasks: number; decisions: number };
export type HistoryMonth = { label: string; items: HistoryItem[] };

export const KIND_LABEL: Record<HistoryKind, string> = {
  recording: 'Recording',
  call: 'Call',
  extension: 'Extension call',
  import: 'Imported transcript',
  calendar: 'Calendar meeting',
  note: 'Written note',
};

/** Meetings saved before the source was kept are read from the title the recorder gave them. */
export function historyKind(note: Pick<Note, 'title' | 'tags' | 'source'>): HistoryKind {
  if (note.source) return note.source;
  if (note.tags.includes(CALENDAR_TAG)) return 'calendar';
  if (/^Recording \d/.test(note.title)) return 'recording';
  if (/^Call \d/.test(note.title)) return 'call';
  return 'note';
}

export function inFilter(kind: HistoryKind, filter: HistoryFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'extension') return kind === 'extension';
  const recorded = kind === 'recording' || kind === 'call';
  return filter === 'recorded' ? recorded : !recorded && kind !== 'extension';
}

/** Every past meeting with something in it, newest first. Meetings still to come are not history. */
export function buildHistory(notes: readonly Note[], tasks: readonly { sourceNoteId: string | null }[], nowMs: number = Date.now()): HistoryItem[] {
  const onBoard = new Map<string, number>();
  for (const t of tasks) if (t.sourceNoteId) onBoard.set(t.sourceNoteId, (onBoard.get(t.sourceNoteId) ?? 0) + 1);
  return notes
    .filter((n) => !isUpcoming(n, nowMs) && (n.body.trim() !== '' || n.source !== undefined))
    .map((note) => ({
      note,
      kind: historyKind(note),
      tasks: Math.max(onBoard.get(note.id) ?? 0, note.extraction?.actionCount ?? 0),
      decisions: note.extraction?.decisions.length ?? 0,
    }))
    .sort((a, b) => b.note.createdAt.localeCompare(a.note.createdAt));
}

/** Matches the title and the words said, so a meeting can be found by what it was about. */
export function searchHistory(items: readonly HistoryItem[], query: string): HistoryItem[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...items];
  return items.filter(({ note }) => {
    const text = `${note.title}\n${note.body}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
}

/** "3 recordings, 1 extension call", most used first. */
export function kindSummary(items: readonly HistoryItem[]): string {
  const n = new Map<HistoryKind, number>();
  for (const i of items) n.set(i.kind, (n.get(i.kind) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1]).map(([k, c]) => `${c} ${KIND_LABEL[k].toLowerCase()}${c === 1 ? '' : 's'}`).join(', ');
}

export function byMonth(items: readonly HistoryItem[]): HistoryMonth[] {
  const out: HistoryMonth[] = [];
  for (const item of items) {
    const label = new Date(item.note.createdAt).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
    const last = out[out.length - 1];
    if (last?.label === label) last.items.push(item);
    else out.push({ label, items: [item] });
  }
  return out;
}

export function transcriptText(note: Pick<Note, 'title' | 'body' | 'createdAt'>, view: TranscriptView = 'both'): string {
  return [note.title.trim() || 'Untitled meeting', reportDate(new Date(note.createdAt), true), '', viewText(note.body, view).trim(), ''].join('\n');
}

export function transcriptFileName(note: Pick<Note, 'title' | 'createdAt'>): string {
  const title = note.title.replace(/[\\/:*?"<>|\p{Cc}]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
  return `${[title || 'Meeting', 'transcript', reportDate(new Date(note.createdAt))].filter(Boolean).join(' ')}.txt`;
}
