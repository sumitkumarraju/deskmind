import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractMeeting } from '../engine/extract.ts';
import { demoState } from './demo.ts';
import type { Note } from './persist.ts';
import { buildReport, reportFileName, UNCONFIRMED } from './report.ts';
import { SAMPLE_MEMBERS } from './sample.ts';

const read = (body: string) => extractMeeting(body, { roster: SAMPLE_MEMBERS, meetingDate: '2026-12-23' });
const noteOf = (body: string, title = 'Call'): Note => ({ id: 'n', title, body, createdAt: '2026-12-23T12:00:00.000Z', updatedAt: '2026-12-23T12:00:00.000Z', extraction: null, tags: [] });

test('the demo meeting: people, both languages in full, and each task once', () => {
  let n = 0;
  const { state, noteId } = demoState('2026-12-23', () => `id${++n}`);
  const note = state.notes.find((x) => x.id === noteId)!;
  const r = buildReport(note, read(note.body), state.tasks);
  assert.equal(r.date, 'Wednesday, 23 December 2026');
  assert.deepEqual([...r.participants].sort(), ['Amara', 'Marco', 'Priya', 'Tomas']);
  assert.deepEqual(r.transcript.map((p) => [p.heading, p.lines.length]), [['Hindi', 8], ['English translation', 8]]);
  assert.ok(r.transcript.every((p) => p.lines.every((l) => l.speaker)));
  assert.equal(r.tasks.filter((t) => /CSV import crash/.test(t.title) && t.owner === 'Tomas').length, 1);
  assert.equal(r.tasks.filter((t) => /product demo/.test(t.title)).length, 1);
  assert.equal(r.tasks.find((t) => /^Fix the CSV/.test(t.title))?.status, 'In progress');
  assert.equal(r.tasks.find((t) => /pricing deck/.test(t.title))?.status, UNCONFIRMED);
  assert.equal(r.decisions.length, 2);
  assert.ok(r.summary.length >= 2 && r.summary.every((l) => l.speaker), 'quoted lines name who said them');
});

test('caption files print speaker and time without cue markup', () => {
  const body = 'WEBVTT\n\n00:00:01.000 --> 00:00:04.000\n<v Priya>I will send the deck by Friday.\n\n00:01:04.000 --> 00:01:09.000\n<v Tomas>Great.\n';
  const r = buildReport(noteOf(body), read(body), []);
  assert.deepEqual(r.transcript, [
    { heading: null, lines: [{ speaker: 'Priya', time: '00:01', text: 'I will send the deck by Friday.' }, { speaker: 'Tomas', time: '01:04', text: 'Great.' }] },
  ]);
});

test('written notes keep every line and are not called a transcript', () => {
  const body = 'Agenda: pricing\n\nWe agreed to keep the free tier.';
  const r = buildReport(noteOf(body, ' '), read(body), []);
  assert.equal(r.spoken, false);
  assert.equal(r.title, 'Untitled meeting');
  assert.deepEqual(r.transcript[0].lines.map((l) => l.text), ['Agenda: pricing', 'We agreed to keep the free tier.']);
});

test('file name is safe on every system', () => {
  assert.equal(reportFileName({ title: 'Q1/Q2: plan?' }, '2026-12-23T12:00:00.000Z'), 'Q1 Q2 plan report 23 Dec 2026');
});

test('the report prints only the chosen transcript language, with the same tasks', () => {
  const body = 'English translation (on-device)\nMarta will send the proposal on Monday.\n\nTranscript (Spanish)\nMarta va a enviar la propuesta el lunes.';
  const lines = (view: 'both' | 'spoken' | 'english') => buildReport(noteOf(body), read(body), [], view).transcript.flatMap((p) => p.lines.map((l) => l.text));
  assert.deepEqual(lines('spoken'), ['Marta va a enviar la propuesta el lunes.']);
  assert.deepEqual(lines('english'), ['Marta will send the proposal on Monday.']);
  assert.equal(lines('both').length, 2);
});
