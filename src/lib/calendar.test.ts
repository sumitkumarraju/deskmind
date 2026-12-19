import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MAX_EVENTS, cleanAgenda, nameFromEmail, parseCalendar, parseDuration, parseProp, resolveZone, unescapeText, unfold, zonedToUtc } from './calendar.ts';
import { formatUpcoming, isUpcoming, noteAttendees, shellBody, toShell, upcomingNotes } from './calendarNotes.ts';

const NOW = new Date('2026-12-20T12:00:00Z'); // a Sunday
const iso = (ms: number) => new Date(ms).toISOString();
const fixture = (name: string) => readFileSync(new URL(`../../data/fixtures/${name}`, import.meta.url), 'utf8');

const wrap = (...lines: string[]) => ['BEGIN:VCALENDAR', 'VERSION:2.0', ...lines, 'END:VCALENDAR'].join('\r\n');
const ev = (...lines: string[]) => ['BEGIN:VEVENT', ...lines, 'END:VEVENT'];

test('unfold joins continuation lines (space or tab), keeps CRLF and LF files alike', () => {
  assert.deepEqual(unfold('A:one\r\n two\r\n\tthree\r\nB:x'), ['A:onetwothree', 'B:x']);
  assert.deepEqual(unfold('A:1\nB:2\n'), ['A:1', 'B:2', '']);
});

test('unescapeText and parseProp with quoted parameters', () => {
  assert.equal(unescapeText('a\\, b\\; c\\nd\\Ne\\\\f'), 'a, b; c\nd\ne\\f');
  const p = parseProp('ATTENDEE;CN="Mori, Kenji";ROLE=REQ-PARTICIPANT:mailto:kenji@example.com');
  assert.equal(p?.name, 'ATTENDEE');
  assert.equal(p?.params.CN, 'Mori, Kenji');
  assert.equal(p?.value, 'mailto:kenji@example.com');
  assert.equal(parseProp('DTSTART;TZID="a:b":20270101T090000')?.value, '20270101T090000');
  assert.equal(parseProp('no colon'), null);
});

test('Google Calendar export: TZID, attendees, agenda boilerplate cut, weekly RRULE with EXDATE, all-day, cancelled', () => {
  const r = parseCalendar(fixture('google-calendar.ics'), NOW);
  assert.equal(r.truncated, false);
  assert.equal(r.skipped, 2); // the moved standup override and the cancelled event
  assert.equal(r.events.length, 3);
  const [review, standup, offsite] = r.events;

  assert.equal(review.title, 'Release review');
  assert.equal(iso(review.startMs), '2027-01-05T15:00:00.000Z'); // 10:00 New York
  assert.equal(iso(review.endMs!), '2027-01-05T15:30:00.000Z');
  assert.deepEqual(review.attendees, ['Nadia Brooks', 'Kenji Mori', 'Lucia Ferreira']); // no meeting room
  assert.equal(review.agenda, '1. Billing migration status\n2. Finance sign off, rollback plan');

  // Mon/Wed/Fri from Dec 7; Monday Dec 21 is excluded, so the next one is Wednesday Dec 23.
  assert.equal(standup.title, 'Team standup');
  assert.equal(standup.recurring, true);
  assert.equal(iso(standup.startMs), '2026-12-23T14:30:00.000Z');
  assert.deepEqual(standup.attendees, ['Nadia Brooks', 'Omar Haddad']);

  assert.equal(offsite.allDay, true);
  assert.equal(offsite.date, '2026-12-31');
  assert.equal(offsite.agenda, 'Bring your Q1 goals.\nLunch provided.');
});

test('Outlook export: Windows zone name, "Last, First" names, escaped comma, VALARM ignored, Teams footer cut', () => {
  const r = parseCalendar(fixture('outlook.ics'), NOW);
  assert.equal(r.events.length, 1);
  const e = r.events[0];
  assert.equal(e.title, 'Q1 roadmap, owners and dates');
  assert.equal(iso(e.startMs), '2027-01-12T09:00:00.000Z'); // 14:30 India Standard Time
  assert.deepEqual(e.attendees, ['Omar Haddad', 'Lucia Ferreira', 'Priya Nair']);
  assert.equal(e.agenda, 'Walk through the Q1 roadmap and agree owners.');
  assert.equal(e.location, 'Microsoft Teams Meeting');
});

