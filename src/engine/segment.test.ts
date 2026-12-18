import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitClauses, splitSentences, type Span } from './segment.ts';

function assertSpans(input: string, spans: Span[]): void {
  let prevEnd = 0;
  for (const s of spans) {
    assert.equal(input.slice(s.start, s.end), s.text, `span text mismatch for "${s.text}"`);
    assert.ok(s.start >= prevEnd, `spans sorted and disjoint at "${s.text}"`);
    assert.ok(s.end > s.start && s.end <= input.length, 'span within bounds');
    assert.equal(s.text, s.text.trim(), 'span text is trimmed');
    prevEnd = s.end;
  }
}

function sentences(input: string): string[] {
  const spans = splitSentences(input);
  assertSpans(input, spans);
  return spans.map((s) => s.text);
}

function clauses(input: string): string[] {
  const spans = splitClauses(input);
  assertSpans(input, spans);
  return spans.map((s) => s.text);
}

test('no split after title abbreviations: Dr. Patel', () => {
  assert.deepEqual(sentences('Dr. Patel will review it. Then we ship.'), ['Dr. Patel will review it.', 'Then we ship.']);
});

test('no split inside e.g. / i.e.', () => {
  assert.deepEqual(sentences('Use e.g. the deck. Also i.e. the notes.'), ['Use e.g. the deck.', 'Also i.e. the notes.']);
});

test('decimals, money and versions are protected', () => {
  assert.deepEqual(sentences('Revenue grew 1.5% to $1.5M. Next item.'), ['Revenue grew 1.5% to $1.5M.', 'Next item.']);
  assert.deepEqual(sentences('Ship v2.3 today. Done.'), ['Ship v2.3 today.', 'Done.']);
});

test('times are protected: 3.30pm and 10:30', () => {
  assert.deepEqual(sentences('Meet at 3.30pm or 10:30. Fine.'), ['Meet at 3.30pm or 10:30.', 'Fine.']);
});

test('URLs are protected', () => {
  assert.deepEqual(sentences('See https://x.com/a.b for details. Ok.'), ['See https://x.com/a.b for details.', 'Ok.']);
});

test('emails are protected: j.doe@corp.com', () => {
  assert.deepEqual(sentences('Mail j.doe@corp.com now. Ok.'), ['Mail j.doe@corp.com now.', 'Ok.']);
});

test('ellipsis followed by lowercase does not split', () => {
  assert.deepEqual(sentences("Well... maybe. We'll see."), ['Well... maybe.', "We'll see."]);
});

test('U.S. and No. 5 are protected', () => {
  assert.deepEqual(sentences('U.S. team will join. No. 5 is next.'), ['U.S. team will join.', 'No. 5 is next.']);
});

test('bullets and numbered lists split per line with markers excluded', () => {
  const input = '- send deck\n* fix crash\n• book room\n1. call Acme\n2) email Bo';
  const spans = splitSentences(input);
  assertSpans(input, spans);
  assert.deepEqual(spans.map((s) => s.text), ['send deck', 'fix crash', 'book room', 'call Acme', 'email Bo']);
  assert.equal(spans[0].start, 2);
  assert.equal(spans[3].start, input.indexOf('call'));
});

test('lines without terminal punctuation split on newline', () => {
  assert.deepEqual(sentences('send the deck\nfix the crash'), ['send the deck', 'fix the crash']);
});

test('unpunctuated 60-word line stays one sentence', () => {
  const input = Array.from({ length: 60 }, (_, i) => `word${i}`).join(' ');
  assert.deepEqual(sentences(input), [input]);
});

test('question and exclamation marks split; quotes stay with the sentence', () => {
  assert.deepEqual(sentences('Can you ship it? Yes! She said "done." Then we left.'), [
    'Can you ship it?',
    'Yes!',
    'She said "done."',
    'Then we left.',
  ]);
});

test('spans map back exactly with leading whitespace and blank lines', () => {
  const input = '  Hello there.   General Kenobi.\n\n\n   - item one\n';
  const spans = splitSentences(input);
  assertSpans(input, spans);
  assert.deepEqual(spans.map((s) => s.text), ['Hello there.', 'General Kenobi.', 'item one']);
});

test('empty input yields no sentences', () => {
  assert.deepEqual(splitSentences(''), []);
  assert.deepEqual(splitSentences('   \n  \n'), []);
});

test('clauses: two agents with modals split into disjoint clauses', () => {
  assert.deepEqual(clauses('Priya will send the deck and Tomas will fix the crash'), [
    'Priya will send the deck',
    'Tomas will fix the crash',
  ]);
});

test("clauses: I'll draft it and also book the room → 2", () => {
  const c = clauses("I'll draft it and also book the room");
  assert.equal(c.length, 2);
  assert.equal(c[0], "I'll draft it");
  assert.equal(c[1], 'book the room');
});

test('clauses: coordinated objects and agents stay intact', () => {
  assert.deepEqual(clauses('Send the deck and the notes'), ['Send the deck and the notes']);
  assert.deepEqual(clauses('Priya and Tomas will review the doc'), ['Priya and Tomas will review the doc']);
});

test('clauses: semicolon, ", then" and "and then"', () => {
  assert.deepEqual(clauses("I'll update the doc; Marco can ping legal"), ["I'll update the doc", 'Marco can ping legal']);
  assert.deepEqual(clauses("I'll write it, then send it to Acme"), ["I'll write it", 'send it to Acme']);
  assert.deepEqual(clauses("I'll call them and then email Bo"), ["I'll call them", 'email Bo']);
});

test('clauses: multiword verbs and three-way splits', () => {
  assert.deepEqual(clauses('Marco will book the venue, and set up the room, and then follow up with Acme.'), [
    'Marco will book the venue',
    'set up the room',
    'follow up with Acme.',
  ]);
});

test('clauses: a sentence without a split is one span covering the trimmed sentence', () => {
  const s = '  We agreed to keep the free tier.  ';
  const spans = splitClauses(s);
  assert.equal(spans.length, 1);
  assert.equal(s.slice(spans[0].start, spans[0].end), 'We agreed to keep the free tier.');
  assert.deepEqual(splitClauses(''), []);
});

test('200 KB adversarial input splits in < 500 ms', () => {
  const inputs = [
    'a.'.repeat(100_000),
    '.'.repeat(100_000) + ' ' + '...'.repeat(30_000),
    'https://' + 'x.'.repeat(25_000) + 'com and more. Next.',
    'a. '.repeat(70_000),
    'Mr. '.repeat(50_000),
  ];
  for (const input of inputs) {
    const t0 = performance.now();
    const spans = splitSentences(input);
    for (const s of spans.slice(0, 50)) splitClauses(s.text);
    const ms = performance.now() - t0;
    assert.ok(ms < 500, `took ${ms.toFixed(1)} ms`);
  }
});
