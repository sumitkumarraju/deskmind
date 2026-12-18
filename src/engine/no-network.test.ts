// Static zero-egress (D-18, T-01-20) and no-ML-dependency (D-01, T-01-22) checks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const ENGINE = import.meta.dirname;
const ROOT = join(ENGINE, '..', '..');

function engineFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...engineFiles(p));
    else if (name.endsWith('.ts') && !name.endsWith('.test.ts')) out.push(p);
  }
  return out;
}

const FORBIDDEN_APIS = ['fetch(', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'sendBeacon', 'importScripts', 'import('];

test('engine runtime files use no network APIs and only relative imports', () => {
  const files = engineFiles(ENGINE);
  assert.ok(files.length >= 10);
  for (const f of files) {
    const src = readFileSync(f, 'utf8');
    for (const api of FORBIDDEN_APIS) assert.ok(!src.includes(api), `${f} contains ${api}`);
    for (const m of src.matchAll(/^\s*(?:import|export)\b[^'"\n]*?from\s+['"]([^'"]+)['"]/gm)) {
      assert.ok(m[1].startsWith('./') || m[1].startsWith('../'), `${f} imports ${m[1]}`);
    }
    for (const m of src.matchAll(/^\s*import\s+['"]([^'"]+)['"]/gm)) {
      assert.ok(m[1].startsWith('./') || m[1].startsWith('../'), `${f} imports ${m[1]}`);
    }
  }
});

const FORBIDDEN_DEPS = [
  /^tensorflow$/, /^@tensorflow\//, /^onnxruntime/, /^compromise$/, /^chrono-node$/, /^natural$/, /^wink-/,
  /^@xenova\/transformers$/, /^brain\.js$/, /^ml-/, /^franc$/, /^nlp\.js$/, /^@nlpjs\//,
];

// @huggingface/transformers is allowed ONLY for on-device speech-to-text in src/speech/whisper.worker.ts (D-03). The extraction engine stays ML-library-free: see src/speech/boundary.test.ts.
// onnxruntime stays forbidden as a DIRECT dependency; it arrives transitively through transformers.
const ALLOWED_ML_DEPS: Record<string, string> = { '@huggingface/transformers': '4.3.2' };

test('package.json has no ML/NLP dependencies', () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as Record<string, Record<string, string> | undefined>;
  const all = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
  for (const d of Object.keys(all)) for (const re of FORBIDDEN_DEPS) assert.ok(!re.test(d), `forbidden dependency ${d}`);
  for (const [d, version] of Object.entries(ALLOWED_ML_DEPS)) {
    if (all[d] !== undefined) assert.equal(all[d], version, `${d} must be pinned exactly to ${version}`);
  }
});
