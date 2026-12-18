import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  damerauLevenshtein,
  findNames,
  jaroWinkler,
  matchRoster,
  matchSpeaker,
  normalizeName,
  resolveOwner,
  type OwnerContext,
} from './people.ts';

const R = [
  'Priya Patel',
  'Tomas Silva',
  'José Ramírez',
  'Alexandra Chen',
  'Will Turner',
  'Marco Rossi',
  'Amara Okafor',
  'Sam Lee',
  'Samuel Ortiz',
] as const;

const ctx = (over: Partial<OwnerContext> = {}): OwnerContext => ({
  speaker: 'Priya Patel',
  previousSpeaker: null,
  previousTurnText: null,
  speakerCount: 4,
  roster: R,
  ...over,
});

// --- normalizeName -----------------------------------------------------------

test('normalizeName strips @, possessives, diacritics, case and whitespace', () => {
  assert.equal(normalizeName('@Priya'), 'priya');
  assert.equal(normalizeName("Priya's"), 'priya');
  assert.equal(normalizeName('Priya’s'), 'priya');
  assert.equal(normalizeName('José'), 'jose');
  assert.equal(normalizeName('  TOMAS  '), 'tomas');
  assert.equal(normalizeName("James'"), 'james');
});

// --- similarity ---------------------------------------------------------------

test('jaroWinkler basics', () => {
  assert.equal(jaroWinkler('marco', 'marco'), 1);
  assert.equal(jaroWinkler('', 'x'), 0);
  assert.ok(jaroWinkler('marc', 'marco') >= 0.9);
  assert.ok(jaroWinkler('martha', 'marhta') > 0.95);
});

test('damerauLevenshtein counts transpositions as one edit', () => {
  assert.equal(damerauLevenshtein('priya', 'priya'), 0);
  assert.equal(damerauLevenshtein('priyaa', 'priya'), 1);
  assert.equal(damerauLevenshtein('pirya', 'priya'), 1);
  assert.ok(damerauLevenshtein('a', 'abcdef') > 2);
});

// --- matchRoster ---------------------------------------------------------------

const ROSTER_CASES: [string, string | null][] = [
  ['priya', 'Priya Patel'],
  ['Patel', 'Priya Patel'],
  ['Jose', 'José Ramírez'],
  ['Priyaa', 'Priya Patel'],
  ['Tomás', 'Tomas Silva'],
  ['Alex', 'Alexandra Chen'],
  ['Sam', 'Sam Lee'],
  ['Sammy', null],
  ['Bo', null],
  ['Marc', 'Marco Rossi'],
  ['priya patel', 'Priya Patel'],
  ['Dana', null],
];
for (const [q, want] of ROSTER_CASES) {
  test(`matchRoster(${JSON.stringify(q)}) -> ${want}`, () => {
    assert.equal(matchRoster(q, R), want);
  });
}

test('matchRoster works with the app first-name roster', () => {
  const app = ['Priya', 'Tomas', 'Marco', 'Amara'];
  assert.equal(matchRoster('@tomas', app), 'Tomas');
  assert.equal(matchRoster("Amara's", app), 'Amara');
  assert.equal(matchRoster('Thomas', app), 'Tomas');
});

// --- matchSpeaker --------------------------------------------------------------

const SPEAKER_CASES: [string, string][] = [
  ['Priya Patel (She/Her)', 'Priya Patel'],
  ['priya.patel@corp.com', 'Priya Patel'],
  ['Tomas Silva (Guest)', 'Tomas Silva'],
  ['Speaker 1', 'Speaker 1'],
  ['Dana Fox', 'Dana Fox'],
];
for (const [label, want] of SPEAKER_CASES) {
  test(`matchSpeaker(${JSON.stringify(label)}) -> ${want}`, () => {
    assert.equal(matchSpeaker(label, R), want);
  });
}

// --- findNames -----------------------------------------------------------------

test('findNames finds @mentions and possessives with spans', () => {
  const text = "Can you ping @tomas and Priya's team?";
  const got = findNames(text, R);
  assert.deepEqual(
    got.map((n) => [n.name, n.mention]),
    [
      ['Tomas Silva', true],
      ['Priya Patel', false],
    ],
  );
  assert.equal(text.slice(got[0].start, got[0].end), '@tomas');
  assert.equal(text.slice(got[1].start, got[1].end), "Priya's");
});

test('findNames: modal "Will" at sentence start is not a name', () => {
  assert.deepEqual(findNames('Will send it tomorrow?', R), []);
});

test('findNames: "Will will send it tomorrow" has one mention at index 0', () => {
  const got = findNames('Will will send it tomorrow', R);
  assert.equal(got.length, 1);
  assert.equal(got[0].name, 'Will Turner');
  assert.equal(got[0].start, 0);
});

test('findNames: "I will ask Will" finds the last token', () => {
  const text = 'I will ask Will';
  const got = findNames(text, R);
  assert.equal(got.length, 1);
  assert.equal(got[0].name, 'Will Turner');
  assert.equal(got[0].start, text.lastIndexOf('Will'));
});

