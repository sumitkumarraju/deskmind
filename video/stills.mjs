// Review frames as one sheet: node stills.mjs out/sheet.jpg 1.5 4 7.2 ...
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { bundle } from '@remotion/bundler';
import { openBrowser, renderStill, selectComposition } from '@remotion/renderer';
const [out, ...times] = process.argv.slice(2);
const dir = mkdtempSync(path.join(tmpdir(), 'stills-'));
const serveUrl = await bundle({ entryPoint: path.resolve('src/index.ts') });
const puppeteerInstance = await openBrowser('chrome');
const composition = await selectComposition({ serveUrl, id: 'Launch', puppeteerInstance });
const jobs = times.map((t, i) => ({ i, frame: Math.min(composition.durationInFrames - 1, Math.round(t * composition.fps)) }));
await Promise.all([0, 1, 2, 3].map(async () => { for (let j; (j = jobs.shift()); ) await renderStill({ serveUrl, composition, puppeteerInstance, frame: j.frame, scale: 0.5, imageFormat: 'jpeg', jpegQuality: 85, output: `${dir}/${String(j.i).padStart(3, '0')}.jpg` }); }));
await puppeteerInstance.close({ silent: true });
const cols = 4;
execFileSync('ffmpeg', ['-v', 'error', '-y', '-framerate', '1', '-i', `${dir}/%03d.jpg`, '-vf', `scale=640:-1,tile=${cols}x${Math.ceil(times.length / cols)}`, '-frames:v', '1', out]);
