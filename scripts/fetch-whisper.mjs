#!/usr/bin/env node
// D-5 / T-04-19: fetch every Whisper model the speech worker can load (tiny.en for English, tiny
// for language detection, a Hinglish fine-tune, small for other languages) at build time, so the browser loads them
// from Deskmind's own origin (/models/<model>/...) and never from huggingface.co. The browser
// downloads the last two only when they are needed.
// Every file comes from the pinned revision in scripts/whisper-manifest.json and must match its
// sha256 and size; a mismatch or HTTP error exits 1 and fails the build. No dependencies.
// Usage: node scripts/fetch-whisper.mjs   (writes public/models/, which is gitignored)
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const MANIFEST_PATH = join(HERE, 'whisper-manifest.json');
export const DEFAULT_DEST = join(HERE, '..', 'public', 'models');
const HOST = 'https://huggingface.co';

/** `repo` and `revision` on a file override the model's own. @typedef {{ path: string, sha256: string, size: number, repo?: string, revision?: string }} Entry */
/** `model` is the folder it is served from; `repo` is where it comes from, when that differs. @typedef {{ model: string, repo?: string, revision: string, files: Entry[] }} Manifest */
/** @typedef {{ models: Manifest[] }} ManifestFile */

/** A relative POSIX path with plain segments only: no '..', '.', empty segment, backslash or drive. */
export function isSafePath(/** @type {string} */ p) {
  if (typeof p !== 'string' || p.length === 0 || p.startsWith('/') || p.includes('\\') || p.includes(':')) return false;
  return p.split('/').every((s) => s.length > 0 && s !== '.' && s !== '..' && /^[A-Za-z0-9._-]+$/.test(s));
}

/** @param {Uint8Array} bytes @param {Entry} entry */
export function verifyBytes(bytes, entry) {
  if (bytes.length !== entry.size) return false;
  return createHash('sha256').update(bytes).digest('hex') === entry.sha256;
}

/** @param {string} file @param {Entry} entry */
export function verifyFile(file, entry) {
  if (!existsSync(file)) return false;
  return verifyBytes(readFileSync(file), entry);
}

/** The per-model manifests in scripts/whisper-manifest.json. @returns {Manifest[]} */
export function readManifests(path = MANIFEST_PATH) {
  /** @type {ManifestFile} */
  const file = JSON.parse(readFileSync(path, 'utf8'));
  if (!Array.isArray(file.models) || file.models.length === 0) throw new Error('manifest has no models');
  return file.models;
}

/**
 * Fetches and verifies one model.
 * @param {{ manifest?: Manifest, dest?: string, fetchImpl?: (url: string) => Promise<Response>,
 *   log?: (msg: string) => void, retries?: number }} [opts]
 * @returns {Promise<{ downloaded: number, skipped: number }>}
 */
export async function fetchWhisper(opts = {}) {
  const manifest = opts.manifest ?? readManifests()[0];
  const dest = opts.dest ?? DEFAULT_DEST;
  const fetchImpl = opts.fetchImpl ?? ((url) => fetch(url));
  const log = opts.log ?? ((msg) => console.log(msg));
  const retries = opts.retries ?? 3;

  if (!isSafePath(manifest.model)) throw new Error(`unsafe model id: ${manifest.model}`);
  for (const x of [manifest, ...manifest.files]) {
    if (x.repo !== undefined && !isSafePath(x.repo)) throw new Error(`unsafe repo id: ${x.repo}`);
    if (x.revision !== undefined && !/^[0-9a-f]{40}$/.test(x.revision)) throw new Error(`revision must be a full commit hash: ${x.revision}`);
  }
  if (!manifest.revision) throw new Error('manifest has no revision');

  let downloaded = 0;
  let skipped = 0;
  for (const entry of manifest.files) {
    if (!isSafePath(entry.path)) throw new Error(`unsafe path in manifest: ${entry.path}`);
    const target = join(dest, manifest.model, entry.path);
    if (verifyFile(target, entry)) {
      skipped++;
      continue;
    }
    const url = `${HOST}/${entry.repo ?? manifest.repo ?? manifest.model}/resolve/${entry.revision ?? manifest.revision}/${entry.path}`;
    let bytes;
    for (let attempt = 1; ; attempt++) {
      try {
        const res = await fetchImpl(url);
        if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
        bytes = new Uint8Array(await res.arrayBuffer());
        break;
      } catch (e) {
        if (attempt >= retries) throw e;
        log(`retry ${attempt}/${retries - 1}: ${entry.path} (${e instanceof Error ? e.message : String(e)})`);
      }
    }
    if (!verifyBytes(bytes, entry)) {
      throw new Error(`sha256 mismatch for ${entry.path} at revision ${entry.revision ?? manifest.revision}`);
    }
    mkdirSync(dirname(target), { recursive: true });
    const tmp = `${target}.part`;
    writeFileSync(tmp, bytes);
    renameSync(tmp, target);
    downloaded++;
    log(`fetched ${entry.path} (${entry.size} bytes, sha256 ok)`);
  }
  log(`whisper weights ready in ${join(dest, manifest.model)}: ${downloaded} downloaded, ${skipped} already verified`);
  return { downloaded, skipped };
}

/** Fetches and verifies every model in the manifest file. */
export async function fetchAll(opts = {}) {
  let downloaded = 0;
  let skipped = 0;
  // Side by side: the builder has a time limit and the weights are most of the wait.
  for (const r of await Promise.all(readManifests().map((manifest) => fetchWhisper({ ...opts, manifest })))) {
    downloaded += r.downloaded;
    skipped += r.skipped;
  }
  return { downloaded, skipped };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  fetchAll().catch((e) => {
    console.error(`fetch-whisper failed: ${e instanceof Error ? e.message : String(e)}`);
    // A partial download must never be served.
    try {
      for (const manifest of readManifests())
        for (const f of manifest.files) if (isSafePath(f.path) && isSafePath(manifest.model)) rmSync(join(DEFAULT_DEST, manifest.model, `${f.path}.part`), { force: true });
    } catch {
      /* best effort */
    }
    process.exit(1);
  });
}
