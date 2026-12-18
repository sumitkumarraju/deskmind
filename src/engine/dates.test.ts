import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addDays,
  findAllDues,
  findDue,
  formatIso,
  lastDayOfMonth,
  parseIsoDate,
  todayIso,
  weekday,
  type DateLocale,
} from './dates.ts';

// Fixed meeting dates (see plan 01-02).
const W = '2026-12-16'; // Wednesday
const F = '2026-12-18'; // Friday
const Mo = '2026-12-14'; // Monday
const Su = '2026-12-20'; // Sunday
const J31 = '2027-01-31'; // Sunday, last day of January
const F28 = '2027-02-28'; // Sunday, 2027 is not a leap year
const D31 = '2026-12-31'; // Thursday

const due = (text: string, m: string, locale?: DateLocale) => findDue(text, m, locale)?.iso ?? null;
const conf = (text: string, m: string, locale?: DateLocale) => findDue(text, m, locale)?.confidence ?? null;

function cases(m: string, rows: [string, string | null][]) {
  for (const [text, iso] of rows) assert.equal(due(text, m), iso, `${JSON.stringify(text)} @ ${m}`);
}

test('civil-date helpers', () => {
  assert.deepEqual(parseIsoDate('2026-12-16'), { y: 2026, m: 12, d: 16 });
  assert.equal(parseIsoDate('2026-02-30'), null);
  assert.equal(parseIsoDate('2026-13-01'), null);
  assert.equal(parseIsoDate('2026-1-01'), null);
  assert.equal(formatIso(addDays({ y: 2026, m: 12, d: 31 }, 1)), '2027-01-01');
  assert.equal(formatIso(addDays({ y: 2027, m: 3, d: 1 }, -1)), '2027-02-28');
  assert.equal(weekday({ y: 2026, m: 12, d: 16 }), 3);
  assert.equal(lastDayOfMonth(2028, 2), 29);
  assert.equal(lastDayOfMonth(2027, 2), 28);
});

test('todayIso reads the local calendar date', () => {
  const now = new Date(2026, 11, 18, 23, 30);
  assert.equal(todayIso(now), '2026-12-18');
  const early = new Date(2026, 11, 18, 0, 5);
  assert.equal(todayIso(early), '2026-12-18');
});

test('today, tonight, EOD, COB, end of day', () => {
  cases(W, [
    ['today', '2026-12-16'],
    ['tonight', '2026-12-16'],
    ['EOD', '2026-12-16'],
    ['by COB', '2026-12-16'],
    ['by end of day', '2026-12-16'],
    ['by the end of the day', '2026-12-16'],
  ]);
  assert.equal(conf('today', W), 0.95);
});

test('tomorrow, tmrw, day after tomorrow', () => {
  cases(W, [
    ['tomorrow', '2026-12-17'],
    ['tmrw', '2026-12-17'],
    ['the day after tomorrow', '2026-12-18'],
    ['day after tomorrow', '2026-12-18'],
  ]);
});

test('by <weekday>', () => {
  assert.equal(due('by Friday', W), '2026-12-18');
  assert.equal(conf('by Friday', W), 0.8);
  assert.equal(due('by Friday', F), '2026-12-25');
  assert.equal(conf('by Friday', F), 0.6);
  assert.equal(due('on Thurs', W), '2026-12-17');
});

test('this <weekday>', () => {
  assert.equal(due('this Friday', W), '2026-12-18');
  assert.equal(due('this Monday', W), '2026-12-21');
  assert.equal(due('this Friday', F), '2026-12-18');
});

test('next Friday', () => {
  assert.equal(due('next Friday', W), '2026-12-25');
  assert.equal(conf('next Friday', W), 0.65);
  assert.equal(due('next Friday', Mo), '2026-12-25');
});

test('weekday with time of day', () => {
  assert.equal(due('Friday afternoon', W), '2026-12-18');
  assert.equal(due('by Friday EOD', W), '2026-12-18');
  assert.equal(findDue('send it by Friday morning please', W)?.phrase, 'by Friday morning');
});

