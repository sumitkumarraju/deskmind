import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectFormat, ingest, isSpeakerLabel, parseTimestamp, toRaw } from './ingest.ts';
import type { Turn } from './types.ts';

/** Every char covered by a run maps back to the identical raw char; every index maps inside the input. */
function assertRoundTrip(raw: string, turns: Turn[]): void {
  for (const t of turns) {
    assert.ok(t.runs.length > 0, 'turn has runs');
    assert.equal(t.offset, t.runs[0].rawStart);
    let covered = 0;
    for (const r of t.runs) {
      for (let k = 0; k < r.length; k++) {
        const i = r.textStart + k;
        assert.equal(raw[toRaw(t, i)], t.text[i], `turn "${t.text.slice(0, 20)}" index ${i}`);
        covered++;
      }
    }
    for (let i = 0; i <= t.text.length; i++) {
      const idx = toRaw(t, i);
      assert.ok(idx >= 0 && idx <= raw.length, `toRaw in bounds (${idx})`);
    }
    assert.ok(covered >= t.text.length - t.runs.length * 2 - 8, 'most text is covered by runs');
  }
}

const ZOOM_VTT = `WEBVTT

1
00:00:02.450 --> 00:00:06.120
Priya Patel: Okay, let's start.

2
00:00:06.500 --> 00:00:09.000
Priya Patel: First item is pricing.

3
00:00:09.100 --> 00:00:12.000
Tomas Silva: Sure, I'll fix the crash.
`;

test('Zoom VTT: Name: text cues become speaker turns with seconds', () => {
  const r = ingest(ZOOM_VTT);
  assert.equal(r.format, 'vtt');
  assert.equal(r.turns.length, 2);
  assert.equal(r.turns[0].speaker, 'Priya Patel');
  assert.equal(r.turns[0].startSec, 2.45);
  assert.equal(r.turns[0].text, "Okay, let's start. First item is pricing.");
  assert.equal(r.turns[1].speaker, 'Tomas Silva');
  assert.equal(r.turns[1].text, "Sure, I'll fix the crash.");
  assertRoundTrip(ZOOM_VTT, r.turns);
});

const TEAMS_VTT = `WEBVTT

3b2c1f0e-aaaa-bbbb-cccc-1234567890ab/15-0
00:00:03.120 --> 00:00:05.480
<v Priya Patel>Okay, let's get started.</v>

3b2c1f0e-aaaa-bbbb-cccc-1234567890ab/16-0
00:00:05.600 --> 00:00:07.000
<v Tomas Silva>Sounds good.</v>
`;

test('Teams VTT: <v Name> voice tags give the speaker', () => {
  const r = ingest(TEAMS_VTT);
  assert.equal(r.format, 'vtt');
  assert.deepEqual(r.turns.map((t) => t.speaker), ['Priya Patel', 'Tomas Silva']);
  assert.equal(r.turns[0].text, "Okay, let's get started.");
  assert.equal(r.turns[0].startSec, 3.12);
  assertRoundTrip(TEAMS_VTT, r.turns);
});

test('Teams VTT: missing </v> closing tag still yields the speaker', () => {
  const raw = `WEBVTT\n\nabc-1/1-0\n00:00:01.000 --> 00:00:02.000\n<v Priya Patel>Hello there.\n`;
  const r = ingest(raw);
  assert.equal(r.turns.length, 1);
  assert.equal(r.turns[0].speaker, 'Priya Patel');
  assert.equal(r.turns[0].text, 'Hello there.');
  assertRoundTrip(raw, r.turns);
});

test('VTT edge cases: BOM, title, NOTE/STYLE/REGION, settings, hourless, tags, entities, CRLF', () => {
  const raw = [
    '\uFEFFWEBVTT - Weekly sync',
    'Kind: captions',
    '',
    'NOTE this is a comment',
    'spanning two lines',
    '',
    'STYLE',
    '::cue { color: yellow }',
    '',
    'REGION',
    'id:fred width:40%',
    '',
    '00:05.000 --> 00:07.000 align:start position:10%',
    '<v Priya Patel><c.yellow>Ship</c> it <i>today</i> &amp; <00:00:06.000>fix &lt;bugs&gt;&nbsp;now.</v>',
    '',
  ].join('\r\n');
  const r = ingest(raw);
  assert.equal(r.format, 'vtt');
  assert.equal(r.turns.length, 1);
  const t = r.turns[0];
  assert.equal(t.speaker, 'Priya Patel');
  assert.equal(t.startSec, 5);
  assert.equal(t.text, 'Ship it today & fix <bugs> now.');
  assert.ok(!t.text.includes('NOTE') && !t.text.includes('cue'));
  assertRoundTrip(raw, r.turns);
});