test('Apple Calendar export: monthly last Monday, yearly all-day, ended COUNT series keeps its last date', () => {
  const r = parseCalendar(fixture('apple-calendar.ics'), NOW);
  const [metrics, anniversary, kickoff] = r.events;
  assert.equal(iso(metrics.startMs), '2026-12-28T09:00:00.000Z'); // last Monday of December, 09:00 London (GMT)
  assert.equal(metrics.endMs! - metrics.startMs, 3_600_000); // DURATION:PT1H
  assert.equal(metrics.agenda, 'Numbers; churn; NPS');
  assert.equal(anniversary.allDay, true);
  assert.equal(anniversary.date, '2027-03-01');
  assert.equal(iso(kickoff.startMs), '2026-01-07T15:00:00.000Z');
});

test('time zones: DST in New York, UTC, floating local time, unknown TZID falls back to local', () => {
  const r = parseCalendar(
    wrap(
      ...ev('UID:a', 'SUMMARY:After DST', 'DTSTART;TZID=America/New_York:20270315T093000'),
      ...ev('UID:b', 'SUMMARY:Before DST', 'DTSTART;TZID=America/New_York:20270312T093000'),
      ...ev('UID:c', 'SUMMARY:UTC', 'DTSTART:20270104T080000Z'),
      ...ev('UID:d', 'SUMMARY:Floating', 'DTSTART:20270104T080000'),
      ...ev('UID:e', 'SUMMARY:Unknown zone', 'DTSTART;TZID=Mars Standard Time:20270104T080000'),
      ...ev('UID:f', 'SUMMARY:Kolkata', 'DTSTART;TZID=/mozilla.org/20050126_1/Asia/Kolkata:20270104T080000'),
    ),
    NOW,
  );
  const by = Object.fromEntries(r.events.map((e) => [e.title, e]));
  assert.equal(iso(by['After DST'].startMs), '2027-03-15T13:30:00.000Z');
  assert.equal(iso(by['Before DST'].startMs), '2027-03-12T14:30:00.000Z');
  assert.equal(iso(by.UTC.startMs), '2027-01-04T08:00:00.000Z');
  assert.equal(by.Floating.startMs, new Date(2027, 0, 4, 8).getTime());
  assert.equal(by['Unknown zone'].startMs, new Date(2027, 0, 4, 8).getTime());
  assert.equal(iso(by.Kolkata.startMs), '2027-01-04T02:30:00.000Z');
  assert.equal(resolveZone('Pacific Standard Time'), 'America/Los_Angeles');
  assert.equal(resolveZone('Nowhere'), null);
  // Wall time in the DST gap (02:30 does not exist on Mar 14 2027 in New York) still resolves.
  assert.ok(Number.isFinite(zonedToUtc({ y: 2027, mo: 3, d: 14, h: 2, mi: 30, s: 0 }, 'America/New_York')));
});

test('all-day dates keep their calendar day in any zone', () => {
  const r = parseCalendar(wrap(...ev('UID:x', 'SUMMARY:Holiday', 'DTSTART;VALUE=DATE:20270101', 'DTEND;VALUE=DATE:20270102')), NOW);
  assert.equal(r.events[0].date, '2027-01-01');
  assert.equal(new Date(r.events[0].startMs).getDate(), 1);
});

