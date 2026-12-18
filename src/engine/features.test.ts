import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hash32 } from './hash.ts';
import { mulberry32, shuffleInPlace } from './rng.ts';
import { encodeInt8, decodeInt8, encodeUint32, decodeUint32 } from './b64.ts';
import { prepareInput, featureStrings, featurize, FEATURE_VERSION, type FeatureContext } from './features.ts';

const ctx: FeatureContext = { roster: ['Priya Patel'], meetingDate: '2026-12-16', speaker: 'Tomas', prev: null };
const bare: FeatureContext = { roster: [], meetingDate: '2026-12-16', speaker: null, prev: null };
const fs = (text: string, c: FeatureContext = bare) => featureStrings(prepareInput(text, c));

test('hash32 is deterministic, distinct and uint32', () => {
  assert.equal(hash32('send', 0x811c9dc5), 1361605035);
  assert.equal(hash32('send'), 1361605035);
  assert.notEqual(hash32('a'), hash32('b'));
  for (const s of ['', 'a', 'u:send', 'b:<s>_send']) {
    const h = hash32(s);
    assert.ok(Number.isInteger(h) && h >= 0 && h <= 0xffffffff);
  }
});

test('mulberry32 first outputs are fixed and shuffle is deterministic', () => {
  const r = mulberry32(42);
  assert.equal(r(), 0.6011037519201636);
  assert.equal(r(), 0.44829055899754167);
  assert.equal(r(), 0.8524657934904099);
  const a = [1, 2, 3, 4, 5, 6, 7, 8];
  const b = [...a];
  shuffleInPlace(a, mulberry32(7));
  shuffleInPlace(b, mulberry32(7));
  assert.deepEqual(a, b);
  assert.deepEqual([...a].sort((x, y) => x - y), [1, 2, 3, 4, 5, 6, 7, 8]);
});

test('base64 round-trips int8 and uint32', () => {
  assert.deepEqual([...decodeInt8(encodeInt8(Int8Array.of(-128, 0, 127)))], [-128, 0, 127]);
  const u = Uint32Array.of(0, 1, 65535, 4294967295, 262143);
  assert.deepEqual([...decodeUint32(encodeUint32(u))], [...u]);
  const big = new Int8Array(50000).map((_, i) => (i % 255) - 127);
  assert.deepEqual(decodeInt8(encodeInt8(big)), big);
});

test('prepareInput finds the name span and the date span', () => {
  const text = 'Priya, can you send the deck by Friday?';
  const inp = prepareInput(text, ctx);
  assert.equal(inp.nameSpans.length, 1);
  assert.equal(text.slice(inp.nameSpans[0].start, inp.nameSpans[0].end), 'Priya');
  assert.equal(inp.dateSpans.length, 1);
  assert.equal(text.slice(inp.dateSpans[0].start, inp.dateSpans[0].end), 'by Friday');
});

test('request sentence features mask names and dates', () => {
  const f = fs('Priya, can you send the deck by Friday?', ctx);
  for (const k of ['bias', 'u:<name>', 'u:send', 'b:can_you', 'f:first=<name>', 'c:request', 'c:qmark', 'c:roster', 'c:date', 'c:spk']) {
    assert.ok(f.includes(k), `missing ${k}`);
  }
  assert.ok(f.some((s) => s.startsWith('len:')));
  assert.ok(!f.some((s) => s.includes('priya') || s.includes('friday')));
  assert.equal(new Set(f).size, f.length, 'deduplicated');
});

test('commitment features', () => {
  const f = fs("I'll update the runbook tomorrow.");
  for (const k of ['c:commit', 'c:i', 'c:modal', 'c:date']) assert.ok(f.includes(k), `missing ${k}`);
});

test('decision, question and wh features', () => {
  assert.ok(fs("We're going with Postgres.").includes('c:decide'));
  const q = fs('Did anyone talk to legal?');
  assert.ok(q.includes('f:first=did'));
  assert.ok(q.includes('c:qmark'));
  assert.ok(!q.includes('c:wh'));
  assert.ok(fs("What's blocking billing?").includes('c:wh'));
});

test('past and imperative features', () => {
  assert.ok(fs('I sent the deck yesterday.').includes('c:past'));
  assert.ok(fs('Send Acme the quote.').includes('c:imper'));
  assert.ok(!fs('Send Acme the quote.').includes('c:past'));
});

test('ASR forms map to contractions and fillers are skipped for first', () => {
  const f = fs('um ill update the runbook');
  assert.ok(f.includes("u:i'll"));
  assert.ok(f.includes("f:first=i'll"));
  assert.ok(f.includes('c:commit'));
  assert.ok(f.includes('c:noterm'));
});

test('previous-sentence features', () => {
  const f = fs("Sure, I'll take it.", { ...bare, prev: 'Can someone own the vendor call?' });
  assert.ok(f.includes('p:qmark'));
  assert.ok(f.includes('p:request'));
  assert.ok(f.includes('p:first=can'));
  assert.ok(!fs("Sure, I'll take it.").some((s) => s.startsWith('p:')));
});

test('featurize snapshot guards train/inference drift', () => {
  assert.equal(FEATURE_VERSION, 1);
  const c: FeatureContext = { roster: ['Marco Rossi', 'Priya Patel'], meetingDate: '2026-12-16', speaker: 'Priya', prev: null };
  const x = featurize(prepareInput('Marco will book the venue by next week.', c), 262144, 0x811c9dc5);
  assert.deepEqual([...x.idx], SNAPSHOT);
});

test('featurize bounds and scaling', () => {
  const inp = prepareInput('Priya, can you send the deck by Friday?', ctx);
  const n = featureStrings(inp).length;
  const x = featurize(inp, 1024, 0x811c9dc5);
  assert.equal(x.idx.length, x.val.length);
  for (let i = 0; i < x.idx.length; i++) {
    assert.ok(x.idx[i] < 1024);
    if (i) assert.ok(x.idx[i] > x.idx[i - 1]);
    assert.ok(x.val[i] !== 0);
    // without collisions every value is exactly +-1/sqrt(n); with collisions a multiple of it
    const m = Math.abs(x.val[i]) * Math.sqrt(n);
    assert.ok(Math.abs(m - Math.round(m)) < 1e-5);
  }
  const big = featurize(inp, 262144, 0x811c9dc5);
  for (const v of big.val) assert.ok(Math.abs(Math.abs(v) - 1 / Math.sqrt(n)) < 1e-6);
});

// Recorded with FEATURE_VERSION 1. Update only together with a FEATURE_VERSION bump.
const SNAPSHOT: number[] = [
  671, 19930, 38791, 47946, 51223, 67812, 73492, 96646, 111138, 118147, 126245, 127620, 143690, 195613, 197148,
  197910, 207712, 235393, 239327, 248451,
];