test('VTT with CR-only line endings parses', () => {
  const raw = 'WEBVTT\r\r00:00:01.000 --> 00:00:02.000\rPriya: Hello.\r\r00:00:02.000 --> 00:00:03.000\rTomas: Hi.\r';
  const r = ingest(raw);
  assert.deepEqual(r.turns.map((t) => [t.speaker, t.text]), [['Priya', 'Hello.'], ['Tomas', 'Hi.']]);
  assertRoundTrip(raw, r.turns);
});

test('Zoom numeric speaker "1:" is never a speaker', () => {
  const raw = `WEBVTT\n\n1\n00:00:01.000 --> 00:00:02.000\n1: hello everyone.\n`;
  const r = ingest(raw);
  assert.equal(r.turns.length, 1);
  assert.equal(r.turns[0].speaker, null);
  assert.ok(r.turns[0].text.includes('hello everyone.'));
  assert.ok(!r.turns[0].text.startsWith('1:'));
  assertRoundTrip(raw, r.turns);
});

test('rolling captions: repeated tail words are not duplicated', () => {
  const raw = `WEBVTT

00:00:01.000 --> 00:00:03.000
<v Priya>so the plan for today

00:00:03.000 --> 00:00:05.000
<v Priya>plan for today is to ship the build
`;
  const r = ingest(raw);
  assert.equal(r.turns.length, 1);
  const text = r.turns[0].text;
  assert.equal(text.split('plan for today').length - 1, 1, text);
  assert.ok(text.includes('is to ship the build'));
  assertRoundTrip(raw, r.turns);
});

test('unpunctuated captions by the same speaker join with newlines', () => {
  const raw = `WEBVTT

00:00:01.000 --> 00:00:02.000
<v priya>send the deck to acme

00:00:02.000 --> 00:00:03.000
<v priya>fix the login crash

00:00:03.000 --> 00:00:04.000
<v priya>book the venue
`;
  const r = ingest(raw);
  assert.equal(r.turns.length, 1);
  assert.equal(r.turns[0].speaker, 'priya');
  assert.equal(r.turns[0].text.split('\n').length - 1, 2);
  assert.equal(r.turns[0].text, 'send the deck to acme\nfix the login crash\nbook the venue');
  assertRoundTrip(raw, r.turns);
});

test('punctuated cues by the same speaker join with a space', () => {
  const r = ingest(ZOOM_VTT);
  assert.ok(!r.turns[0].text.includes('\n'));
  assert.ok(r.turns[0].text.includes('start. First'));
});

const SRT = `1
00:00:01,000 --> 00:00:04,000
Priya: We need the deck.

2
00:00:04,500 --> 00:00:06,000
[Priya] I will send it.

3
00:00:06,500 --> 00:00:08,000
- Thanks.
`;

test('SRT: Name:, [Name] and - text cues', () => {
  const r = ingest(SRT);
  assert.equal(r.format, 'srt');
  assert.equal(detectFormat(SRT), 'srt');
  assert.deepEqual(r.turns.map((t) => t.speaker), ['Priya', null]);
  assert.equal(r.turns[0].text, 'We need the deck. I will send it.');
  assert.equal(r.turns[0].startSec, 1);
  assert.equal(r.turns[1].text, 'Thanks.');
  assertRoundTrip(SRT, r.turns);
});

test('SRT cue speakers are reported per cue', () => {
  const raw = `1\n00:00:01,000 --> 00:00:02,000\nPriya: a.\n\n2\n00:00:02,000 --> 00:00:03,000\n[Priya] b.\n\n3\n00:00:03,000 --> 00:00:04,000\n- c.\n`;
  const r = ingest(raw);
  assert.deepEqual(r.turns.map((t) => t.speaker), ['Priya', null]);
  assert.equal(r.turns[0].text, 'a. b.');
});

test('Teams docx text: timing line, name line, text line → vtt-like', () => {
  const raw = `0:0:0.0 --> 0:0:1.250\nJane Doe\nHi I'm Jane, CEO.\n\n0:0:1.250 --> 0:0:3.0\nBob Lee\nHello Jane.\n`;
  const r = ingest(raw);
  assert.equal(r.format, 'vtt-like');
  assert.deepEqual(r.turns.map((t) => t.speaker), ['Jane Doe', 'Bob Lee']);
  assert.equal(r.turns[0].text, "Hi I'm Jane, CEO.");
  assert.equal(r.turns[1].startSec, 1.25);
  assertRoundTrip(raw, r.turns);
});

