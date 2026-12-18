import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dedupeActions, extractMeeting, makeTitle } from './extract.ts';
import { MAX_INPUT_CHARS, type Action, type SentenceKind } from './types.ts';
import { todayIso } from './dates.ts';
import type { Classifier } from './model.ts';

const M = '2026-12-17'; // Thursday
const ROSTER = ['Priya', 'Tomas', 'Marco', 'Amara'];
const opts = { meetingDate: M, roster: ROSTER };

// Same text as SAMPLE_MEETING in src/lib/store.ts (kept inline so the test does not touch localStorage).
const SAMPLE_MEETING = `Weekly product sync, Thursday.

Good energy after the Acorn pilot call. We agreed to keep the free tier at three seats.
Priya will send the revised pricing deck to Acorn by Friday.
Tomas: fix the CSV import crash before the demo, it is blocking two customers.
Marco should book the venue for the January offsite by next week.
@Amara draft the onboarding email sequence.
We'll go with Postmark for transactional email.`;

function assertDisjoint(input: string, r: { actions: { start: number; end: number }[]; decisions: { start: number; end: number }[] }) {
  const spans = [...r.actions, ...r.decisions].sort((a, b) => a.start - b.start);
  for (let i = 0; i < spans.length; i++) {
    assert.ok(spans[i].start >= 0 && spans[i].end <= input.length && spans[i].start < spans[i].end, 'span in range');
    if (i > 0) assert.ok(spans[i].start >= spans[i - 1].end, 'spans do not overlap');
  }
}

test('ports the old single-line case: owner, due, title, priority', () => {
  const r = extractMeeting('Priya will send the revised pricing deck to Acorn by Friday.', opts);
  assert.equal(r.actions.length, 1);
  const a = r.actions[0];
  assert.equal(a.title, 'Send the revised pricing deck to Acorn');
  assert.equal(a.owner, 'Priya');
  assert.equal(a.ownerSource, 'explicit');
  assert.equal(a.due, '2026-12-18');
  assert.equal(a.duePhrase, 'by Friday');
  assert.equal(a.priority, 'high'); // due within one day (D-10)
});

test('separates decisions from actions and keeps asap in the title', () => {
  const r = extractMeeting('Good sync today. We agreed to drop the Android beta. @tomas fix the login crash asap.', opts);
  assert.equal(r.decisions.length, 1);
  assert.equal(r.actions.length, 1);
  assert.equal(r.actions[0].owner, 'Tomas');
  assert.equal(r.actions[0].ownerSource, 'mention');
  assert.equal(r.actions[0].priority, 'high');
  assert.equal(r.actions[0].title, 'Fix the login crash asap');
});

test('ignores heading and chatter lines', () => {
  const r = extractMeeting(
    'Thursday design review.\nGood energy after the Acorn pilot call.\nWe need to update the roadmap slides.\nSchedule the security review with IT.',
    opts,
  );
  assert.deepEqual(
    r.actions.map((a) => a.title),
    ['Update the roadmap slides', 'Schedule the security review with IT'],
  );
});

test('reports raw spans for a labelled line', () => {
  const text = 'Intro.\nMarco: book the venue for the offsite.';
  const r = extractMeeting(text, opts);
  assert.equal(r.actions.length, 1);
  const a = r.actions[0];
  assert.ok(['book the venue for the offsite.', 'Marco: book the venue for the offsite.'].includes(text.slice(a.start, a.end)));
  assert.equal(a.title, 'Book the venue for the offsite');
  assert.equal(a.owner, 'Marco');
});

test('SAMPLE_MEETING: owners, dates, priorities and decisions', () => {
  const r = extractMeeting(SAMPLE_MEETING, opts);
  const by = (o: string) => r.actions.find((a) => a.owner === o);
  assert.equal(by('Priya')?.due, '2026-12-18');
  assert.equal(by('Tomas')?.priority, 'high');
  assert.equal(by('Marco')?.due, '2026-12-21');
  assert.equal(by('Amara')?.ownerSource, 'mention');
  const dec = r.decisions.map((d) => d.text);
  assert.ok(dec.includes('We agreed to keep the free tier at three seats'), dec.join(' | '));
  assert.ok(dec.includes("We'll go with Postmark for transactional email"), dec.join(' | '));
  assertDisjoint(SAMPLE_MEETING, r);
});

