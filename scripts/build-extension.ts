// Builds the browser extension: extension/ -> extension/dist (load this folder unpacked in
// development) and public/extension/deskmind-extension.zip (the site's download).
//
// One setting: DESKMIND_ORIGIN, the address of the Deskmind site the extension opens and trusts.
// It defaults to the development server.
import { build } from 'esbuild';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkOrigin, zip } from './lib/extension.ts';

const ROOT = join(import.meta.dirname, '..');
const SRC = join(ROOT, 'extension');
const OUT = join(SRC, 'dist');
const PUBLIC = join(ROOT, 'public', 'extension');
const FONTS = join(ROOT, 'node_modules', '@fontsource-variable');

const origin = checkOrigin(process.env.DESKMIND_ORIGIN ?? 'http://localhost:5180');

rmSync(OUT, { recursive: true, force: true });
mkdirSync(join(OUT, 'fonts'), { recursive: true });

const manifest = readFileSync(join(SRC, 'manifest.json'), 'utf8').replace('__DESKMIND_ORIGIN__', origin);
const { version } = JSON.parse(manifest) as { version: string };
writeFileSync(join(OUT, 'manifest.json'), manifest);
for (const f of ['panel.html', 'panel.css', 'icons']) cpSync(join(SRC, f), join(OUT, f), { recursive: true });
cpSync(join(FONTS, 'geist/files/geist-latin-wght-normal.woff2'), join(OUT, 'fonts/geist.woff2'));
cpSync(join(FONTS, 'geist/LICENSE'), join(OUT, 'fonts/LICENSE.txt'));

await build({
  entryPoints: { background: join(SRC, 'src/background.ts'), panel: join(SRC, 'src/panel.ts') },
  outdir: OUT,
  bundle: true,
  format: 'iife',
  target: 'chrome116',
  define: {
    DESKMIND_ORIGIN: JSON.stringify(origin),
    // A site without the account backend offers no sign-in. The development build always does.
    DESKMIND_ACCOUNTS: JSON.stringify(!process.env.DESKMIND_ORIGIN || Boolean(process.env.AMPLIFY_BACKEND_URL)),
  },
  // Readable on purpose: anyone who loads the folder can check what it does.
  minify: false,
});

rmSync(PUBLIC, { recursive: true, force: true });
mkdirSync(PUBLIC, { recursive: true });
const bytes = zip(OUT, 'deskmind-extension');
writeFileSync(join(PUBLIC, 'deskmind-extension.zip'), bytes);
// Read by the /extension page, so a build made for another address is never offered as a download.
writeFileSync(join(PUBLIC, 'build.json'), JSON.stringify({ origin, version, bytes: bytes.length }));
console.log(`extension ${version} for ${origin}: ${(bytes.length / 1024).toFixed(0)} KB`);
if (!process.env.DESKMIND_ORIGIN) console.log('DESKMIND_ORIGIN is not set, so this build only works with the development server.');