test('Teams/Otter "Name  0:03" headers → name-timestamp, Otter footer removed', () => {
  const raw = `Priya Patel   0:03\nOkay let's start.\n\nTomas Silva  1:02:10\nSure.\n\nTranscribed by https://otter.ai\n`;
  const r = ingest(raw);
  assert.equal(r.format, 'name-timestamp');
  assert.equal(r.turns.length, 2);
  assert.deepEqual(r.turns.map((t) => [t.speaker, t.startSec, t.text]), [
    ['Priya Patel', 3, "Okay let's start."],
    ['Tomas Silva', 3730, 'Sure.'],
  ]);
  assert.ok(!r.turns.some((t) => t.text.includes('otter')));
  assertRoundTrip(raw, r.turns);
});

test('Zoom live captions "[Name] 10:02:15" → zoom-live, seconds from first timestamp', () => {
  const raw = `[Priya Patel] 10:02:15\nOkay, let's start.\n[Tomas Silva] 10:03:00\nSure.\n`;
  const r = ingest(raw);
  assert.equal(r.format, 'zoom-live');
  assert.deepEqual(r.turns.map((t) => [t.speaker, t.startSec, t.text]), [
    ['Priya Patel', 0, "Okay, let's start."],
    ['Tomas Silva', 45, 'Sure.'],
  ]);
  assertRoundTrip(raw, r.turns);
});

test('Zoom live captions "[10:02:15] Name: text" → zoom-live', () => {
  const raw = `[10:02:15] Priya Patel: Okay, let's start.\n[10:03:00] Tomas Silva: Sure.\n`;
  const r = ingest(raw);
  assert.equal(r.format, 'zoom-live');
  assert.deepEqual(r.turns.map((t) => [t.speaker, t.startSec, t.text]), [
    ['Priya Patel', 0, "Okay, let's start."],
    ['Tomas Silva', 45, 'Sure.'],
  ]);
  assertRoundTrip(raw, r.turns);
});

test('zoom-live wall clock wraps past midnight', () => {
  const raw = `[Priya] 23:59:50\nLate one.\n[Tomas] 00:00:10\nIndeed.\n`;
  const r = ingest(raw);
  assert.equal(r.format, 'zoom-live');
  assert.deepEqual(r.turns.map((t) => t.startSec), [0, 20]);
});

test('"[00:01:02] Name: text" → timestamp-name with offset seconds', () => {
  const raw = `[00:01:02] Priya: We should ship.\n[00:01:30] Tomas: Agreed.\n`;
  const r = ingest(raw);
  assert.equal(r.format, 'timestamp-name');
  assert.deepEqual(r.turns.map((t) => [t.speaker, t.startSec, t.text]), [
    ['Priya', 62, 'We should ship.'],
    ['Tomas', 90, 'Agreed.'],
  ]);
  assertRoundTrip(raw, r.turns);
});

test('Google Meet txt: title and Attendees lines dropped, bare timestamps set startSec', () => {
  const raw = `Weekly product sync - Transcript
Attendees: Priya Patel, Tomas Silva

00:00:00
Priya Patel: Let's begin.
Tomas Silva: Ready.

00:05:12
Priya Patel: Next is pricing.
`;
  const r = ingest(raw);
  assert.equal(r.format, 'meet');
  assert.deepEqual(r.turns.map((t) => [t.speaker, t.startSec, t.text]), [
    ['Priya Patel', 0, "Let's begin."],
    ['Tomas Silva', 0, 'Ready.'],
    ['Priya Patel', 312, 'Next is pricing.'],
  ]);
  assertRoundTrip(raw, r.turns);
});

test('Name: text lines → name-colon, consecutive same-speaker lines merge', () => {
  const raw = `Priya: a\nPriya: b\nTomas: c\n`;
  const r = ingest(raw);
  assert.equal(r.format, 'name-colon');
  assert.equal(r.turns.length, 2);
  assert.equal(r.turns[0].speaker, 'Priya');
  assert.ok(r.turns[0].text.startsWith('a') && r.turns[0].text.endsWith('b'));
  assert.equal(r.turns[1].text, 'c');
  assertRoundTrip(raw, r.turns);
});