test('one sentence with two actions gives two tasks with disjoint spans', () => {
  const text = 'Priya will send the deck and Tomas will fix the crash.';
  const r = extractMeeting(text, opts);
  assert.equal(r.actions.length, 2);
  assert.deepEqual(r.actions.map((a) => a.owner), ['Priya', 'Tomas']);
  assert.ok(r.actions[0].end <= r.actions[1].start);
  assertDisjoint(text, r);
});

test('a right clause without its own agent inherits the owner; due stays in its clause', () => {
  const r = extractMeeting("Priya: I'll draft it and also book the room by Monday.\nTomas: Thanks.", opts);
  assert.equal(r.actions.length, 2);
  assert.deepEqual(r.actions.map((a) => a.owner), ['Priya', 'Priya']);
  assert.equal(r.actions[0].due, null);
  assert.equal(r.actions[1].due, '2026-12-21');
});

test('a restated action merges into the first occurrence (D-09)', () => {
  const text = 'Priya will send the pricing deck by Friday.\nThe demo went well.\nPriya will send over the pricing deck.';
  const r = extractMeeting(text, opts);
  assert.equal(r.actions.length, 1);
  assert.equal(r.actions[0].start, 0);
  assert.equal(r.actions[0].due, '2026-12-18');
});

test('vocative request resolves to the named person', () => {
  const r = extractMeeting('Priya: Marco, can you book the venue?\nMarco: Sure.', opts);
  const a = r.actions.find((x) => /venue/.test(x.title));
  assert.ok(a);
  assert.equal(a.owner, 'Marco');
  assert.equal(a.ownerSource, 'pronoun');
});

test('two-party "you" is the other speaker', () => {
  const r = extractMeeting('Priya: can you send me the logs?\nTomas: yes', opts);
  const a = r.actions.find((x) => /logs/.test(x.title));
  assert.ok(a);
  assert.equal(a.owner, 'Tomas');
});

test('every sentence has a kind, calibrated probs and an exact raw span', () => {
  const r = extractMeeting(SAMPLE_MEETING, opts);
  assert.ok(r.sentences.length >= 8);
  for (const s of r.sentences) {
    const sum = Object.values(s.probs).reduce((x, y) => x + y, 0);
    assert.ok(Math.abs(sum - 1) < 1e-6);
    assert.equal(s.confidence, Math.max(...Object.values(s.probs)));
    assert.equal(s.probs[s.kind], s.confidence);
    assert.equal(SAMPLE_MEETING.slice(s.start, s.end), s.text);
  }
});

test('spans are sorted, in range and non-overlapping on a VTT transcript', () => {
  const vtt = `WEBVTT

1
00:00:01.000 --> 00:00:04.000
Priya: Morning. I'll send the deck by Friday and Tomas will fix the crash.

2
00:00:05.000 --> 00:00:08.000
Tomas: Sure. We agreed to drop the beta. Marco, can you book the room?
`;
  const r = extractMeeting(vtt, opts);
  assert.equal(r.format, 'vtt');
  assert.ok(r.actions.length >= 3);
  assertDisjoint(vtt, r);
  for (const a of r.actions) assert.ok(vtt.slice(a.start, a.end).length > 0);
});

test('empty input gives empty arrays', () => {
  const r = extractMeeting('', opts);
  assert.deepEqual([r.turns.length, r.sentences.length, r.actions.length, r.decisions.length, r.questions.length], [0, 0, 0, 0, 0]);
  assert.equal(r.stats.words, 0);
  assert.equal(r.stats.truncated, false);
});

test('input over MAX_INPUT_CHARS is truncated without throwing', () => {
  const big = 'Priya will send the deck. '.repeat(Math.ceil((MAX_INPUT_CHARS + 10) / 26));
  const r = extractMeeting(big, opts);
  assert.equal(r.stats.truncated, true);
  assert.ok(r.stats.chars <= MAX_INPUT_CHARS);
});

