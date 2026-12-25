// The Spanish part of the film: a real recording made from capture/raw/spanish48.wav (audio/spanish.py),
// then the note with its transcript in English and in Spanish. Adds to what capture/film.mjs wrote.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
const BASE = process.env.BASE ?? 'http://localhost:5180';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new',
  args: ['--no-first-run', '--hide-scrollbars', '--mute-audio', '--no-sandbox', '--disable-features=AudioServiceSandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream',
    `--use-file-for-fake-audio-capture=${path.resolve('capture/raw/spanish48.wav')}`],
});
const p = await b.newPage();
await p.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 });
await p.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }, { name: 'prefers-reduced-motion', value: 'reduce' }]);
await p.evaluateOnNewDocument(() => { localStorage.setItem('deskmind:theme', 'light'); });
const click = (l, within = 'body') => p.evaluate((l, within) => { const e = [...document.querySelectorAll(`${within} button`)].filter((e) => e.getClientRects().length).find((e) => (e.getAttribute('aria-label') || '').startsWith(l) || e.textContent.trim().startsWith(l)); if (!e) console.warn(l); e?.click(); return !!e; }, l, within);
const SWITCH = 'section [aria-label="Transcript language"]';
await p.goto(`${BASE}/app?demo=1`, { waitUntil: 'load' });
await sleep(3000);
await click('Skip'); await sleep(500);
await click('Record a meeting'); await sleep(900);
await click('Start recording', 'dialog[open]'); await sleep(17000);
await click('Stop and transcribe', 'dialog[open]');
await p.waitForFunction(() => !document.querySelector('dialog[open]'), { timeout: 60000 });
await p.waitForSelector(SWITCH, { timeout: 60000 });
await sleep(9000); // the toast leaves
const F = JSON.parse(readFileSync('src/film.json', 'utf8'));
const shot = async (name, lines) => {
  await click(lines, SWITCH); await sleep(700);
  await p.evaluate(() => document.activeElement?.blur()); await sleep(200);
  await p.screenshot({ path: `public/film/${name}.png` });
  F[name] = await p.evaluate((SWITCH) => {
    const box = (r) => [r.left, r.top, r.right, r.bottom].map(Math.round);
    const ta = document.querySelector('textarea[aria-label^="Note body"]');
    const task = [...document.querySelectorAll('#note-side-panel *')].find((e) => !e.children.length && e.textContent.trim() === 'Send the proposal to the client');
    const r = document.createRange(); if (task) r.selectNodeContents(task);
    return { body: ta.value, note: box(ta.getBoundingClientRect()), task: task ? [...r.getClientRects()].map(box) : null, options: [...document.querySelectorAll(`${SWITCH} button`)].map((e) => box(e.getBoundingClientRect())) };
  }, SWITCH);
  console.log(name, JSON.stringify(F[name]));
};
await shot('esEnglish', 'English');
await shot('esSpanish', 'Spanish');
writeFileSync('src/film.json', JSON.stringify(F, null, 1));
await b.close();
