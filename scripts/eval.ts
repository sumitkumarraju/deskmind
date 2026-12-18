// Deskmind evaluation (D-16, D-25).
//
//   node scripts/eval.ts [--weights path]
//
// Every number is computed from the weights file reloaded from disk, never from
// in-memory training state. This file holds the dev (sentence-level) section;
// Plan 07 adds the end-to-end transcript section on data/eval/.
// Sets process.exitCode = 1 when any target is missed.

import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { SENTENCE_KINDS, type SentenceKind } from '../src/engine/types.ts';
import { createClassifier, type Classifier, type WeightsFile } from '../src/engine/model.ts';
import { buildRoster, readJsonl, rowInput } from './lib/rows.ts';
import { accuracy, confusion, ece, formatTable, macroF1, prf, type PRF } from './lib/metrics.ts';

const ROOT = join(import.meta.dirname, '..');
const TRAIN_PATH = join(ROOT, 'data/train.jsonl');
const DEV_PATH = join(ROOT, 'data/dev.jsonl');
const DEFAULT_WEIGHTS = join(ROOT, 'src/engine/weights/classifier.v1.json');

export const TARGET_DEV_ACTION_F1 = 0.85;

export type Args = { weights: string };

export function parseArgs(argv: string[]): Args {
  const args: Args = { weights: DEFAULT_WEIGHTS };
  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === '--weights') {
      const v = argv[++i];
      if (!v) throw new Error('--weights expects a path');
      args.weights = resolve(v);
    } else {
      throw new Error(`unknown argument ${argv[i]}`);
    }
  }
  return args;
}

export function loadClassifier(path: string): Classifier {
  const w = JSON.parse(readFileSync(path, 'utf8')) as WeightsFile;
  return createClassifier(w);
}

export type DevError = { text: string; gold: SentenceKind; pred: SentenceKind; confidence: number; source: string };

export type DevResult = {
  n: number;
  confusion: number[][];
  perClass: Record<SentenceKind, PRF>;
  macroF1: number;
  accuracy: number;
  eceCalibrated: number;
  eceT1: number;
  errors: DevError[];
};

export function devSection(clf: Classifier): DevResult {
  const train = readJsonl(TRAIN_PATH);
  const dev = readJsonl(DEV_PATH);
  const roster = buildRoster([...train, ...dev]);
  const gold: SentenceKind[] = [];
  const pred: SentenceKind[] = [];
  const confT: number[] = [];
  const conf1: number[] = [];
  const correct: boolean[] = [];
  const errors: DevError[] = [];
  for (const row of dev) {
    const inp = rowInput(row, roster);
    const p = clf.predict(inp);
    const raw1 = clf.predictRaw(inp, 1);
    const g = row.label as SentenceKind;
    gold.push(g);
    pred.push(p.kind);
    confT.push(p.confidence);
    conf1.push(Math.max(...raw1));
    correct.push(p.kind === g);
    if (p.kind !== g) errors.push({ text: row.text, gold: g, pred: p.kind, confidence: p.confidence, source: row.source });
  }
  const cm = confusion(gold, pred, SENTENCE_KINDS);
  const perClass = {} as Record<SentenceKind, PRF>;
  SENTENCE_KINDS.forEach((k, i) => (perClass[k] = prf(cm, i)));
  errors.sort((a, b) => b.confidence - a.confidence || a.text.localeCompare(b.text));
  return {
    n: dev.length,
    confusion: cm,
    perClass,
    macroF1: macroF1(cm),
    accuracy: accuracy(cm),
    eceCalibrated: ece(confT, correct),
    eceT1: ece(conf1, correct),
    errors: errors.slice(0, 20),
  };
}

export function printDev(r: DevResult): void {
  console.log(`\n== Dev sentences (${r.n}) ==\n`);
  console.log(
    formatTable([
      ['class', 'precision', 'recall', 'F1', 'support'],
      ...SENTENCE_KINDS.map((k) => [k, r.perClass[k].p, r.perClass[k].r, r.perClass[k].f1, r.perClass[k].support]),
    ]),
  );
  console.log(`\nmacro-F1 ${r.macroF1.toFixed(4)}  accuracy ${r.accuracy.toFixed(4)}`);
  console.log(`ECE (10 bins): T=1 ${r.eceT1.toFixed(4)} -> calibrated ${r.eceCalibrated.toFixed(4)}`);
  console.log('\nconfusion (rows gold, cols pred):');
  console.log(formatTable([['gold \\ pred', ...SENTENCE_KINDS], ...SENTENCE_KINDS.map((k, i) => [k, ...r.confusion[i]])]));
  console.log(`\nhighest-confidence errors (${r.errors.length}):`);
  for (const e of r.errors) console.log(`  ${e.confidence.toFixed(3)}  gold ${e.gold.padEnd(8)} pred ${e.pred.padEnd(8)} ${e.text}  [${e.source}]`);
}

export type Target = { name: string; value: number; pass: boolean };

export function printTargets(targets: Target[]): boolean {
  console.log('\n== TARGETS ==');
  for (const t of targets) console.log(`${t.name} : ${t.pass ? 'PASS' : 'FAIL'} (${t.value.toFixed(4)})`);
  return targets.every((t) => t.pass);
}

function main(): void {
  const args = parseArgs(process.argv);
  const clf = loadClassifier(args.weights);
  console.log(`weights: ${args.weights} (${clf.version})`);
  const dev = devSection(clf);
  printDev(dev);
  const actionF1 = dev.perClass.action.f1;
  const ok = printTargets([{ name: `dev action F1 >= ${TARGET_DEV_ACTION_F1}`, value: actionF1, pass: actionF1 >= TARGET_DEV_ACTION_F1 }]);
  if (!ok) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
