// Deskmind sentence classifier training (D-02, D-07).
//
// Softmax logistic regression over signed hashed features, trained with our own
// AdaGrad + lazy L2 loop. No ML libraries. Deterministic: seeded shuffle, sorted
// inputs, no timestamps in the output, so the same data and seed always give
// byte-identical weights.
//
//   node scripts/train.ts [--out path] [--limit N] [--epochs N] [--seed N] [--quiet]
//
// Steps: featurize every row once with the shared featurizer, train with early
// stopping on dev macro-F1, quantize the best weights to sparse int8, write the
// file, RELOAD it, fit the softmax temperature on dev from the reloaded model,
// then compute the stored metrics from the reloaded file (D-25).

import { createHash } from 'node:crypto';
import { readFileSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { SENTENCE_KINDS, type SentenceKind } from '../src/engine/types.ts';
import { FEATURE_VERSION, featureStrings, featurize, type FeatureInput } from '../src/engine/features.ts';
import { hash32 } from '../src/engine/hash.ts';
import { mulberry32, shuffleInPlace } from '../src/engine/rng.ts';
import { encodeInt8, encodeUint32 } from '../src/engine/b64.ts';
import { createClassifier, softmaxInPlace, type CurvePoint, type WeightsFile } from '../src/engine/model.ts';
import { buildRoster, readJsonl, rowInput, type Row } from './lib/rows.ts';
import { accuracy, confusion, formatTable, macroF1, prf } from './lib/metrics.ts';

const ROOT = join(import.meta.dirname, '..');
const TRAIN_PATH = join(ROOT, 'data/train.jsonl');
const DEV_PATH = join(ROOT, 'data/dev.jsonl');
const DEFAULT_OUT = join(ROOT, 'src/engine/weights/classifier.v1.json');

export const VERSION = 'classifier.v1';
export const DIM = 1 << 18;
export const HASH_SEED = 0x811c9dc5;
const K = SENTENCE_KINDS.length;

export type TrainConfig = {
  out: string;
  limit: number;
  epochs: number;
  seed: number;
  quiet: boolean;
  lr: number;
  l2: number;
  patience: number;
};

export const DEFAULTS: TrainConfig = {
  out: DEFAULT_OUT,
  limit: 0,
  epochs: 20,
  seed: 42,
  quiet: false,
  lr: 1.0,
  l2: 1e-4,
  patience: 3,
};

function parseArgs(argv: string[]): TrainConfig {
  const cfg = { ...DEFAULTS };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`missing value for ${a}`);
      return v;
    };
    const num = () => {
      const v = Number(next());
      if (!Number.isFinite(v)) throw new Error(`${a} expects a number`);
      return v;
    };
    if (a === '--out') cfg.out = resolve(next());
    else if (a === '--limit') cfg.limit = Math.max(0, Math.floor(num()));
    else if (a === '--epochs') cfg.epochs = Math.max(1, Math.floor(num()));
    else if (a === '--seed') cfg.seed = Math.floor(num());
    else if (a === '--lr') cfg.lr = num();
    else if (a === '--l2') cfg.l2 = num();
    else if (a === '--quiet') cfg.quiet = true;
    else throw new Error(`unknown argument ${a}`);
  }
  return cfg;
}

type Example = { idx: Uint32Array; val: Float32Array; y: number };

const round6 = (x: number) => Math.round(x * 1e6) / 1e6;

function labelIndex(label: string): number {
  const k = SENTENCE_KINDS.indexOf(label as SentenceKind);
  if (k < 0) throw new Error(`unknown label ${label}`);
  return k;
}

/** Logits of one example under float weights. */
function logits(W: Float64Array, b: Float64Array, x: Example, z: Float64Array): void {
  for (let k = 0; k < K; k++) z[k] = b[k];
  for (let j = 0; j < x.idx.length; j++) {
    const o = x.idx[j] * K;
    const v = x.val[j];
    for (let k = 0; k < K; k++) z[k] += W[o + k] * v;
  }
}

type EvalOut = { loss: number; pred: number[] };

function evaluate(W: Float64Array, b: Float64Array, xs: Example[]): EvalOut {
  const z = new Float64Array(K);
  let loss = 0;
  const pred: number[] = [];
  for (const x of xs) {
    logits(W, b, x, z);
    softmaxInPlace(z);
    loss -= Math.log(Math.max(z[x.y], 1e-12));
    let best = 0;
    for (let k = 1; k < K; k++) if (z[k] > z[best]) best = k;
    pred.push(best);
  }
  return { loss: xs.length ? loss / xs.length : 0, pred };
}

