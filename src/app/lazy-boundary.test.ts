// D-19 lazy boundary: the record dialog and the speech client are reachable only through the
// lazy import in Workspace, so the initial /app bundle never pulls in recording code.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (/\.(ts|tsx)$/.test(name) && !name.endsWith('.test.ts')) out.push(p);
  }
  return out;
}

test('Workspace loads RecordDialog lazily only', () => {
  const src = read('src/app/Workspace.tsx');
  assert.ok(src.includes("import('./RecordDialog.tsx')"), 'Workspace must lazy-import RecordDialog');
  assert.ok(!src.includes("from './RecordDialog.tsx'"), 'Workspace must not statically import RecordDialog');
});

test('no app, component or lib module except RecordDialog references the speech client', () => {
  const files = [
    ...walk(join(ROOT, 'src/app')),
    ...walk(join(ROOT, 'src/components')),
    ...walk(join(ROOT, 'src/lib')),
    join(ROOT, 'src/main.tsx'),
  ];
  assert.ok(files.length > 10, 'expected to scan the app sources');
  for (const f of files) {
    const rel = relative(ROOT, f).split('\\').join('/');
    if (rel === 'src/app/RecordDialog.tsx') continue;
    const src = readFileSync(f, 'utf8');
    assert.ok(!src.includes('speech/client'), `${rel} references speech/client`);
    assert.ok(!/from ['"][./]*RecordDialog(\.tsx)?['"]/.test(src), `${rel} statically imports RecordDialog`);
  }
});

test('RecordDialog does not touch the ML runtime directly', () => {
  const src = read('src/app/RecordDialog.tsx');
  assert.ok(!src.includes('@huggingface/transformers'));
  assert.ok(src.includes('speech/client.ts'), 'RecordDialog drives recording through the speech client');
});
