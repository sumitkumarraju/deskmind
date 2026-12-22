// D-5 / T-04-19: the Whisper weights are served from Deskmind's own origin. They are fetched at
// build time from a pinned revision and every file must match the committed sha256 and size.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fetchWhisper, isSafePath, readManifests, verifyBytes, verifyFile } from './fetch-whisper.mjs';

type Entry = { path: string; sha256: string; size: number; repo?: string; revision?: string };
type Manifest = { model: string; repo?: string; revision: string; files: Entry[] };

const ROOT = join(import.meta.dirname, '..');
const manifests = readManifests() as Manifest[];
const worker = readFileSync(join(ROOT, 'src/speech/whisper.worker.ts'), 'utf8');

// What a Whisper ASR pipeline in transformers 4.3.2 requests on WebAssembly (logged during a load).
// On WebGPU it takes one other encoder instead of the quantized one.
const Q8_FILES = [
  'config.json',
  'generation_config.json',
  'preprocessor_config.json',
  'tokenizer.json',
  'tokenizer_config.json',
  'onnx/encoder_model_quantized.onnx',
  'onnx/decoder_model_merged_quantized.onnx',
];

const gpuEncoder = (model: string) => (model.endsWith('whisper-small') ? 'q4' : 'fp16');

const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

test('manifest pins exactly the worker models and their revisions', () => {
  const pinned = [...worker.matchAll(/\{ id: '([^']+)', revision: '([0-9a-f]{40})' \}/g)].map((m) => `${m[1]}@${m[2]}`);
  assert.deepEqual(pinned.sort(), manifests.map((m) => `${m.model}@${m.revision}`).sort());
  assert.deepEqual(
    manifests.map((m) => m.model).sort(),
    ['deskmind/whisper-hinglish', 'onnx-community/whisper-small', 'onnx-community/whisper-tiny', 'onnx-community/whisper-tiny.en'],
  );
});

test('every manifest file has a 64-hex sha256 and a positive size', () => {
  for (const manifest of manifests) {
    assert.ok(manifest.files.length > 0);
    assert.match(manifest.revision, /^[0-9a-f]{40}$/);
    for (const f of manifest.files) {
      assert.match(f.sha256, /^[0-9a-f]{64}$/, f.path);
      assert.ok(Number.isInteger(f.size) && f.size > 0, f.path);
    }
  }
});

test('manifest paths are relative, safe and exactly the pipeline files for both backends', () => {
  for (const manifest of manifests) {
    for (const f of manifest.files) {
      assert.ok(isSafePath(f.path), f.path);
      assert.ok(!f.path.startsWith('/') && !f.path.split('/').includes('..'), f.path);
    }
    assert.deepEqual([...manifest.files.map((f) => f.path)].sort(), [...Q8_FILES, `onnx/encoder_model_${gpuEncoder(manifest.model)}.onnx`].sort(), manifest.model);
  }
});

test('isSafePath rejects traversal, absolute and odd paths', () => {
  for (const bad of ['../x.json', 'a/../../x', '/etc/passwd', 'a\\b.json', '', 'a//b.json', './a.json', 'C:/x']) {
    assert.equal(isSafePath(bad), false, bad);
  }
  assert.equal(isSafePath('onnx/encoder_model_quantized.onnx'), true);
});

test('verifyBytes / verifyFile accept the right bytes and reject a tampered file', () => {
  const dir = mkdtempSync(join(tmpdir(), 'whisper-verify-'));
  try {
    const good = new TextEncoder().encode('{"model_type":"whisper"}');
    const entry = { path: 'config.json', sha256: sha(good), size: good.length };
    assert.equal(verifyBytes(good, entry), true);
    const file = join(dir, 'config.json');
    writeFileSync(file, good);
    assert.equal(verifyFile(file, entry), true);
    writeFileSync(file, '{"model_type":"whisPer"}'); // same size, one byte changed
    assert.equal(verifyFile(file, entry), false);
    assert.equal(verifyFile(join(dir, 'missing.json'), entry), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('fetchWhisper downloads from the pinned revision, verifies, then skips verified files', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'whisper-fetch-'));
  try {
    const body = new TextEncoder().encode('weights');
    const m = { model: 'org/model', revision: 'a'.repeat(40), files: [{ path: 'onnx/m.onnx', sha256: sha(body), size: body.length }] };
    const urls: string[] = [];
    const fake = async (url: string) => {
      urls.push(url);
      return new Response(body, { status: 200 });
    };
    const first = await fetchWhisper({ manifest: m, dest: dir, fetchImpl: fake, log: () => {} });
    assert.deepEqual(urls, [`https://huggingface.co/org/model/resolve/${'a'.repeat(40)}/onnx/m.onnx`]);
    assert.deepEqual(first, { downloaded: 1, skipped: 0 });
    assert.equal(verifyFile(join(dir, 'org/model/onnx/m.onnx'), m.files[0]), true);
    const second = await fetchWhisper({ manifest: m, dest: dir, fetchImpl: fake, log: () => {} });
    assert.deepEqual(second, { downloaded: 0, skipped: 1 });
    assert.equal(urls.length, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a file can come from another pinned repo and is served from the model folder', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'whisper-repo-'));
  try {
    const body = new TextEncoder().encode('weights');
    const file = { sha256: sha(body), size: body.length };
    const m = {
      model: 'deskmind/m',
      repo: 'org/a',
      revision: 'a'.repeat(40),
      files: [{ path: 'x.onnx', ...file }, { path: 'y.onnx', ...file, repo: 'org/b', revision: 'b'.repeat(40) }],
    };
    const urls: string[] = [];
    const fake = async (url: string) => {
      urls.push(url);
      return new Response(body, { status: 200 });
    };
    await fetchWhisper({ manifest: m, dest: dir, fetchImpl: fake, log: () => {} });
    assert.deepEqual(urls, [`https://huggingface.co/org/a/resolve/${'a'.repeat(40)}/x.onnx`, `https://huggingface.co/org/b/resolve/${'b'.repeat(40)}/y.onnx`]);
    assert.ok(existsSync(join(dir, 'deskmind/m/y.onnx')));
    await assert.rejects(fetchWhisper({ manifest: { ...m, files: [{ path: 'z', ...file, repo: '../evil' }] }, dest: dir, fetchImpl: fake, log: () => {} }), /unsafe repo/);
    await assert.rejects(fetchWhisper({ manifest: { ...m, files: [{ path: 'z', ...file, revision: 'main' }] }, dest: dir, fetchImpl: fake, log: () => {} }), /full commit hash/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('fetchWhisper fails on a hash mismatch and leaves no file behind', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'whisper-bad-'));
  try {
    const m = { model: 'org/model', revision: 'b'.repeat(40), files: [{ path: 'config.json', sha256: sha(new TextEncoder().encode('real')), size: 4 }] };
    const tampered = async () => new Response('fake', { status: 200 });
    await assert.rejects(fetchWhisper({ manifest: m, dest: dir, fetchImpl: tampered, log: () => {} }), /sha256 mismatch/);
    assert.equal(existsSync(join(dir, 'org/model/config.json')), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('fetchWhisper fails on an HTTP error and on an unsafe manifest path', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'whisper-err-'));
  try {
    const entry = { path: 'config.json', sha256: 'c'.repeat(64), size: 1 };
    const notFound = async () => new Response('nope', { status: 404 });
    await assert.rejects(
      fetchWhisper({ manifest: { model: 'org/model', revision: 'c'.repeat(40), files: [entry] }, dest: dir, fetchImpl: notFound, log: () => {}, retries: 1 }),
      /HTTP 404/,
    );
    await assert.rejects(
      fetchWhisper({ manifest: { model: 'org/model', revision: 'c'.repeat(40), files: [{ ...entry, path: '../x' }] }, dest: dir, fetchImpl: notFound, log: () => {} }),
      /unsafe path/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