test('findNames matches full names as one mention', () => {
  const got = findNames('Ask Marco Rossi about it', R);
  assert.equal(got.length, 1);
  assert.equal(got[0].raw, 'Marco Rossi');
});

// --- resolveOwner ----------------------------------------------------------------

test("I'll -> speaker", () => {
  assert.deepEqual(resolveOwner("I'll send the deck", ctx()), { owner: 'Priya Patel', source: 'pronoun', confidence: 0.9 });
});

test('let me -> speaker', () => {
  assert.equal(resolveOwner('let me check with legal', ctx()).owner, 'Priya Patel');
});

test('my action -> speaker', () => {
  const r = resolveOwner('my action: update the doc', ctx());
  assert.equal(r.owner, 'Priya Patel');
  assert.equal(r.source, 'pronoun');
});

test('explicit name agent beats the speaker (Pitfall 6)', () => {
  assert.deepEqual(resolveOwner('Tomas will fix the crash', ctx()), { owner: 'Tomas Silva', source: 'explicit', confidence: 0.95 });
});

test('label-style prefix inside text is explicit', () => {
  const r = resolveOwner('Tomas: fix the crash', ctx());
  assert.equal(r.owner, 'Tomas Silva');
  assert.equal(r.source, 'explicit');
});

test('@mention owner', () => {
  const r = resolveOwner('@amara draft the email', ctx());
  assert.equal(r.owner, 'Amara Okafor');
  assert.equal(r.source, 'mention');
});

test('vocative before "can you"', () => {
  const r = resolveOwner('Marco, can you book the venue?', ctx());
  assert.equal(r.owner, 'Marco Rossi');
  assert.equal(r.source, 'pronoun');
});

test('vocative after "can you"', () => {
  const r = resolveOwner('can you book the venue, Marco?', ctx());
  assert.equal(r.owner, 'Marco Rossi');
  assert.equal(r.source, 'pronoun');
});

test('two-party "you" -> other speaker', () => {
  const r = resolveOwner('can you send me the logs?', ctx({ speakerCount: 2, previousSpeaker: 'Tomas' }));
  assert.equal(r.owner, 'Tomas Silva');
  assert.equal(r.source, 'pronoun');
});

test('multi-party "you" -> previous speaker who asked a question, low confidence', () => {
  const r = resolveOwner(
    'can you send the logs?',
    ctx({ speakerCount: 4, previousSpeaker: 'Tomas Silva', previousTurnText: 'Who has the logs?' }),
  );
  assert.equal(r.owner, 'Tomas Silva');
  assert.equal(r.source, 'pronoun');
  assert.ok(r.confidence < 0.7);
});

test('multi-party "you" with no question and no name -> null', () => {
  const r = resolveOwner(
    'can you send the logs?',
    ctx({ speakerCount: 4, previousSpeaker: 'Tomas Silva', previousTurnText: 'The logs are big.' }),
  );
  assert.equal(r.owner, null);
});

test('multi-party "you" when previous turn named the speaker', () => {
  const r = resolveOwner(
    'can you send the logs?',
    ctx({ speakerCount: 4, previousSpeaker: 'Tomas Silva', previousTurnText: 'Priya has the logs.' }),
  );
  assert.equal(r.owner, 'Tomas Silva');
});

test('generic "you" -> null', () => {
  assert.equal(resolveOwner('you never know with vendors', ctx({ speakerCount: 2, previousSpeaker: 'Tomas Silva' })).owner, null);
  assert.equal(resolveOwner("if you look at the numbers it's fine", ctx({ speakerCount: 2, previousSpeaker: 'Tomas Silva' })).owner, null);
});

test('we / let\'s / our team -> team (null owner, null source)', () => {
  for (const s of ["we'll ship it Friday", "let's book the room", 'our team will handle it']) {
    assert.deepEqual(resolveOwner(s, ctx()), { owner: null, source: null, confidence: 0 }, s);
  }
});

test('unknown speaker and first person -> null', () => {
  assert.equal(resolveOwner("I'll do it", ctx({ speaker: null })).owner, null);
});

test('empty roster: capitalized token before a modal is the owner', () => {
  const r = resolveOwner('Kim will send the deck', ctx({ speaker: 'Dana', roster: [] }));
  assert.deepEqual(r, { owner: 'Kim', source: 'explicit', confidence: 0.95 });
});

test('multiple named agents -> first named agent', () => {
  assert.equal(resolveOwner('Priya and Tomas will review', ctx({ speaker: 'Marco Rossi' })).owner, 'Priya Patel');
});

test('"I will ask Will" -> speaker, not Will', () => {
  assert.equal(resolveOwner('I will ask Will', ctx()).owner, 'Priya Patel');
});

test('"Will will send it tomorrow" -> Will Turner', () => {
  assert.equal(resolveOwner('Will will send it tomorrow', ctx()).owner, 'Will Turner');
});

test('long roster fuzzy matching stays fast', () => {
  const big = Array.from({ length: 500 }, (_, i) => `Person${i} Surname${i}`);
  const t0 = performance.now();
  for (let i = 0; i < 200; i++) matchRoster(`Persn${i}`, big);
  assert.ok(performance.now() - t0 < 1000);
});