function confOf(gold: number[], pred: number[]): number[][] {
  return confusion(
    gold.map((g) => SENTENCE_KINDS[g]),
    pred.map((p) => SENTENCE_KINDS[p]),
    SENTENCE_KINDS,
  );
}

/** Quantize to per-class int8 and keep only buckets with any non-zero weight. */
function quantize(W: Float64Array): { rows: string; w: string; scale: number[]; shipped: number } {
  const scale: number[] = [];
  for (let k = 0; k < K; k++) {
    let m = 0;
    for (let r = 0; r < DIM; r++) m = Math.max(m, Math.abs(W[r * K + k]));
    scale.push(m > 0 ? round6(m / 127) || 1e-6 : 1);
  }
  const ids: number[] = [];
  const vals: number[] = [];
  for (let r = 0; r < DIM; r++) {
    const q: number[] = [];
    let any = false;
    for (let k = 0; k < K; k++) {
      const v = Math.max(-127, Math.min(127, Math.round(W[r * K + k] / scale[k])));
      q.push(v);
      if (v !== 0) any = true;
    }
    if (!any) continue;
    ids.push(r);
    vals.push(...q);
  }
  const delta = new Uint32Array(ids.length);
  for (let i = 0; i < ids.length; i++) delta[i] = i ? ids[i] - ids[i - 1] : ids[i];
  return { rows: encodeUint32(delta), w: encodeInt8(Int8Array.from(vals)), scale, shipped: ids.length };
}

function writeWeights(path: string, w: WeightsFile): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(w) + '\n');
}

function reload(path: string): WeightsFile {
  return JSON.parse(readFileSync(path, 'utf8')) as WeightsFile;
}

/** Grid-search the temperature minimizing dev NLL, from log-probabilities at T = 1. */
export function fitTemperature(logp: Float64Array[], gold: number[]): number {
  let bestT = 1;
  let bestNll = Infinity;
  const z = new Float64Array(K);
  for (let step = 0; step <= 90; step++) {
    const T = round6(0.5 + step * 0.05);
    let nll = 0;
    for (let i = 0; i < logp.length; i++) {
      for (let k = 0; k < K; k++) z[k] = logp[i][k] / T;
      softmaxInPlace(z);
      nll -= Math.log(Math.max(z[gold[i]], 1e-12));
    }
    if (nll < bestNll - 1e-12) {
      bestNll = nll;
      bestT = T;
    }
  }
  return bestT;
}

