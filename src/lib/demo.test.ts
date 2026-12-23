import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractMeeting } from '../engine/extract.ts';
import { TRANSLATION_HEADING } from '../speech/languages.ts';
import { buildThreads } from './commitments.ts';
import { criticalPath, detectDependencies } from './dependencies.ts';
import { findDrift } from './drift.ts';
import { talkTime } from './insights.ts';
import { sanitizeState } from './persist.ts';
import { EARLIER_NOTE, SAMPLE_MEMBERS, sampleState } from './sample.ts';
import { sampleRecord, untouchedSampleNoteIds, untouchedSampleTaskIds } from './sampleMark.ts';
import { DEMO_NOTE, DEMO_TITLE, DEMO_TRANSLATION_HEADING, demoState, isDisposable } from './demo.ts';

const TODAY = '2026-12-19';
const opts = { meetingDate: TODAY, roster: [...SAMPLE_MEMBERS] };

test('demo note uses the recorder format: Hindi in Devanagari, then the English translation section', () => {
  assert.equal(DEMO_TRANSLATION_HEADING, TRANSLATION_HEADING);
  const [hindi, english] = DEMO_NOTE.split(`\n\n${TRANSLATION_HEADING}\n`);
  assert.ok(hindi.startsWith('Transcript (Hindi)\n'));
  const hiLines = hindi.split('\n').slice(1);
  const enLines = english.split('\n');
  assert.equal(hiLines.length, enLines.length);
  for (const l of hiLines) assert.match(l, /^\w+: .*[\u0900-\u097F]/u);
  for (const l of enLines) assert.doesNotMatch(l, /[\u0900-\u097F]/u);
});

test('demo extraction: tasks and owners come from the English section, Hindi lines add none', () => {
  const r = extractMeeting(DEMO_NOTE, opts);
  const split = DEMO_NOTE.indexOf(TRANSLATION_HEADING);
  assert.ok(r.actions.length >= 5);
  assert.ok(r.actions.every((a) => a.start > split), 'no task from the Hindi section');
  const owner = (re: RegExp) => r.actions.find((a) => re.test(a.title))?.owner;
  assert.equal(owner(/pricing deck/), 'Priya');
  assert.equal(owner(/CSV import crash/), 'Tomas');
  assert.equal(owner(/venue/), 'Marco');
  assert.equal(owner(/onboarding email/), 'Amara');
  assert.ok(r.decisions.some((d) => /Northmail/.test(d.text)));
  assert.equal(talkTime(r.turns).length, 4);
});

test('demo shows decision drift against the earlier meeting and a blocker chain in the new tasks', () => {
  const current = extractMeeting(DEMO_NOTE, opts);
  const earlier = extractMeeting(EARLIER_NOTE, { ...opts, meetingDate: '2026-12-12' });
  const pairs = findDrift([
    { noteId: 'e', title: 'Launch planning', date: '2026-12-12', decisions: earlier.decisions },
    { noteId: 'c', title: DEMO_TITLE, date: TODAY, decisions: current.decisions },
  ]);
  assert.equal(pairs.length, 1);
  assert.match(pairs[0].now.text, /Northmail/);
  const items = current.actions.map((a, i) => ({ key: 'k' + i, title: a.title, text: a.text }));
  const links = detectDependencies(items, []);
  assert.ok(links.some((l) => /product demo/i.test(items.find((i) => i.key === l.blocked)!.title)));
});

test('demoState: sample tasks, commitment memory and blocker chain kept, meeting swapped, storable', () => {
  let n = 0;
  const { state, noteId } = demoState(TODAY, () => 'id' + ++n);
  const note = state.notes.find((x) => x.id === noteId)!;
  assert.equal(note.title, DEMO_TITLE);
  assert.equal(note.body, DEMO_NOTE);
  assert.equal(state.notes.length, 2);
  assert.ok(criticalPath(state.tasks).length === 3);
  const thread = buildThreads(state.tasks, state.notes, TODAY).find((t) => t.taskIds.length === 2);
  assert.ok(thread && thread.slipCount >= 1);
  assert.deepEqual(sanitizeState(state), state);
});

test('isDisposable: empty or untouched sample yes, anything of the user no', () => {
  let n = 0;
  const s = sampleState(TODAY, () => 'id' + ++n);
  const rec = sampleRecord(s);
  const untouched = (st: typeof s) => ({ taskIds: untouchedSampleTaskIds(st.tasks, rec), noteIds: untouchedSampleNoteIds(st.notes, rec) });
  assert.equal(isDisposable({ notes: [], tasks: [] }, { taskIds: new Set(), noteIds: new Set() }), true);
  assert.equal(isDisposable(s, untouched(s)), true);
  const edited = { ...s, notes: s.notes.map((x, i) => (i === 0 ? { ...x, updatedAt: '2027-01-01T00:00:00.000Z' } : x)) };
  assert.equal(isDisposable(edited, untouched(edited)), false);
  const extra = { ...s, notes: [...s.notes, { ...s.notes[0], id: 'mine' }] };
  assert.equal(isDisposable(extra, untouched(extra)), false);
});
