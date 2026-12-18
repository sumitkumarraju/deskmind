import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SENTENCE_KINDS } from '../src/engine/types.ts';
import { FEATURE_VERSION } from '../src/engine/features.ts';
import type { WeightsFile } from '../src/engine/model.ts';

const ROOT = join(import.meta.dirname, '..');
const sha = (p: string) => createHash('sha256').update(readFileSync(p)).digest('hex');

test('training twice with the same seed gives byte-identical weights', () => {
  const dir = mkdtempSync(join(tmpdir(), 'deskmind-train-'));
  try {
    const a = join(dir, 'a.json');
    const b = join(dir, 'b.json');
    for (const out of [a, b]) {
      execFileSync(process.execPath, ['scripts/train.ts', '--limit', '300', '--epochs', '3', '--quiet', '--out', out], { cwd: ROOT });
    }
    assert.equal(sha(a), sha(b));
    const w = JSON.parse(readFileSync(a, 'utf8')) as WeightsFile;
    assert.equal(w.trainSize, 300);
    assert.ok(w.curve.length >= 1 && w.curve.length <= 3);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('shipped weights carry version, classes, temperature, curve, data hash and metrics', () => {
  const raw = readFileSync(join(ROOT, 'src/engine/weights/classifier.v1.json'), 'utf8');
  assert.ok(raw.length < 1_000_000);
  assert.ok(!/trainedAt|"time"|"date"/.test(raw), 'no timestamps in the weights file');
  const w = JSON.parse(raw) as WeightsFile;
  assert.equal(w.version, 'classifier.v1');
  assert.equal(w.featureVersion, FEATURE_VERSION);
  assert.deepEqual(w.classes, [...SENTENCE_KINDS]);
  assert.ok(w.temperature >= 0.5 && w.temperature <= 5);
  assert.ok(w.curve.length > 0 && w.bestEpoch >= 1);
  assert.match(w.dataSha256, /^[0-9a-f]{64}$/);
  const data = createHash('sha256')
    .update(readFileSync(join(ROOT, 'data/train.jsonl'), 'utf8'))
    .update(readFileSync(join(ROOT, 'data/dev.jsonl'), 'utf8'))
    .digest('hex');
  assert.equal(w.dataSha256, data, 'weights were trained on the current data files');
  assert.ok(w.metrics.devActionF1 >= 0.85);
});