export function train(cfg: TrainConfig): WeightsFile {
  const log = (...a: unknown[]) => {
    if (!cfg.quiet) console.log(...a);
  };
  const trainText = readFileSync(TRAIN_PATH, 'utf8');
  const devText = readFileSync(DEV_PATH, 'utf8');
  const dataSha256 = createHash('sha256').update(trainText).update(devText).digest('hex');
  let trainRows: Row[] = readJsonl(TRAIN_PATH);
  let devRows: Row[] = readJsonl(DEV_PATH);
  const roster = buildRoster([...trainRows, ...devRows]);
  if (cfg.limit > 0) {
    trainRows = trainRows.slice(0, cfg.limit);
    devRows = devRows.slice(0, cfg.limit);
  }

  const trainInputs: FeatureInput[] = trainRows.map((r) => rowInput(r, roster));
  const devInputs: FeatureInput[] = devRows.map((r) => rowInput(r, roster));
  const toEx = (inp: FeatureInput, r: Row): Example => ({ ...featurize(inp, DIM, HASH_SEED), y: labelIndex(r.label) });
  const X = trainInputs.map((inp, i) => toEx(inp, trainRows[i]));
  const D = devInputs.map((inp, i) => toEx(inp, devRows[i]));
  const devGold = D.map((x) => x.y);

  // Collision check: distinct feature strings vs distinct buckets.
  const strs = new Set<string>();
  for (const inp of trainInputs) for (const s of featureStrings(inp)) strs.add(s);
  const buckets = new Set<number>();
  for (const s of strs) buckets.add(hash32(s, HASH_SEED) & (DIM - 1));
  log(`rows: train ${X.length}, dev ${D.length}; roster ${roster.length} names`);
  log(`features: ${strs.size} distinct strings -> ${buckets.size} buckets (${strs.size - buckets.size} collisions)`);

  // Inverse-frequency class weights.
  const counts = new Array<number>(K).fill(0);
  for (const x of X) counts[x.y]++;
  const cw = counts.map((c) => (c ? X.length / (K * c) : 0));
  log(`class weights: ${SENTENCE_KINDS.map((c, k) => `${c} ${cw[k].toFixed(3)}`).join(', ')}`);

  const W = new Float64Array(DIM * K);
  const G = new Float64Array(DIM * K);
  const b = new Float64Array(K);
  const Gb = new Float64Array(K);
  const z = new Float64Array(K);
  const g = new Float64Array(K);
  const rng = mulberry32(cfg.seed);
  const order = X.map((_, i) => i);
  const eps = 1e-8;

  let bestW = new Float64Array(W);
  let bestB = new Float64Array(b);
  let bestF1 = -1;
  let bestEpoch = 0;
  let since = 0;
  const curve: CurvePoint[] = [];

  for (let epoch = 1; epoch <= cfg.epochs; epoch++) {
    shuffleInPlace(order, rng);
    for (const i of order) {
      const x = X[i];
      logits(W, b, x, z);
      softmaxInPlace(z);
      for (let k = 0; k < K; k++) g[k] = cw[x.y] * (z[k] - (k === x.y ? 1 : 0));
      for (let j = 0; j < x.idx.length; j++) {
        const o = x.idx[j] * K;
        const v = x.val[j];
        for (let k = 0; k < K; k++) {
          const grad = g[k] * v + cfg.l2 * W[o + k];
          G[o + k] += grad * grad;
          W[o + k] -= (cfg.lr * grad) / (Math.sqrt(G[o + k]) + eps);
        }
      }
      for (let k = 0; k < K; k++) {
        Gb[k] += g[k] * g[k];
        b[k] -= (cfg.lr * g[k]) / (Math.sqrt(Gb[k]) + eps);
      }
    }
    const tr = evaluate(W, b, X);
    const dv = evaluate(W, b, D);
    const f1 = macroF1(confOf(devGold, dv.pred));
    curve.push({ epoch, trainLoss: round6(tr.loss), devLoss: round6(dv.loss), devMacroF1: round6(f1) });
    if (f1 > bestF1 + 1e-9) {
      bestF1 = f1;
      bestEpoch = epoch;
      bestW = new Float64Array(W);
      bestB = new Float64Array(b);
      since = 0;
    } else if (++since >= cfg.patience) {
      break;
    }
  }
  log('\n' + formatTable([['epoch', 'train loss', 'dev loss', 'dev macro-F1'], ...curve.map((c) => [c.epoch, c.trainLoss, c.devLoss, c.devMacroF1])]));
  log(`best epoch ${bestEpoch} (dev macro-F1 ${bestF1.toFixed(4)})`);

  const q = quantize(bestW);
  const file: WeightsFile = {
    version: VERSION,
    featureVersion: FEATURE_VERSION,
    seed: cfg.seed,
    dim: DIM,
    hashSeed: HASH_SEED,
    classes: [...SENTENCE_KINDS],
    temperature: 1,
    bias: [...bestB].map(round6),
    scale: q.scale,
    rows: q.rows,
    w: q.w,
    dataSha256,
    trainSize: X.length,
    devSize: D.length,
    bestEpoch,
    curve,
    metrics: { devActionF1: 0, devMacroF1: 0, devAccuracy: 0 },
  };
  writeWeights(cfg.out, file);

  // Temperature from the reloaded quantized model (argmax-invariant, so F1 is unchanged).
  const atT1 = createClassifier(reload(cfg.out));
  const logp = devInputs.map((inp) => atT1.predictRaw(inp, 1).map((p) => Math.log(Math.max(p, 1e-300))));
  file.temperature = fitTemperature(logp, devGold);
  writeWeights(cfg.out, file);

  // Metrics strictly from the reloaded file (D-25).
  const clf = createClassifier(reload(cfg.out));
  const pred = devInputs.map((inp) => SENTENCE_KINDS.indexOf(clf.predict(inp).kind));
  const conf = confOf(devGold, pred);
  file.metrics = {
    devActionF1: round6(prf(conf, SENTENCE_KINDS.indexOf('action')).f1),
    devMacroF1: round6(macroF1(conf)),
    devAccuracy: round6(accuracy(conf)),
  };
  writeWeights(cfg.out, file);

  const size = statSync(cfg.out).size;
  log(`\nshipped rows: ${q.shipped}; temperature ${file.temperature}; file ${cfg.out} (${size} bytes)`);
  log(
    '\n' +
      formatTable([
        ['class', 'precision', 'recall', 'F1', 'support'],
        ...SENTENCE_KINDS.map((c, k) => {
          const r = prf(conf, k);
          return [c, r.p, r.r, r.f1, r.support];
        }),
      ]),
  );
  log(`dev (reloaded file): action F1 ${file.metrics.devActionF1}, macro-F1 ${file.metrics.devMacroF1}, accuracy ${file.metrics.devAccuracy}`);
  return file;
}

if (import.meta.main) {
  train(parseArgs(process.argv));
}
