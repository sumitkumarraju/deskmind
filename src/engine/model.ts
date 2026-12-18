// Softmax logistic-regression inference over sparse int8 weights.
// No weights import here so scripts/train.ts can use it before any weights file exists.
import { SENTENCE_KINDS, type SentenceKind } from './types.ts';
import { FEATURE_VERSION, featurize, type FeatureInput } from './features.ts';
import { decodeInt8, decodeUint32 } from './b64.ts';

export type CurvePoint = { epoch: number; trainLoss: number; devLoss: number; devMacroF1: number };

export type WeightsFile = {
  version: string;
  featureVersion: number;
  seed: number;
  dim: number;
  hashSeed: number;
  classes: SentenceKind[];
  temperature: number;
  bias: number[];
  scale: number[];
  rows: string;
  w: string;
  dataSha256: string;
  trainSize: number;
  devSize: number;
  bestEpoch: number;
  curve: CurvePoint[];
  metrics: { devActionF1: number; devMacroF1: number; devAccuracy: number };
};

export type Prediction = { kind: SentenceKind; probs: Record<SentenceKind, number>; confidence: number };

export type Classifier = {
  version: string;
  predict(inp: FeatureInput): Prediction;
  predictRaw(inp: FeatureInput, temperature?: number): Float64Array;
};

export function softmaxInPlace(z: Float64Array): void {
  let m = -Infinity;
  for (let k = 0; k < z.length; k++) if (z[k] > m) m = z[k];
  let s = 0;
  for (let k = 0; k < z.length; k++) {
    z[k] = Math.exp(z[k] - m);
    s += z[k];
  }
  for (let k = 0; k < z.length; k++) z[k] /= s;
}

/** Delta-decode sorted bucket ids (first value absolute, then gaps). */
export function undelta(a: Uint32Array): Uint32Array {
  const out = new Uint32Array(a.length);
  let acc = 0;
  for (let i = 0; i < a.length; i++) {
    acc = (acc + a[i]) >>> 0;
    out[i] = acc;
  }
  return out;
}

export function createClassifier(w: WeightsFile): Classifier {
  if (!w || typeof w !== 'object') throw new Error('classifier: weights missing');
  if (w.featureVersion !== FEATURE_VERSION) {
    throw new Error(`classifier: featureVersion ${w.featureVersion} does not match FEATURE_VERSION ${FEATURE_VERSION}`);
  }
  const K = SENTENCE_KINDS.length;
  if (!Array.isArray(w.classes) || w.classes.length !== K || w.classes.some((c, i) => c !== SENTENCE_KINDS[i])) {
    throw new Error('classifier: classes do not match SENTENCE_KINDS');
  }
  if (!Number.isInteger(w.dim) || w.dim <= 0 || (w.dim & (w.dim - 1)) !== 0) throw new Error('classifier: dim must be a power of two');
  if (!Array.isArray(w.bias) || w.bias.length !== K || !Array.isArray(w.scale) || w.scale.length !== K) {
    throw new Error('classifier: bias/scale length mismatch');
  }
  if (!(w.temperature > 0)) throw new Error('classifier: temperature must be positive');
  const rows = undelta(decodeUint32(w.rows));
  const q = decodeInt8(w.w);
  if (q.length !== rows.length * K) throw new Error('classifier: weight array length mismatch');
  const rowOf = new Map<number, number>();
  for (let i = 0; i < rows.length; i++) {
    if (rows[i] >= w.dim) throw new Error('classifier: bucket id out of range');
    rowOf.set(rows[i], i);
  }
  const bias = Float64Array.from(w.bias);
  const scale = Float64Array.from(w.scale);

  function predictRaw(inp: FeatureInput, temperature = w.temperature): Float64Array {
    const { idx, val } = featurize(inp, w.dim, w.hashSeed);
    const z = new Float64Array(K);
    const acc = new Float64Array(K);
    for (let j = 0; j < idx.length; j++) {
      const r = rowOf.get(idx[j]);
      if (r === undefined) continue;
      const o = r * K;
      for (let k = 0; k < K; k++) acc[k] += val[j] * q[o + k];
    }
    for (let k = 0; k < K; k++) z[k] = (bias[k] + acc[k] * scale[k]) / temperature;
    softmaxInPlace(z);
    return z;
  }

  function predict(inp: FeatureInput): Prediction {
    const p = predictRaw(inp);
    let best = 0;
    for (let k = 1; k < K; k++) if (p[k] > p[best]) best = k;
    const probs = {} as Record<SentenceKind, number>;
    for (let k = 0; k < K; k++) probs[SENTENCE_KINDS[k]] = p[k];
    return { kind: SENTENCE_KINDS[best], probs, confidence: p[best] };
  }

  return { version: w.version, predict, predictRaw };
}