test('RRULE: daily INTERVAL, UNTIL in the past, weekly by default weekday', () => {
  const r = parseCalendar(
    wrap(
      ...ev('UID:1', 'SUMMARY:Every other day', 'DTSTART:20261201T100000Z', 'RRULE:FREQ=DAILY;INTERVAL=2'),
      ...ev('UID:2', 'SUMMARY:Ended', 'DTSTART:20261101T100000Z', 'RRULE:FREQ=WEEKLY;UNTIL=20261115T235959Z'),
      ...ev('UID:3', 'SUMMARY:Thursdays', 'DTSTART:20261203T160000Z', 'RRULE:FREQ=WEEKLY'),
    ),
    NOW,
  );
  const by = Object.fromEntries(r.events.map((e) => [e.title, e]));
  assert.equal(iso(by['Every other day'].startMs), '2026-12-21T10:00:00.000Z'); // Dec 1, 3, ..., 19, 21
  assert.equal(iso(by.Ended.startMs), '2026-11-15T10:00:00.000Z');
  assert.equal(iso(by.Thursdays.startMs), '2026-12-24T16:00:00.000Z');
});

test('caps at 200 events and skips events without a start', () => {
  const many: string[] = [];
  for (let i = 0; i < MAX_EVENTS + 25; i++) many.push(...ev(`UID:e${i}`, `SUMMARY:Meeting ${i}`, 'DTSTART:20270104T080000Z'));
  const r = parseCalendar(wrap(...many, ...ev('UID:nostart', 'SUMMARY:No start')), NOW);
  assert.equal(r.events.length, MAX_EVENTS);
  assert.equal(r.truncated, true);
});

test('helpers: durations, names from emails, HTML agendas', () => {
  assert.equal(parseDuration('PT45M'), 2_700_000);
  assert.equal(parseDuration('P1DT2H'), 93_600_000);
  assert.equal(parseDuration('P'), null);
  assert.equal(nameFromEmail('nadia.brooks@example.com'), 'Nadia Brooks');
  assert.equal(nameFromEmail('omar_haddad42@example.com'), 'Omar Haddad42');
  assert.equal(cleanAgenda('<ul><li>One</li><li>Two</li></ul>'), '- One\n- Two');
});

test('shell body round-trips attendees without "Name:" lines', () => {
  const [review] = parseCalendar(fixture('google-calendar.ics'), NOW).events;
  const body = shellBody(review, 'en-US');
  assert.ok(!/^[A-Z][a-z]+:/m.test(body.split('\n\n')[0]), body);
  assert.match(body, /^Tue, Jan 5, 2027 · /);
  assert.match(body, /With Nadia Brooks, Kenji Mori and Lucia Ferreira/);
  assert.match(body, /\n\nAgenda\n1\. Billing migration status/);
  assert.deepEqual(noteAttendees(body), ['Nadia Brooks', 'Kenji Mori', 'Lucia Ferreira']);
  assert.deepEqual(noteAttendees('Just a note\nWith love'), ['love']); // only shells are tagged; callers check the tag
});

test('isUpcoming: calendar tag and a future start', () => {
  const now = Date.parse('2026-12-20T12:00:00Z');
  assert.equal(isUpcoming({ tags: ['calendar'], createdAt: '2027-01-05T15:00:00.000Z' }, now), true);
  assert.equal(isUpcoming({ tags: ['calendar'], createdAt: '2026-12-01T15:00:00.000Z' }, now), false);
  assert.equal(isUpcoming({ tags: [], createdAt: '2027-01-05T15:00:00.000Z' }, now), false);
});

test('toShell and upcomingNotes: meeting start becomes createdAt, soonest first', () => {
  const { events } = parseCalendar(fixture('google-calendar.ics'), NOW);
  const shells = events.map((e) => toShell(e, 'en-US'));
  assert.equal(shells[0].createdAt, '2027-01-05T15:00:00.000Z');
  assert.deepEqual(shells[0].tags, ['calendar']);
  const up = upcomingNotes(shells, NOW.getTime());
  assert.deepEqual(up.map((s) => s.title), ['Team standup', 'Planning offsite', 'Release review']);
});

test('formatUpcoming marks all-day shells', () => {
  const { events } = parseCalendar(fixture('google-calendar.ics'), NOW);
  const offsite = toShell(events[2], 'en-US');
  assert.match(formatUpcoming(offsite, 'en-US'), /^Thu, Dec 31 · All day$/);
  assert.match(formatUpcoming(toShell(events[0], 'en-US'), 'en-US'), /^Tue, Jan 5 · /);
});
