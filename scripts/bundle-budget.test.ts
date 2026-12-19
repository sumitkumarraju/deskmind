// D-19 bundle budget: the JavaScript needed to open /app stays under 250 KB gzip and carries no
// speech-to-text runtime (transformers.js, onnxruntime, Whisper). Reads dist/.vite/manifest.json,
// so it only runs after `npx vite build`; otherwise it is reported as skipped.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const ROOT = join(import.meta.dirname, '..');
const DIST = join(ROOT, 'dist');
const MANIFEST = join(DIST, '.vite', 'manifest.json');
const BUDGET = 250 * 1024;
const LAZY_ROUTES = ['src/app/Workspace.tsx'];
const FORBIDDEN = ['onnxruntime', '@huggingface/transformers', 'whisper-tiny', 'whisper-small'];

type Chunk = { file: string; src?: string; isEntry?: boolean; imports?: string[] };

if (!existsSync(MANIFEST)) {
  test.skip('bundle budget: dist/.vite/manifest.json not found; run npx vite build first');
} else {
  const manifest = JSON.parse(readFileSync(MANIFEST, 'utf8')) as Record<string, Chunk>;

  const collected = new Set<string>();
  const visit = (key: string) => {
    const c = manifest[key];
    if (!c || collected.has(c.file)) return;
    collected.add(c.file);
    for (const imp of c.imports ?? []) visit(imp);
  };
  for (const [key, c] of Object.entries(manifest)) if (c.isEntry) visit(key);
  for (const [key, c] of Object.entries(manifest)) if (c.src && LAZY_ROUTES.includes(c.src)) visit(key);
  const jsFiles = [...collected].filter((f) => f.endsWith('.js'));

  test('initial /app JavaScript is under 250 KB gzip', () => {
    assert.ok(jsFiles.length > 0, 'no entry JavaScript found in the manifest');
    let total = 0;
    for (const f of jsFiles) total += gzipSync(readFileSync(join(DIST, f))).length;
    console.log(`bundle budget: ${(total / 1024).toFixed(1)} KB gzip across ${jsFiles.length} file(s) (limit 250 KB)`);
    assert.ok(total < BUDGET, `initial JS is ${(total / 1024).toFixed(1)} KB gzip, over the 250 KB budget`);
  });

  test('initial /app JavaScript carries no speech-to-text runtime', () => {
    for (const f of jsFiles) {
      const src = readFileSync(join(DIST, f), 'utf8');
      for (const s of FORBIDDEN) assert.ok(!src.includes(s), `${f} contains ${s}`);
      assert.ok(!/whisper\.worker/.test(f), `${f} is the speech worker`);
    }
    const workerEntry = Object.values(manifest).find((c) => c.src === 'src/speech/whisper.worker.ts');
    if (workerEntry) assert.ok(!collected.has(workerEntry.file), 'speech worker is in the initial bundle');
    const assets = join(DIST, 'assets');
    if (existsSync(assets)) {
      for (const name of readdirSync(assets)) {
        if (/^whisper\.worker-.*\.js$/.test(name)) assert.ok(!collected.has(`assets/${name}`), `${name} is in the initial bundle`);
      }
    }
  });
}