test('an invalid or missing meeting date falls back to today', () => {
  const a = extractMeeting('Priya will send the deck tomorrow.', { roster: ROSTER, meetingDate: '2026-13-45' });
  const b = extractMeeting('Priya will send the deck tomorrow.', { roster: ROSTER });
  assert.equal(a.actions.length, 1);
  assert.equal(b.actions.length, 1);
  const t = todayIso();
  const tomorrow = new Date(Date.UTC(Number(t.slice(0, 4)), Number(t.slice(5, 7)) - 1, Number(t.slice(8, 10)) + 1)).toISOString().slice(0, 10);
  assert.equal(a.actions[0].due, tomorrow);
  assert.equal(b.actions[0].due, tomorrow);
});

test('an injected classifier is used instead of the bundled one', () => {
  const kinds: SentenceKind[] = ['action', 'decision', 'question', 'info'];
  let calls = 0;
  const fake: Classifier = {
    version: 'fake',
    predict() {
      calls++;
      const probs = { action: 0, decision: 0, question: 1, info: 0 };
      return { kind: 'question', probs, confidence: 1 };
    },
    predictRaw: () => new Float64Array(kinds.length),
  };
  const r = extractMeeting('The deck looks good.', opts, { classifier: fake });
  assert.equal(calls, 1);
  assert.equal(r.sentences[0].kind, 'question');
  assert.equal(r.questions.length, 1);
  assert.equal(r.actions.length, 0);
});

test('rule cues promote clear requests the classifier is unsure about, and skip hedges', () => {
  const r = extractMeeting('Marco should book the venue for the January offsite by next week.', opts);
  assert.equal(r.actions.length, 1);
  assert.equal(r.actions[0].owner, 'Marco');
  for (const neg of ['You should always back up the database.', 'We could maybe look at caching at some point.', 'I sent the deck yesterday.', 'If legal pushes back, we might have to redo the contract.']) {
    assert.equal(extractMeeting(neg, opts).actions.length, 0, neg);
  }
});

test('works without a roster: speaker labels become the roster', () => {
  const r = extractMeeting("Dana: I'll send the notes tonight.\nLee: Dana, can you also book the room?", { meetingDate: M });
  assert.deepEqual(r.actions.map((a) => a.owner), ['Dana', 'Dana']);
});

test('makeTitle strips prefixes, fillers, cut spans and tags', () => {
  assert.equal(makeTitle('Okay so I think we need to update the roadmap slides, right?', []), 'Update the roadmap slides');
  assert.equal(makeTitle('Action item: Priya to email legal', []), 'Email legal');
  const cut = (s: string, part: string) => [{ start: s.indexOf(part), end: s.indexOf(part) + part.length }];
  const g = '- @grace can you check contrast by Friday?';
  assert.equal(makeTitle(g, cut(g, 'by Friday')), 'Check contrast');
  const l = 'Can you send the logs, Marco?';
  assert.equal(makeTitle(l, cut(l, ', Marco')), 'Send the logs');
  assert.equal(makeTitle('Will will take the migration.', []), 'Take the migration');
  assert.equal(makeTitle('...', []), '...');
});

test('dedupeActions merges by Jaccard >= 0.6 with compatible owners only', () => {
  const base: Action = {
    title: '', text: '', owner: null, ownerSource: null, due: null, duePhrase: null, dueConfidence: null,
    priority: 'low', confidence: 0.5, start: 0, end: 1, turnIndex: 0,
  };
  const a = { ...base, title: 'Send the pricing deck', owner: 'Priya', ownerSource: 'explicit' as const, start: 0, end: 10 };
  const b = { ...base, title: 'Send over the pricing deck', due: '2026-12-18', duePhrase: 'by Friday', dueConfidence: 0.8, priority: 'high' as const, confidence: 0.9, start: 20, end: 30 };
  const c = { ...base, title: 'Send the pricing deck', owner: 'Tomas', ownerSource: 'explicit' as const, start: 40, end: 50 };
  const out = dedupeActions([a, b, c]);
  assert.equal(out.length, 2);
  assert.equal(out[0].owner, 'Priya');
  assert.equal(out[0].due, '2026-12-18');
  assert.equal(out[0].priority, 'high');
  assert.equal(out[0].confidence, 0.9);
  assert.equal(out[1].owner, 'Tomas');
});