test('speaker guard rejects headings, URLs, long labels', () => {
  for (const bad of ['Action item', 'TODO', 'Note', 'Decision', 'https', 'http://x.y', '1', '42',
    'This is a very long label that cannot be a name', 'One two three four five', 'A', 'Q', '']) {
    assert.equal(isSpeakerLabel(bad), false, bad);
  }
  for (const ok of ['Priya', 'Priya Patel', 'Speaker 1', 'Speaker A', 'Unknown Speaker', 'Dr. Jane Doe']) {
    assert.equal(isSpeakerLabel(ok), true, ok);
  }
  assert.equal(isSpeakerLabel('x'.repeat(41)), false);
});

test('speaker guard in a name-colon transcript: Action item/TODO/Note/Decision/URL lines are not speakers', () => {
  const raw = `Priya: Okay let's go.
Tomas: Sure.
Action item: send deck
TODO: x
Note: y
Decision: z
https://x.y/z
Priya: Done.
`;
  const r = ingest(raw);
  assert.equal(r.format, 'name-colon');
  const speakers = new Set(r.turns.map((t) => t.speaker));
  for (const bad of ['Action item', 'TODO', 'Note', 'Decision', 'https']) assert.ok(!speakers.has(bad), bad);
  assert.ok(r.turns.some((t) => t.text.includes('Action item: send deck')));
  assertRoundTrip(raw, r.turns);
});

const SAMPLE_NOTE = `Weekly product sync, Thursday.

Good energy after the Acorn pilot call. We agreed to keep the free tier at three seats.
Priya will send the revised pricing deck to Acorn by Friday.
Tomas: fix the CSV import crash before the demo, it is blocking two customers.
Marco should book the venue for the January offsite by next week.
@Amara draft the onboarding email sequence.
We'll go with Postmark for transactional email.`;

test('store sample note → plain, one speakerless turn per non-empty line', () => {
  const r = ingest(SAMPLE_NOTE);
  assert.equal(r.format, 'plain');
  assert.equal(r.turns.length, 7);
  assert.ok(r.turns.every((t) => t.speaker === null && t.startSec === null));
  assert.equal(r.turns[3].text, 'Tomas: fix the CSV import crash before the demo, it is blocking two customers.');
  assert.equal(SAMPLE_NOTE.slice(r.turns[3].offset, r.turns[3].offset + r.turns[3].text.length), r.turns[3].text);
  assertRoundTrip(SAMPLE_NOTE, r.turns);
});

test('empty and whitespace-only input', () => {
  assert.deepEqual(ingest(''), { format: 'plain', turns: [] });
  assert.deepEqual(ingest('  \n\t\n  '), { format: 'plain', turns: [] });
});

test('parseTimestamp accepts the documented shapes', () => {
  assert.equal(parseTimestamp('00:00:02.450'), 2.45);
  assert.equal(parseTimestamp('00:05.000'), 5);
  assert.equal(parseTimestamp('0:0:1.250'), 1.25);
  assert.equal(parseTimestamp('00:00:01,000'), 1);
  assert.equal(parseTimestamp('0:03'), 3);
  assert.equal(parseTimestamp('1:02:10'), 3730);
  assert.equal(parseTimestamp('10:02:15'), 36135);
  assert.equal(parseTimestamp('abc'), null);
  assert.equal(parseTimestamp('1:99'), null);
});

test('toRaw clamps joiner and out-of-range indices to run ends', () => {
  const r = ingest(ZOOM_VTT);
  const t = r.turns[0];
  const joiner = t.runs[0].length; // index of the space between the two cues
  assert.equal(toRaw(t, joiner), t.runs[0].rawStart + t.runs[0].length);
  assert.equal(toRaw(t, t.text.length), t.runs[t.runs.length - 1].rawStart + t.runs[t.runs.length - 1].length);
});

test('200 KB adversarial input ingests in < 500 ms', () => {
  const parts = [
    ' '.repeat(100_000),
    'a'.repeat(50_000),
    '-->\n'.repeat(5_000),
    'x: \n'.repeat(5_000),
    '<'.repeat(20_000),
    '[' + 'b'.repeat(10_000) + '] 10:00',
    'Name' + ' '.repeat(10_000) + 'x',
  ];
  const inputs = [parts.join('\n'), [...parts].reverse().join('\n'), 'WEBVTT\n\n00:00:01.000 --> 00:00:02.000\n' + parts.join('\n')];
  for (const raw of inputs) {
    const t0 = performance.now();
    const r = ingest(raw);
    const ms = performance.now() - t0;
    assert.ok(ms < 500, `took ${ms.toFixed(1)} ms`);
    assert.ok(Array.isArray(r.turns));
  }
});
