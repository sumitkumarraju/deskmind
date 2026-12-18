// Dataset checks for data/train.jsonl and data/dev.jsonl (ENG-07, D-13, D-14, D-22).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LABELS, evalSentenceKeys, normalize, type Row } from './gen-data.ts';

const ROOT = join(import.meta.dirname, '..');
const TRAIN = join(ROOT, 'data/train.jsonl');
const DEV = join(ROOT, 'data/dev.jsonl');

const gen = (): void => {
  execFileSync(process.execPath, [join(ROOT, 'scripts/gen-data.ts')], { cwd: ROOT, stdio: 'pipe' });
};
const sha = (p: string): string => createHash('sha256').update(readFileSync(p)).digest('hex');
const load = (p: string): Row[] =>
  readFileSync(p, 'utf8')
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as Row);

gen();
const train = load(TRAIN);
const dev = load(DEV);
const all = [...train, ...dev];
const isHand = (r: Row): boolean => r.source.startsWith('hand:');

test('generator is deterministic (byte-identical across runs)', () => {
  const a = [sha(TRAIN), sha(DEV)];
  gen();
  const b = [sha(TRAIN), sha(DEV)];
  assert.deepEqual(b, a);
});

test('at least 2,000 rows, at least 600 hand-written', () => {
  assert.ok(all.length >= 2000, `total ${all.length}`);
  assert.ok(all.filter(isHand).length >= 600, `hand ${all.filter(isHand).length}`);
});

test('dev is mostly hand-written: >= 300 hand rows and >= 60% of dev', () => {
  const hand = dev.filter(isHand).length;
  assert.ok(hand >= 300, `dev hand ${hand}`);
  assert.ok(hand / dev.length >= 0.6, `dev hand share ${(hand / dev.length).toFixed(3)}`);
});

test('every row is well formed', () => {
  for (const r of all) {
    assert.ok(LABELS.includes(r.label), `label ${JSON.stringify(r)}`);
    assert.equal(typeof r.text, 'string');
    assert.ok(r.text.trim().length > 0, `empty text ${JSON.stringify(r)}`);
    assert.ok(r.source.startsWith('hand:') || r.source.startsWith('gen:'), `source ${r.source}`);
    assert.ok(typeof r.group === 'string' && r.group.length > 0, `group ${JSON.stringify(r)}`);
    if (r.due !== undefined) assert.ok(r.text.toLowerCase().includes(r.due.toLowerCase()), `due not in text: ${r.text}`);
    if (r.owner !== undefined) assert.equal(r.label, 'action', `owner on non-action: ${r.text}`);
  }
});

test('no group appears in both train and dev', () => {
  const tg = new Set(train.map((r) => r.group));
  const shared = [...new Set(dev.map((r) => r.group))].filter((g) => tg.has(g));
  assert.deepEqual(shared, []);
});

test('no normalized text in both splits, and no duplicates within a split', () => {
  for (const [name, rows] of [['train', train], ['dev', dev]] as const) {
    const seen = new Set<string>();
    for (const r of rows) {
      const k = normalize(r.text);
      assert.ok(!seen.has(k), `duplicate in ${name}: ${r.text}`);
      seen.add(k);
    }
  }
  const tk = new Set(train.map((r) => normalize(r.text)));
  const overlap = dev.filter((r) => tk.has(normalize(r.text))).map((r) => r.text);
  assert.deepEqual(overlap, []);
});

test('no train/dev sentence matches an eval transcript sentence', () => {
  const ek = evalSentenceKeys();
  const hits = all.filter((r) => ek.has(normalize(r.text))).map((r) => r.text);
  assert.deepEqual(hits, []);
});

test('normalize maps names, digits and punctuation', () => {
  assert.equal(normalize("Priya will send the deck by 1/12."), '<NAME> will send the deck by 000');
  assert.equal(normalize('priya will send the deck by 3/14'), 'priya will send the deck by 000');
  assert.equal(normalize("Chloé's PR, uh, LGTM!"), '<NAME> s pr uh lgtm');
});

test('overall label balance within target ranges', () => {
  const share = (l: string): number => all.filter((r) => r.label === l).length / all.length;
  assert.ok(share('action') >= 0.28 && share('action') <= 0.42, `action ${share('action')}`);
  assert.ok(share('info') >= 0.28 && share('info') <= 0.42, `info ${share('info')}`);
  assert.ok(share('question') >= 0.1 && share('question') <= 0.2, `question ${share('question')}`);
  assert.ok(share('decision') >= 0.1 && share('decision') <= 0.2, `decision ${share('decision')}`);
});

test('at least 40 distinct templates in the output', () => {
  const ids = new Set(all.filter((r) => r.source.startsWith('gen:')).map((r) => r.group));
  assert.ok(ids.size >= 40, `templates ${ids.size}`);
});

test('held-out dev templates cover all four labels', () => {
  const devGen = dev.filter((r) => r.source.startsWith('gen:'));
  assert.deepEqual([...new Set(devGen.map((r) => r.label))].sort(), [...LABELS].sort());
});
