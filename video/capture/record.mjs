// Record dialog with live capture: the real Whisper + engine pipeline listening to a spoken meeting
// (capture/raw/meeting.wav fed in as Chrome's fake microphone).
import puppeteer from 'puppeteer-core';
import path from 'node:path';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new',
  args: ['--no-first-run', '--hide-scrollbars', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${path.resolve('capture/raw/meeting48.wav')}`, '--autoplay-policy=no-user-gesture-required'],
});
const p = await b.newPage();
p.on('console', (m) => console.log('console:', m.text().slice(0, 200)));
await p.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 });
await p.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }, { name: 'prefers-reduced-motion', value: 'reduce' }]);
await p.goto('http://localhost:5180/app?demo=1', { waitUntil: 'networkidle2' });
await sleep(3000);
const click = (t) => p.evaluate((t) => { const e = [...document.querySelectorAll('button')].find((e) => (e.getAttribute('aria-label') || e.textContent).trim().startsWith(t)); e?.click(); return !!e; }, t);
for (let i = 0; i < 20 && !(await click('Skip')); i++) await sleep(300);
await sleep(500);
console.log('record btn', await click('Record meeting'));
await sleep(1500);
await p.screenshot({ path: 'capture/raw/rec-0.png' });
const btns = await p.evaluate(() => [...document.querySelectorAll('dialog button')].map((e) => (e.getAttribute('aria-label') || e.textContent).trim()));
console.log(btns);
const opts = await p.evaluate(() => [...document.querySelectorAll('dialog select option')].map((o) => o.value + '=' + o.textContent));
console.log(opts);
const en = await p.evaluate(() => [...document.querySelectorAll('dialog select option')].find((o) => /^english/i.test(o.textContent))?.value);
if (en) await p.select('dialog select', en);
console.log('start', await click('Start recording'));
for (let s = 1; s <= 8; s++) {
  await sleep(5000);
  await p.screenshot({ path: `capture/raw/rec-${s}.png` });
  console.log(s, (await p.evaluate(() => document.querySelector('dialog[open]')?.innerText || '')).replace(/\s+/g, ' ').slice(0, 300));
}
await b.close();
