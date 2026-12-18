import { test } from 'node:test';
import assert from 'node:assert/strict';
import { driftAgainst, findDrift, type DriftNote } from './drift.ts';

function note(noteId: string, date: string, ...texts: string[]): DriftNote {
  let pos = 0;
  return {
    noteId,
    title: `Note ${noteId}`,
    date,
    decisions: texts.map((text) => {
      const d = { text, start: pos, end: pos + text.length };
      pos += text.length + 1;
      return d;
    }),
  };
}

const SENDGRID = 'We decided to go with SendGrid for transactional email.';
const POSTMARK = "We'll go with Postmark for transactional email.";

test('different chosen option on the same topic is drift', () => {
  const pairs = findDrift([note('n1', '2026-12-12', SENDGRID), note('n2', '2026-12-19', POSTMARK)]);
  assert.equal(pairs.length, 1);
  const p = pairs[0];
  assert.equal(p.reason, 'option');
  assert.match(p.then.text, /SendGrid/);
  assert.match(p.now.text, /Postmark/);
  assert.equal(p.then.date, '2026-12-12');
  assert.equal(p.now.noteId, 'n2');
  assert.equal(p.id, 'n1:0>n2:0');
  assert.ok(p.topic.includes('email'));
});

test('order of input does not matter; older date is "then"', () => {
  const pairs = findDrift([note('n2', '2026-12-19', POSTMARK), note('n1', '2026-12-12', SENDGRID)]);
  assert.equal(pairs.length, 1);
  assert.equal(pairs[0].then.noteId, 'n1');
});

test('reversal cue on the same topic is drift', () => {
  const pairs = findDrift([
    note('n1', '2026-12-01', 'We agreed to ship the weekly digest email to all customers.'),
    note('n2', '2026-12-08', 'We will drop the weekly digest email for customers.'),
  ]);
  assert.equal(pairs.length, 1);
  assert.equal(pairs[0].reason, 'reversal');
});

test('negation flip on the same topic is drift', () => {
  const pairs = findDrift([
    note('n1', '2026-12-01', 'We will keep the free tier at three seats.'),
    note('n2', '2026-12-08', 'We will not keep the free tier.'),
  ]);
  assert.equal(pairs.length, 1);
  assert.equal(pairs[0].reason, 'negation');
});

test('negative: unrelated decisions are not drift', () => {
  assert.deepEqual(findDrift([note('n1', '2026-12-01', 'Go with Postmark for email.'), note('n2', '2026-12-08', 'Go with Figma for design mocks.')]), []);
});

test('negative: the same decision repeated is not drift', () => {
  assert.deepEqual(findDrift([note('n1', '2026-12-01', SENDGRID), note('n2', '2026-12-08', SENDGRID)]), []);
});

test('negative: two decisions in the same note are not drift', () => {
  assert.deepEqual(findDrift([note('n1', '2026-12-01', SENDGRID, POSTMARK)]), []);
});

test('only the most recent conflicting older decision is kept', () => {
  const pairs = findDrift([
    note('n1', '2026-12-01', 'We chose Mailgun for transactional email.'),
    note('n2', '2026-12-05', SENDGRID),
    note('n3', '2026-12-10', POSTMARK),
  ]);
  const forN3 = pairs.filter((p) => p.now.noteId === 'n3');
  assert.equal(forN3.length, 1);
  assert.equal(forN3[0].then.noteId, 'n2');
});

test('driftAgainst checks a fresh decision against past notes', () => {
  const p = driftAgainst(POSTMARK, '2026-12-19', 'new', [note('n1', '2026-12-12', SENDGRID)]);
  assert.ok(p);
  assert.equal(p.then.noteId, 'n1');
  assert.equal(p.now.noteId, 'new');
  assert.equal(p.reason, 'option');
  assert.equal(driftAgainst('Go with Figma for design mocks.', '2026-12-19', 'new', [note('n1', '2026-12-12', SENDGRID)]), null);
});

test('driftAgainst ignores decisions from the same note', () => {
  assert.equal(driftAgainst(POSTMARK, '2026-12-19', 'n1', [note('n1', '2026-12-12', SENDGRID)]), null);
});
