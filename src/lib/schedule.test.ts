import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Task } from './persist.ts';
import { isUpcoming, noteAttendees } from './calendarNotes.ts';
import { LATE_MS, defaultStart, dueMeeting, dueTasks, meetingLink, nextStart, planMeeting, type MeetingForm } from './schedule.ts';

const NOW = new Date(2026, 11, 23, 10, 0).getTime();
const form = (over: Partial<MeetingForm> = {}): MeetingForm => ({ title: 'Planning', date: '2026-12-23', time: '11:00', people: 'Priya, Marco, Priya', link: '', kind: 'mic', auto: true, ...over });

test('a planned meeting is an upcoming note with its people and local start time', () => {
  const n = planMeeting(form(), NOW);
  assert.ok(!('error' in n));
  assert.equal(new Date(n.createdAt).getHours(), 11);
  assert.deepEqual(noteAttendees(n.body), ['Priya', 'Marco']);
  assert.equal(n.plan, 'mic');
  assert.ok(isUpcoming(n, NOW));
  assert.ok(!isUpcoming({ ...n, source: 'recording' }, NOW), 'recorded early: it is history, not upcoming');
  assert.ok(!('plan' in planMeeting(form({ auto: false }), NOW)));
});

test('the form refuses a missing name, a past time and an unsafe link', () => {
  for (const bad of [{ title: ' ' }, { time: '' }, { time: '09:00' }, { link: 'javascript:alert(1)' }, { link: 'http://meet.example.com' }, { link: 'nonsense' }]) assert.ok('error' in planMeeting(form(bad), NOW), JSON.stringify(bad));
});

test('the call link is read back from the note', () => {
  const n = planMeeting(form({ kind: 'call', link: 'meet.google.com/abc-defg-hij' }), NOW);
  assert.ok(!('error' in n));
  assert.equal(meetingLink(n.body), 'https://meet.google.com/abc-defg-hij');
  assert.equal(meetingLink('Mon\nWhere Room 4'), null);
});

test('a meeting is due from its start until ten minutes later, and only when planned', () => {
  const at = new Date(NOW).toISOString();
  const a = { id: 'a', createdAt: at, plan: 'mic' as const };
  assert.equal(dueMeeting([a], NOW - 1), null);
  assert.equal(dueMeeting([a], NOW), a);
  assert.equal(dueMeeting([a], NOW + LATE_MS), null);
  assert.equal(dueMeeting([{ id: 'b', createdAt: at }], NOW), null);
  assert.equal(nextStart([a], NOW - 5), NOW);
  assert.equal(nextStart([a], NOW), null);
});

test('tasks due soon are open, dated and soonest first', () => {
  const t = (id: string, due: string | null, status: Task['status'] = 'todo'): Task => ({ id, title: id, status, assignee: null, due, priority: 'medium', sourceNoteId: null, position: 0, notes: '', createdAt: '2026-12-01T00:00:00Z', blockedBy: [] });
  const list = [t('later', '2027-02-01'), t('fri', '2026-12-25'), t('late', '2026-12-20', 'doing'), t('done', '2026-12-24', 'done'), t('none', null)];
  assert.deepEqual(dueTasks(list, '2026-12-30').map((x) => x.id), ['late', 'fri']);
});

test('the suggested time is the next half hour, across midnight too', () => {
  assert.deepEqual(defaultStart(new Date(2026, 11, 23, 10, 3)), { date: '2026-12-23', time: '10:30' });
  assert.deepEqual(defaultStart(new Date(2026, 11, 31, 23, 40)), { date: '2027-01-01', time: '00:00' });
});
