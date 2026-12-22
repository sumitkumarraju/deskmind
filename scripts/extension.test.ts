// The extension's promises, checked on its sources: fixed id, smallest permissions, no network code.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { EXTENSION_ID } from '../src/lib/call/protocol.ts';
import { checkOrigin, zip } from './lib/extension.ts';

const EXT = join(import.meta.dirname, '..', 'extension');
const manifest = JSON.parse(readFileSync(join(EXT, 'manifest.json'), 'utf8')) as Record<string, unknown> & { key: string };

test('the id the site connects to is the id the manifest key produces', () => {
  const hex = createHash('sha256').update(Buffer.from(manifest.key, 'base64')).digest('hex').slice(0, 32);
  assert.equal([...hex].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join(''), EXTENSION_ID);
});

test('only the permissions a call and its history need, and one site that may talk to it', () => {
  assert.deepEqual(manifest.permissions, ['activeTab', 'tabCapture', 'sidePanel', 'storage']);
  for (const key of ['host_permissions', 'optional_permissions', 'optional_host_permissions', 'content_scripts', 'web_accessible_resources']) {
    assert.equal(manifest[key], undefined, key);
  }
  assert.deepEqual(manifest.externally_connectable, { matches: ['__DESKMIND_ORIGIN__/*'] });
});

test('no network requests, remote code or HTML injection', () => {
  for (const name of readdirSync(join(EXT, 'src'))) {
    const src = readFileSync(join(EXT, 'src', name), 'utf8');
    for (const api of ['fetch(', 'XMLHttpRequest', 'sendBeacon', 'WebSocket', 'importScripts', 'eval(', 'innerHTML', 'insertAdjacentHTML']) {
      assert.ok(!src.includes(api), `${name} contains ${api}`);
    }
  }
  const html = readFileSync(join(EXT, 'panel.html'), 'utf8') + readFileSync(join(EXT, 'panel.css'), 'utf8');
  assert.ok(!/(?:src|href)="https?:|url\(['"]?https?:/.test(html));
});

test('the origin setting takes one https origin, or http on localhost', () => {
  assert.equal(checkOrigin('https://deskmind.example/'), 'https://deskmind.example');
  assert.equal(checkOrigin('http://localhost:5180'), 'http://localhost:5180');
  for (const bad of ['deskmind.example', 'http://deskmind.example', 'https://*.example.com', 'https://deskmind.example/app', 'javascript:alert(1)', '']) {
    assert.throws(() => checkOrigin(bad), undefined, bad);
  }
});

test('the zip holds the files and is the same every time', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dm-zip-'));
  try {
    writeFileSync(join(dir, 'a.txt'), 'hello hello hello');
    writeFileSync(join(dir, '.DS_Store'), 'x');
    const out = zip(dir, 'top');
    assert.deepEqual(out, zip(dir, 'top'));
    assert.equal(out.readUInt32LE(0), 0x04034b50);
    const nameLen = out.readUInt16LE(26);
    assert.equal(out.subarray(30, 30 + nameLen).toString(), 'top/a.txt');
    assert.equal(inflateRawSync(out.subarray(30 + nameLen, 30 + nameLen + out.readUInt32LE(18))).toString(), 'hello hello hello');
    assert.equal(out.readUInt16LE(out.length - 22 + 10), 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
