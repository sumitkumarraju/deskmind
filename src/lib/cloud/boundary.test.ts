// Static boundary for the cloud SDK (04-02, D-19 budget): only src/lib/cloud/backend.ts may reach
// @aws-amplifygen3/*, and only through import(), so the SDK never lands in the initial bundle.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { SDK_SESSION_KEY, backendConfig, clearSdkSession, sessionStoreFor, socialReturnStores } from './backend.ts';
import { MemStorage, installBrowser } from './testkit.test-util.ts';

const SRC = join(import.meta.dirname, '..', '..');
const BACKEND = join(SRC, 'lib', 'cloud', 'backend.ts');

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...sourceFiles(p));
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(p);
  }
  return out;
}

const rel = (p: string) => relative(SRC, p).split(sep).join('/');
const STATIC_RE = /(?:^|\n)\s*(?:import|export)\b[^'"]*?from\s+['"]([^'"]+)['"]|(?:^|\n)\s*import\s+['"]([^'"]+)['"]/g;

function staticImports(src: string): string[] {
  return [...src.matchAll(STATIC_RE)].map((m) => m[1] ?? m[2]);
}

test('only src/lib/cloud/backend.ts mentions @aws-amplifygen3/', () => {
  const files = sourceFiles(SRC);
  assert.ok(files.length > 20, 'expected to scan the app sources');
  for (const f of files) {
    if (f === BACKEND) continue;
    assert.ok(!readFileSync(f, 'utf8').includes('@aws-amplifygen3/'), `${rel(f)} mentions @aws-amplifygen3/`);
  }
});

test('backend.ts loads the SDK with import() only', () => {
  const src = readFileSync(BACKEND, 'utf8');
  for (const spec of staticImports(src)) assert.ok(!spec.startsWith('@aws-amplifygen3/'), `static import of ${spec}`);
  assert.match(src, /import\(\s*'@aws-amplifygen3\/backend-client-js'\s*\)\.then/);
});

test('main.tsx and session.ts never import backend.ts statically', () => {
  for (const f of [join(SRC, 'main.tsx'), join(SRC, 'lib', 'session.ts')]) {
    for (const spec of staticImports(readFileSync(f, 'utf8'))) {
      assert.ok(!/cloud\/backend(\.ts)?$/.test(spec), `${rel(f)} statically imports ${spec}`);
    }
  }
  assert.ok(!readFileSync(join(SRC, 'lib', 'session.ts'), 'utf8').includes('cloud/backend'), 'session.ts references backend.ts');
});

test('backendConfig is null without a URL or key', () => {
  assert.equal(backendConfig('', 'k'), null);
  assert.equal(backendConfig('http://localhost:3001', ''), null);
  assert.equal(backendConfig(undefined, undefined), null);
  assert.equal(backendConfig('  ', ' '), null);
  assert.deepEqual(backendConfig('http://localhost:3001', 'hpk_v1.local'), { url: 'http://localhost:3001', key: 'hpk_v1.local' });
});

test('Remember me picks the session store', () => {
  assert.equal(sessionStoreFor(true), 'localStorage');
  assert.equal(sessionStoreFor(false), 'sessionStorage');
});

test('MD-06: after a social redirect only the store the sign-in page picked is read', () => {
  const { local } = installBrowser();
  local.setItem('deskmind:auth-store', 'sessionStorage');
  assert.deepEqual(socialReturnStores(), ['sessionStorage']);
  local.setItem('deskmind:auth-store', 'localStorage');
  assert.deepEqual(socialReturnStores(), ['localStorage']);
});

test('MD-06: clearSdkSession removes a leftover SDK token from both stores', () => {
  const a = new MemStorage({ [SDK_SESSION_KEY]: 'token-a', other: 'x' });
  const b = new MemStorage({ [SDK_SESSION_KEY]: 'token-b' });
  clearSdkSession([a, b]);
  assert.equal(a.getItem(SDK_SESSION_KEY), null);
  assert.equal(b.getItem(SDK_SESSION_KEY), null);
  assert.equal(a.getItem('other'), 'x');
});
