// Evaluation metrics shared by train.ts and eval.ts. Plain arithmetic, no dependencies.

/** Confusion matrix: conf[gold][pred]. Labels outside `classes` are ignored. */
export function confusion(gold: readonly string[], pred: readonly string[], classes: readonly string[]): number[][] {
  if (gold.length !== pred.length) throw new Error('confusion: gold and pred lengths differ');
  const K = classes.length;
  const ix = new Map(classes.map((c, i) => [c, i]));
  const m = Array.from({ length: K }, () => new Array<number>(K).fill(0));
  for (let i = 0; i < gold.length; i++) {
    const g = ix.get(gold[i]);
    const p = ix.get(pred[i]);
    if (g === undefined || p === undefined) continue;
    m[g][p]++;
  }
  return m;
}

export type PRF = { p: number; r: number; f1: number; support: number };

export function prf(conf: number[][], k: number): PRF {
  const tp = conf[k][k];
  let predicted = 0;
  let support = 0;
  for (let i = 0; i < conf.length; i++) {
    predicted += conf[i][k];
    support += conf[k][i];
  }
  const p = predicted ? tp / predicted : 0;
  const r = support ? tp / support : 0;
  const f1 = p + r ? (2 * p * r) / (p + r) : 0;
  return { p, r, f1, support };
}

/** Mean per-class F1 over classes that have gold examples or predictions. */
export function macroF1(conf: number[][]): number {
  let sum = 0;
  let n = 0;
  for (let k = 0; k < conf.length; k++) {
    let col = 0;
    let row = 0;
    for (let i = 0; i < conf.length; i++) {
      col += conf[i][k];
      row += conf[k][i];
    }
    if (!col && !row) continue;
    sum += prf(conf, k).f1;
    n++;
  }
  return n ? sum / n : 0;
}

export function accuracy(conf: number[][]): number {
  let ok = 0;
  let all = 0;
  for (let i = 0; i < conf.length; i++) {
    for (let j = 0; j < conf.length; j++) {
      all += conf[i][j];
      if (i === j) ok += conf[i][j];
    }
  }
  return all ? ok / all : 0;
}

/** Expected calibration error with equal-width confidence bins. */
export function ece(confidences: readonly number[], correct: readonly boolean[], bins = 10): number {
  const n = confidences.length;
  if (!n) return 0;
  const cnt = new Array<number>(bins).fill(0);
  const conf = new Array<number>(bins).fill(0);
  const acc = new Array<number>(bins).fill(0);
  for (let i = 0; i < n; i++) {
    const c = Math.min(1, Math.max(0, confidences[i]));
    const b = Math.min(bins - 1, Math.floor(c * bins));
    cnt[b]++;
    conf[b] += c;
    if (correct[i]) acc[b]++;
  }
  let e = 0;
  for (let b = 0; b < bins; b++) if (cnt[b]) e += (cnt[b] / n) * Math.abs(acc[b] / cnt[b] - conf[b] / cnt[b]);
  return e;
}

export const STOPWORDS: ReadonlySet<string> = new Set([
  'a', 'an', 'the', 'to', 'of', 'for', 'and', 'or', 'on', 'in', 'at', 'by', 'with', 'from', 'this', 'that', 'it',
  'is', 'be', 'we', 'i', 'you', 'our', 'my', 'your', 'please',
]);

/** Lowercase, strip punctuation, drop stopwords. */
export function tokenize(s: string): string[] {
  return String(s ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .split(/\s+/)
    .filter((t) => t && !STOPWORDS.has(t));
}

/** Token-multiset F1 between two strings (SQuAD style). */
export function tokenF1(a: string, b: string): number {
  const ta = tokenize(a);
  const tb = tokenize(b);
  if (!ta.length && !tb.length) return 1;
  if (!ta.length || !tb.length) return 0;
  const counts = new Map<string, number>();
  for (const t of tb) counts.set(t, (counts.get(t) ?? 0) + 1);
  let common = 0;
  for (const t of ta) {
    const c = counts.get(t) ?? 0;
    if (c > 0) {
      common++;
      counts.set(t, c - 1);
    }
  }
  if (!common) return 0;
  const p = common / ta.length;
  const r = common / tb.length;
  return (2 * p * r) / (p + r);
}

/** Plain-text table; first row is the header. Numbers print with 4 decimals. */
export function formatTable(rows: (string | number)[][]): string {
  const cells = rows.map((r) => r.map((c) => (typeof c === 'number' ? (Number.isInteger(c) ? String(c) : c.toFixed(4)) : c)));
  const widths: number[] = [];
  for (const r of cells) r.forEach((c, i) => (widths[i] = Math.max(widths[i] ?? 0, c.length)));
  const line = (r: string[]) => r.map((c, i) => c.padEnd(widths[i])).join(' | ').trimEnd();
  const out = [line(cells[0] ?? []), widths.map((w) => '-'.repeat(w)).join('-|-')];
  for (const r of cells.slice(1)) out.push(line(r));
  return out.join('\n');
}
