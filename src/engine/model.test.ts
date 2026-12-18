import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { createClassifier, softmaxInPlace, type WeightsFile } from './model.ts';
import { FEATURE_VERSION, prepareInput, type FeatureContext } from './features.ts';
import { SENTENCE_KINDS } from './types.ts';

const URL_W = new URL('./weights/classifier.v1.json', import.meta.url);
const weights = JSON.parse(readFileSync(URL_W, 'utf8')) as WeightsFile;
const clf = createClassifier(weights);
const ctx: FeatureContext = { roster: ['Priya Patel'], meetingDate: '2026-12-16', speaker: null, prev: null };
const predict = (t: string) => clf.predict(prepareInput(t, ctx));

test('shipped weights file is small and well-formed', () => {
  assert.ok(statSync(URL_W).size < 1_000_000);
  assert.equal(weights.version, 'classifier.v1');
  assert.equal(weights.featureVersion, FEATURE_VERSION);
  assert.deepEqual(weights.classes, [...SENTENCE_KINDS]);
  assert.ok(weights.temperature >= 0.5 && weights.temperature <= 5);
  assert.ok(weights.curve.length > 0);
  assert.match(weights.dataSha256, /^[0-9a-f]{64}$/);
});

test('probabilities sum to 1, confidence is the max, kind is the argmax', () => {
  for (const t of ['Priya, can you send the deck by Friday?', 'ok', '', 'We should talk about the budget at some point maybe.']) {
    const p = predict(t);
    const vals = SENTENCE_KINDS.map((k) => p.probs[k]);
    assert.ok(Math.abs(vals.reduce((a, b) => a + b, 0) - 1) < 1e-9);
    assert.equal(p.confidence, Math.max(...vals));
    assert.equal(p.probs[p.kind], p.confidence);
  }
});

test('sanity predictions with the shipped weights', () => {
  assert.equal(predict('Priya, can you send the deck by Friday?').kind, 'action');
  assert.equal(predict("We're going with Postgres.").kind, 'decision');
  assert.equal(predict('Did anyone talk to legal about the contract?').kind, 'question');
  assert.equal(predict('I sent the deck to Acme yesterday.').kind, 'info');
});

test('createClassifier rejects a mismatched featureVersion or bad arrays', () => {
  assert.throws(() => createClassifier({ ...weights, featureVersion: FEATURE_VERSION + 1 }), /featureVersion/);
  assert.throws(() => createClassifier({ ...weights, classes: ['info', 'action', 'decision', 'question'] }), /classes/);
  assert.throws(() => createClassifier({ ...weights, bias: [0, 0] }), /bias/);
  assert.throws(() => createClassifier({ ...weights, w: 'AAAA' }), /length/);
});

test('temperature changes confidence but not the argmax', () => {
  const inp = prepareInput('Can you book the room?', ctx);
  const a = clf.predictRaw(inp, 1);
  const b = clf.predictRaw(inp, 3);
  const arg = (z: Float64Array) => z.indexOf(Math.max(...z));
  assert.equal(arg(a), arg(b));
  assert.ok(Math.max(...b) <= Math.max(...a));
});

test('softmaxInPlace is numerically stable', () => {
  const z = Float64Array.of(1000, 1001, 1002);
  softmaxInPlace(z);
  assert.ok([...z].every(Number.isFinite));
  assert.ok(Math.abs(z[0] + z[1] + z[2] - 1) < 1e-12);
  assert.ok(z[2] > z[1] && z[1] > z[0]);
});