test('end of week, EOW, this week, next week', () => {
  cases(W, [
    ['end of week', '2026-12-18'],
    ['EOW', '2026-12-18'],
    ['by the end of the week', '2026-12-18'],
    ['this week', '2026-12-18'],
    ['end of next week', '2026-12-25'],
    ['next week', '2026-12-21'],
  ]);
  assert.equal(due('end of week', Su), '2026-12-25');
  assert.equal(conf('next week', W), 0.7);
});

test('end of month, quarter, Q1..Q4', () => {
  cases(W, [
    ['end of month', '2026-12-31'],
    ['EOM', '2026-12-31'],
    ['end of next month', '2027-01-31'],
    ['end of quarter', '2026-12-31'],
    ['EOQ', '2026-12-31'],
    ['Q1', '2027-03-31'],
    ['Q4', '2026-12-31'],
    ['Q2 2027', '2027-06-30'],
  ]);
  assert.equal(due('end of month', D31), '2026-12-31');
});

test('in N days / weeks, within N days', () => {
  cases(W, [
    ['in 3 days', '2026-12-19'],
    ['in two weeks', '2026-12-30'],
    ['in a week', '2026-12-23'],
    ['in a couple of days', '2026-12-18'],
    ['in a few days', '2026-12-19'],
    ['within 5 days', '2026-12-21'],
  ]);
  assert.equal(conf('in 3 days', W), 0.9);
  assert.equal(conf('in a couple of days', W), 0.7);
  assert.equal(conf('in a few days', W), 0.5);
  assert.equal(conf('within 5 days', W), 0.85);
});

test('by the 5th', () => {
  assert.equal(due('by the 5th', W), '2027-01-05');
  assert.equal(due('by the 21st', W), '2026-12-21');
  assert.equal(due('by the 30th', J31), '2027-02-28');
});

test('month-name dates', () => {
  cases(W, [
    ['Jan 5', '2027-01-05'],
    ['5 Jan', '2027-01-05'],
    ['January 5th', '2027-01-05'],
    ['the 5th of January', '2027-01-05'],
    ['Jan. 5', '2027-01-05'],
    ['Sept 5', '2027-09-05'],
    ['Dec 10', '2026-12-10'],
    ['Dec 3', '2027-12-03'],
    ['Jan 5, 2027', '2027-01-05'],
    ['5 Jan 2027', '2027-01-05'],
  ]);
  assert.equal(conf('Jan 5, 2027', W), 0.95);
  assert.equal(conf('Jan 5', W), 0.9);
});

test('slash and ISO dates with locale', () => {
  assert.equal(due('1/5', W), '2027-01-05');
  assert.equal(conf('1/5', W), 0.75);
  assert.equal(due('1/5', W, 'en-GB'), '2027-05-01');
  assert.equal(due('13/1', W), '2027-01-13');
  assert.equal(due('13/1', W, 'en-GB'), '2027-01-13');
  assert.equal(conf('13/1', W), 0.9);
  assert.equal(due('1/5/27', W), '2027-01-05');
  assert.equal(due('1/5/2027', W), '2027-01-05');
  assert.equal(conf('1/5/2027', W), 0.85);
  assert.equal(due('2027-01-05', W), '2027-01-05');
  assert.equal(conf('2027-01-05', W), 0.99);
});

test('Feb 29 in a non-leap year is invalid', () => {
  assert.equal(due('Feb 29', F28), null);
});

test('guards: past tense and non-date phrases produce no due date', () => {
  const rows = [
    'last Monday',
    'yesterday',
    'two days ago',
    'since Friday',
    'we shipped it on Monday',
    'we are up 24/7',
    'split it 50/50',
    'n/a',
    '1/2 of the budget',
    'docs and/or slides',
    'v1/2',
    'at 10:30',
    'meet at 3.30pm',
    'it is 99% done',
    'we have 5k users',
  ];
  for (const r of rows) assert.equal(findDue(r, W), null, r);
});

test('bare weekday mid-sentence without a cue is not a due date', () => {
  assert.equal(findDue('Friday standup is moved to the big room', W), null);
});

