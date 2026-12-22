// Static boundary for on-device speech-to-text (D-03, WS-09, T-02-14..T-02-17).
// - Only src/speech/ may mention the ML runtime; only whisper.worker.ts may import it.
// - The Web Speech API is rejected everywhere (Chrome sends that audio to Google).
// - Speech code never uploads or persists audio.
// - The extraction engine never reaches into src/speech/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const SPEECH = import.meta.dirname;
const SRC = join(SPEECH, '..');
const WORKER = join(SPEECH, 'whisper.worker.ts');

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
const inSpeech = (p: string) => rel(p).startsWith('speech/');
const IMPORT_RE = /(?:import|export)\b[^'"]*?from\s+['"]([^'"]+)['"]|import\s*\(\s*['"]([^'"]+)['"]\s*\)|^\s*import\s+['"]([^'"]+)['"]/gm;

function imports(src: string): string[] {
  return [...src.matchAll(IMPORT_RE)].map((m) => m[1] ?? m[2] ?? m[3]);
}

test('only src/speech mentions the ML runtime, and only the worker imports transformers', () => {
  for (const f of sourceFiles(SRC)) {
    const src = readFileSync(f, 'utf8');
    if (!inSpeech(f)) {
      assert.ok(!src.includes('@huggingface/transformers'), `${rel(f)} mentions @huggingface/transformers`);
      assert.ok(!src.includes('onnxruntime-web'), `${rel(f)} mentions onnxruntime-web`);
      continue;
    }
    if (f === WORKER) continue;
    for (const spec of imports(src)) {
      assert.ok(!spec.startsWith('@huggingface/transformers'), `${rel(f)} imports ${spec}`);
      assert.ok(!spec.startsWith('onnxruntime-web'), `${rel(f)} imports ${spec}`);
    }
  }
});

test('no Web Speech API anywhere in src', () => {
  for (const f of sourceFiles(SRC)) {
    const src = readFileSync(f, 'utf8');
    for (const api of ['webkitSpeechRecognition', 'SpeechRecognition(', 'speechSynthesis']) {
      assert.ok(!src.includes(api), `${rel(f)} uses ${api}`);
    }
  }
});

test('speech code never uploads or persists audio', () => {
  const files = sourceFiles(SPEECH);
  for (const f of files) {
    const src = readFileSync(f, 'utf8');
    for (const api of ['fetch(', 'XMLHttpRequest', 'sendBeacon', 'WebSocket', 'localStorage', 'indexedDB']) {
      assert.ok(!src.includes(api), `${rel(f)} contains ${api}`);
    }
  }
});

test('whisper worker pins the model revision, timestamps and self-hosted wasm', (t) => {
  if (!existsSync(WORKER)) {
    t.skip('src/speech/whisper.worker.ts does not exist yet');
    return;
  }
  const src = readFileSync(WORKER, 'utf8');
  for (const rev of ['794207fec2761281fe63a23a94b7e9f53a4efbc1', 'ff4177021cc41f7db950912b73ea4fdf7d01d8e7', '36050c46d777d46dc4b5f43f6d90574fc38f8732', '5f3742e111fdb0ee9f6d5356e325a47bd7783b98']) {
    assert.ok(src.includes(rev), `pinned revision ${rev} missing`);
  }
  assert.ok(src.includes('return_timestamps: true'), 'return_timestamps: true missing');
  assert.ok(src.includes('allowRemoteModels = false'), 'remote models must stay off');
  assert.ok(!src.includes('trust_remote_code'), 'never run code from a model repo');
  assert.ok(src.includes('wasmPaths'), 'self-hosted wasmPaths missing');
});

test('the extraction engine never imports speech code', () => {
  for (const f of sourceFiles(join(SRC, 'engine'))) {
    for (const spec of imports(readFileSync(f, 'utf8'))) {
      assert.ok(!spec.includes('../speech/') && !spec.includes('/speech/'), `${rel(f)} imports ${spec}`);
    }
  }
});
