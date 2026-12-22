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
  const make = (kind: SentenceKind): Classifier & { calls: number } => {
    const c = {
      version: 'fake',
      calls: 0,
      predict() {
        c.calls++;
        const probs = { action: 0, decision: 0, question: 0, info: 0, [kind]: 1 } as Record<SentenceKind, number>;
        return { kind, probs, confidence: 1 };
      },
      predictRaw: () => new Float64Array(kinds.length),
    };
    return c;
  };
  const text = "We're going with Postgres for the reporting database.";
  const asDecision = make('decision');
  const asInfo = make('info');
  assert.equal(extractMeeting(text, opts, { classifier: asDecision }).decisions.length, 1);
  assert.equal(extractMeeting(text, opts, { classifier: asInfo }).decisions.length, 0);
  assert.equal(asDecision.calls, 1);
  assert.equal(asInfo.calls, 1);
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

test('makeTitle drops a trailing explanation clause after a comma', () => {
  const names = ['tomas', 'marco'];
  assert.equal(
    makeTitle('Tomas: fix the CSV import crash before the demo, it is blocking two customers.', [], names),
    'Fix the CSV import crash before the demo',
  );
  assert.equal(makeTitle("Rotate the staging keys, it's been six months.", []), 'Rotate the staging keys');
  assert.equal(makeTitle('Marco will renew the domain, which is expiring soon.', [], names), 'Renew the domain');
  assert.equal(makeTitle("Update the FAQ, that's what support keeps linking to.", []), 'Update the FAQ');
  assert.equal(makeTitle('Email the auditor, because the deadline moved.', []), 'Email the auditor');
  assert.equal(makeTitle('Chase the invoices, since finance is closing the month.', []), 'Chase the invoices');
  assert.equal(makeTitle('Tag the tickets, so that support can filter them.', []), 'Tag the tickets');
  assert.equal(makeTitle('fix the build its broken again', []), 'Fix the build its broken again');
  assert.equal(makeTitle('fix the build, its broken again', []), 'Fix the build');
  // Not an explanation: kept.
  assert.equal(makeTitle('Send the deck, the notes and the budget.', []), 'Send the deck, the notes and the budget');
  assert.equal(makeTitle('Review the items since Monday.', []), 'Review the items since Monday');
  // A one-word head is too little to stand alone as a title.
  assert.equal(makeTitle("Approve, it's urgent.", []), "Approve, it's urgent");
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

// ---- post-classifier refinement (general fixes found by end-to-end evaluation) ----

const two = (a: string, b: string) => `Dana: ${a}\nLee: ${b}`;

test('bare acknowledgements and interjections are neither actions nor decisions', () => {
  const r = extractMeeting(
    'Priya: Tomas, can you send the logs?\nTomas: Sure.\nPriya: Great.\nTomas: Yep, no problem.\nMarco: Makes sense.\nAmara: Sounds good, talk soon.',
    opts,
  );
  assert.equal(r.actions.length, 1);
  assert.equal(r.decisions.length, 0);
});

test('in-meeting asks are not tasks; requests with a task verb are', () => {
  assert.equal(extractMeeting('Priya: Can you all hear me okay?', opts).actions.length, 0);
  assert.equal(extractMeeting('Priya: Will you need someone from support for the call?', opts).actions.length, 0);
  const r = extractMeeting('Priya: Tomas, can you get a draft to legal by the 21st?', opts);
  assert.equal(r.actions.length, 1);
  assert.equal(r.actions[0].owner, 'Tomas');
  assert.equal(r.actions[0].due, '2026-12-21');
});

test('headings are not questions; unpunctuated ASR questions are', () => {
  const r = extractMeeting('Customer support\nFacilities\nThe office move is on track.', opts);
  assert.equal(r.questions.length, 0);
  const a = extractMeeting(two('who owns the rollout then', 'not sure yet'), { meetingDate: M });
  assert.equal(a.questions.length, 1);
});

test('policy statements are decisions, not actions', () => {
  const r = extractMeeting('Marco: Okay, going forward we roll back first and debug second.', opts);
  assert.equal(r.actions.length, 0);
  assert.equal(r.decisions.length, 1);
});

test('hedged, past and past-intent sentences are not actions', () => {
  for (const t of [
    'Someone should probably look at the search page eventually.',
    'It was never going to fit anyway.',
    'Nobody has opened that dashboard since spring.',
    'The vendor fixed it on Monday finally.',
  ]) {
    assert.equal(extractMeeting(`Priya: ${t}`, opts).actions.length, 0, t);
  }
});

test('a recap restates earlier actions instead of adding new ones', () => {
  const r = extractMeeting(
    'Priya: Tomas will fix the login crash.\nMarco: I will book the venue.\nPriya: Okay, to recap: Tomas has the login crash and Marco has the venue.',
    opts,
  );
  assert.equal(r.actions.length, 2);
});

test('attendee lines are not actions', () => {
  assert.equal(extractMeeting('Present: Priya, Tomas, Marco, Amara.\nPriya will send the deck.', opts).actions.length, 1);
});

test('ASR first person and possessive "going to" resolve owners', () => {
  const r = extractMeeting(two('ill send the invoice today', 'thanks'), { meetingDate: M, roster: ['Dana Price', 'Lee Wong'] });
  assert.equal(r.actions[0].owner, 'Dana Price');
  const o = extractMeeting("Priya: Omar's going to redo the empty-state icons.", { meetingDate: M, roster: [...ROSTER, 'Omar Haddad'] });
  assert.equal(o.actions[0].owner, 'Omar Haddad');
  assert.equal(o.actions[0].title, 'Redo the empty-state icons');
});

test('titles drop lowercase names, leading chatter and third-person inflection', () => {
  const roster = ['Dana Price', 'Lee Wong'];
  const r = extractMeeting(two('lee will review the doc', 'yeah thats easy ill do the export tomorrow'), { meetingDate: M, roster });
  assert.deepEqual(r.actions.map((a) => a.title), ['Review the doc', 'Do the export']);
  assert.deepEqual(r.actions.map((a) => a.owner), ['Lee Wong', 'Lee Wong']);
  const n = extractMeeting('Launch prep\nAmara drafts the FAQ.\nDecommission the old FTP server by Friday.', opts);
  assert.deepEqual(n.actions.map((a) => [a.title, a.owner]), [['Draft the FAQ', 'Amara'], ['Decommission the old FTP server', null]]);
});

test('generic one-word titles never merge in dedupe', () => {
  const r = extractMeeting('Priya: Tomas, can you review it?\nTomas: Sure.\nPriya: And Marco will review it.', opts);
  assert.equal(r.actions.length, 2);
});

test('"recap" as a noun does not suppress actions; a give/get request is a task', () => {
  const r = extractMeeting('Priya: Marco will send the recap tomorrow.\nTomas: Amara, can you give Northwind a heads-up by email today?', opts);
  assert.deepEqual(r.actions.map((a) => a.owner), ['Marco', 'Amara']);
});

test('tasks that differ only in a number stay apart; a restatement still merges', () => {
  const r = extractMeeting('Priya will send invoice number 41 to finance by Friday.\nPriya will send invoice number 42 to finance by Friday.', opts);
  assert.deepEqual(r.actions.map((a) => a.title), ['Send invoice number 41 to finance', 'Send invoice number 42 to finance']);
  assert.equal(extractMeeting('Priya will send invoice 41 to finance.\nPriya will send the invoice to finance by Friday.', opts).actions.length, 1);
});

test('a refusal is not a task', () => {
  assert.equal(extractMeeting('Priya: I will not send the report.', opts).actions.length, 0);
  assert.equal(extractMeeting("Priya: I won't forget to send the report.", opts).actions.length, 1);
});

test('an open Markdown checkbox is not part of the title', () => {
  assert.deepEqual(extractMeeting('- [ ] Call the bank by Friday\n- [ ] Update the docs', opts).actions.map((a) => a.title), ['Call the bank', 'Update the docs']);
});
