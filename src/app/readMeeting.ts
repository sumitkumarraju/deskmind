import { extract } from '../engine/client.ts';
import { todayIso } from '../engine/dates.ts';
import type { MeetingResult } from '../engine/types.ts';
import { CALENDAR_TAG, noteAttendees } from '../lib/calendarNotes.ts';
import type { Note } from '../lib/store.ts';

/** Reads tasks, decisions and questions out of a note, on this device. */
export function readMeeting(note: Note, members: string[]): Promise<MeetingResult> {
  // Calendar attendees count as known names for owner resolution, like the team roster.
  const attendees = note.tags.includes(CALENDAR_TAG) ? noteAttendees(note.body) : [];
  const roster = attendees.length ? [...new Set([...members, ...attendees])] : members;
  const created = new Date(note.createdAt);
  return extract(note.body, { roster, meetingDate: Number.isNaN(created.getTime()) ? todayIso() : todayIso(created) });
}