test('phrase span includes the cue word', () => {
  const text = 'Priya will send it by Friday.';
  const m = findDue(text, W);
  assert.ok(m);
  assert.equal(text.slice(m.phraseStart, m.phraseEnd), 'by Friday');
  assert.equal(m.phrase, 'by Friday');
});

test('findAllDues returns sorted non-overlapping matches', () => {
  const text = 'send it tomorrow and the recap by Friday';
  const all = findAllDues(text, W);
  assert.deepEqual(
    all.map((m) => [m.phrase, m.iso]),
    [
      ['tomorrow', '2026-12-17'],
      ['by Friday', '2026-12-18'],
    ],
  );
  for (let i = 1; i < all.length; i++) assert.ok(all[i].phraseStart >= all[i - 1].phraseEnd);
  // findDue picks highest confidence (tomorrow 0.95 > Friday 0.8)
  assert.equal(findDue(text, W)?.iso, '2026-12-17');
});

test('tomorrow EOD is one phrase resolving to tomorrow', () => {
  const all = findAllDues('due by tomorrow EOD', W);
  assert.equal(all.length, 1);
  assert.equal(all[0].phrase, 'due by tomorrow EOD');
  assert.equal(all[0].iso, '2026-12-17');
});

test('invalid meeting date yields no matches', () => {
  assert.deepEqual(findAllDues('tomorrow', 'not-a-date'), []);
});

test('200 KB adversarial input stays fast', () => {
  const inputs = [
    'by '.repeat(70_000),
    '1/'.repeat(100_000) + '1',
    '9'.repeat(50_000) + ' by Friday ' + '9'.repeat(50_000),
    'in a couple of '.repeat(14_000),
    'end of the '.repeat(20_000),
  ];
  for (const s of inputs) {
    const t0 = performance.now();
    findAllDues(s, W);
    const ms = performance.now() - t0;
    assert.ok(ms < 500, `took ${ms.toFixed(1)} ms for input starting ${JSON.stringify(s.slice(0, 20))}`);
  }
});

// One registered test per convention row and per guard, so a regression names the exact phrase.
const TABLE: [string, string, string | null, DateLocale?][] = [
  ['tonight', W, '2026-12-16'],
  ['tomorrow', W, '2026-12-17'],
  ['by Friday', W, '2026-12-18'],
  ['by Friday', F, '2026-12-25'],
  ['this Monday', W, '2026-12-21'],
  ['next Friday', Mo, '2026-12-25'],
  ['end of week', Su, '2026-12-25'],
  ['end of next week', W, '2026-12-25'],
  ['end of month', D31, '2026-12-31'],
  ['end of quarter', W, '2026-12-31'],
  ['Q1', W, '2027-03-31'],
  ['in two weeks', W, '2026-12-30'],
  ['within 5 days', W, '2026-12-21'],
  ['by the 5th', W, '2027-01-05'],
  ['by the 30th', J31, '2027-02-28'],
  ['the 5th of January', W, '2027-01-05'],
  ['Dec 3', W, '2027-12-03'],
  ['1/5', W, '2027-01-05', 'en-US'],
  ['1/5', W, '2027-05-01', 'en-GB'],
  ['1/5/27', W, '2027-01-05'],
  ['Feb 29', F28, null],
  ['last Monday', W, null],
  ['yesterday', W, null],
  ['two days ago', W, null],
  ['since Friday', W, null],
  ['we shipped it on Monday', W, null],
  ['24/7', W, null],
  ['50/50', W, null],
  ['n/a', W, null],
  ['1/2 of the budget', W, null],
  ['and/or', W, null],
  ['v1/2', W, null],
  ['at 10:30', W, null],
  ['3.30pm', W, null],
  ['99% done', W, null],
  ['5k users', W, null],
];
for (const [text, m, iso, locale] of TABLE) {
  test(`table: ${JSON.stringify(text)} @ ${m}${locale ? ` ${locale}` : ''} -> ${iso}`, () => {
    assert.equal(due(text, m, locale), iso);
  });
}
