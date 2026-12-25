// Meeting report: everything a printed copy of one meeting holds. Pure, so node tests can run it.
import type { MeetingResult, Priority } from '../engine/types.ts';
import { TRANSLATION_HEADING } from '../speech/languages.ts';
import type { TranscriptView } from './transcriptView.ts';
import { noteSentences } from './ask.ts';
import { CALENDAR_TAG, noteAttendees } from './calendarNotes.ts';
import { stripBlockerClause } from './dependencies.ts';
import { formatDuration } from './format.ts';
import type { Note, Task } from './persist.ts';
import { normalizeTitle } from './review.ts';
import { summarize } from './summary.ts';

export type ReportTask = { title: string; owner: string | null; due: string | null; priority: Priority; status: string };
export type TranscriptLine = { speaker: string | null; time: string | null; text: string };
export type TranscriptPart = { heading: string | null; lines: TranscriptLine[] };
export type Report = {
  title: string;
  date: string;
  participants: string[];
  /** With the speaker, because the lines are quoted as said ("I will send it"). */
  summary: { speaker: string | null; text: string }[];
  decisions: string[];
  tasks: ReportTask[];
  questions: string[];
  /** False for plain written notes, which are not a transcript. */
  spoken: boolean;
  transcript: TranscriptPart[];
};

const STATUS: Record<Task['status'], string> = { todo: 'To do', doing: 'In progress', done: 'Done' };
/** Found in the meeting, but nobody has put it on the board yet. */
export const UNCONFIRMED = 'To confirm';

const PART_HEADING = /^Transcript \([^)]{2,40}\)$/;
const NAMED_LINE = /^([^:]{1,60}):\s+(.+)$/;

/** `25 Dec 2026`, or with `long`, `Friday, 25 December 2026`. Always with the year: a printed page outlives it. */
export function reportDate(d: Date, long = false): string {
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-GB', long ? { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' } : { day: 'numeric', month: 'short', year: 'numeric' });
}

function dueLabel(iso: string | null): string | null {
  return iso ? reportDate(new Date(`${iso.slice(0, 10)}T12:00:00`)) || iso : null;
}

/** The same promise under a longer or shorter title ("Fix the crash" / "Fix the crash before the demo"). */
function sameTask(a: string, b: string): boolean {
  const x = normalizeTitle(stripBlockerClause(a));
  const y = normalizeTitle(stripBlockerClause(b));
  return x === y || (x !== '' && y !== '' && (x.startsWith(`${y} `) || y.startsWith(`${x} `)));
}

function reportTasks(note: Note, result: MeetingResult, tasks: readonly Task[]): ReportTask[] {
  const board = tasks.filter((t) => t.sourceNoteId === note.id).sort((a, b) => a.position - b.position);
  const found = result.actions.filter((a) => !board.some((t) => sameTask(t.title, a.title)));
  return [
    ...board.map((t) => ({ title: t.title, owner: t.assignee, due: dueLabel(t.due), priority: t.priority, status: STATUS[t.status] })),
    ...found.map((a) => ({ title: a.title, owner: a.owner, due: dueLabel(a.due), priority: a.priority, status: UNCONFIRMED })),
  ];
}

const ENGLISH = 'English translation';

function printedParts(body: string, result: MeetingResult, speakers: ReadonlySet<string>): TranscriptPart[] {
  const written = result.format === 'plain' || result.format === 'name-colon';
  // Caption files are read through the parser, which drops cue numbers and markup. One too long for
  // the parser is printed as it is, so the report never loses the end of a meeting.
  if (!written && !result.stats.truncated) {
    const lines = result.turns
      .filter((t) => t.text.trim())
      .map((t) => ({ speaker: t.speaker, time: t.startSec === null ? null : formatDuration(t.startSec), text: t.text.trim() }));
    return lines.length ? [{ heading: null, lines }] : [];
  }
  const parts: TranscriptPart[] = [{ heading: null, lines: [] }];
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line === TRANSLATION_HEADING || PART_HEADING.test(line)) {
      parts.push({ heading: line === TRANSLATION_HEADING ? ENGLISH : line.slice('Transcript ('.length, -1), lines: [] });
      continue;
    }
    const m = NAMED_LINE.exec(line);
    const named = m !== null && speakers.has(m[1].trim());
    parts[parts.length - 1].lines.push(named ? { speaker: m[1].trim(), time: null, text: m[2] } : { speaker: null, time: null, text: line });
  }
  return parts.filter((p) => p.lines.length > 0);
}

export function buildReport(note: Note, result: MeetingResult, tasks: readonly Task[], view: TranscriptView = 'both'): Report {
  const speakers = new Set(result.turns.flatMap((t) => (t.speaker ? [t.speaker] : [])));
  const attendees = note.tags.includes(CALENDAR_TAG) ? noteAttendees(note.body) : [];
  const speakerAt = new Map(result.sentences.map((s) => [s.start, s.speaker]));
  const all = printedParts(note.body, result, speakers);
  // Only the language the person reads, when the note holds what was said and its English.
  const both = view !== 'both' && all.some((p) => p.heading === ENGLISH) && all.some((p) => p.heading !== null && p.heading !== ENGLISH);
  const transcript = both ? all.filter((p) => p.heading !== null && (p.heading === ENGLISH) === (view === 'english')) : all;
  return {
    title: note.title.trim() || 'Untitled meeting',
    date: reportDate(new Date(note.createdAt), true),
    participants: [...new Set([...attendees, ...speakers])],
    summary: summarize(noteSentences(note.body, result.sentences)).map((l) => ({ speaker: speakerAt.get(l.start) ?? null, text: l.text })),
    // The same thing said twice in a long call is listed once.
    decisions: [...new Set(result.decisions.map((d) => d.text))],
    tasks: reportTasks(note, result, tasks),
    questions: [...new Set(result.questions.map((q) => q.text))],
    spoken: speakers.size > 0 || transcript.some((p) => p.heading !== null),
    transcript,
  };
}

/** The browser offers the page title as the PDF's file name, so keep it to characters every system allows. */
export function reportFileName(r: Pick<Report, 'title'>, created: string): string {
  const day = reportDate(new Date(created));
  const title = r.title.replace(/[\\/:*?"<>|\p{Cc}]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
  return [title || 'Meeting', 'report', day].filter(Boolean).join(' ');
}
