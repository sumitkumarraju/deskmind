// Real app footage for the film: 2x screenshots of the running dev server (light theme), including a
// real recording made from a spoken test meeting (capture/raw/meeting48.wav as Chrome's microphone).
// Writes public/film/*.png and src/film.json: where each text and button is, in CSS pixels (1440 x 900).
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
const BASE = process.env.BASE ?? 'http://localhost:5180';
rmSync('public/film', { recursive: true, force: true });
mkdirSync('public/film', { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new',
  args: ['--no-first-run', '--hide-scrollbars', '--mute-audio', '--no-sandbox', '--disable-features=AudioServiceSandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream',
    `--use-file-for-fake-audio-capture=${path.resolve('capture/raw/meeting48.wav')}`],
});
const p = await b.newPage();
await p.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 });
await p.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }, { name: 'prefers-reduced-motion', value: 'reduce' }]);
await p.evaluateOnNewDocument(() => localStorage.setItem('deskmind:theme', 'light'));
const F = {};
let cur;
const shot = async (n) => { cur = F[n] = {}; await p.screenshot({ path: `public/film/${n}.png` }); };
/** Line boxes of `text` where it is drawn (one box per line), so a marker can sweep over it. */
const text = async (key, t, nth = 0, within = 'body') => {
  cur[key] = await p.evaluate((t, nth, within) => {
    const w = document.createTreeWalker(document.querySelector(within) ?? document.body, NodeFilter.SHOW_TEXT);
    let n, i = 0;
    while ((n = w.nextNode())) {
      const at = n.data.indexOf(t);
      if (at < 0) continue;
      const r = document.createRange(); r.setStart(n, at); r.setEnd(n, at + t.length);
      const boxes = [...r.getClientRects()].filter((x) => x.width > 2 && x.top < innerHeight && x.bottom > 0);
      if (!boxes.length || i++ < nth) continue;
      return boxes.map((x) => [x.left, x.top, x.right, x.bottom].map(Math.round));
    }
    return null;
  }, t, nth, within);
  if (!cur[key]) console.warn('no text', key, t);
};
const find = (label, sel = 'button,a') => p.evaluateHandle((label, sel) => [...document.querySelectorAll(sel)].filter((e) => e.getClientRects().length).find((e) => (e.getAttribute('aria-label') || '').startsWith(label) || e.textContent.trim().startsWith(label)) ?? null, label, sel);
const button = async (key, label, sel) => {
  const h = await find(label, sel);
  cur[key] = await h.evaluate((e) => { if (!e) return null; const x = e.getBoundingClientRect(); return [x.left, x.top, x.right, x.bottom].map(Math.round); });
  if (!cur[key]) console.warn('no button', key, label);
};
const click = async (label, sel) => { const h = await find(label, sel); const ok = await h.evaluate((e) => { e?.click(); return !!e; }); if (!ok) console.warn('cannot click', label); };

await p.goto(`${BASE}/app?demo=1`, { waitUntil: 'networkidle2' });
await sleep(2500);
for (let i = 0; i < 10; i++) { await click('Skip'); await sleep(150); if (!(await (await find('Skip')).evaluate((e) => !!e))) break; }
await click('Dismiss');
await p.evaluate(() => [...document.querySelectorAll('button')].find((e) => /dismiss|close/i.test(e.getAttribute('aria-label') ?? '') && e.closest('[role=status],[aria-live],li,section'))?.click());
await sleep(6500);
await shot('home');
await button('record', 'Record a meeting');
await click('Record a meeting');
await sleep(1200);
const en = await p.evaluate(() => [...document.querySelectorAll('dialog[open] select option')].find((o) => /^english/i.test(o.textContent))?.value);
if (en) await p.select('dialog[open] select', en);
await sleep(400);
await shot('record');
await button('start', 'Start recording', 'dialog[open] button');
await text('private', 'Audio stays on this device.');
await click('Start recording', 'dialog[open] button');
let last = -1, k = 0;
for (const t0 = Date.now(); Date.now() - t0 < 45000 && k < 7; await sleep(250)) {
  const s = await p.evaluate(() => ({ items: document.querySelectorAll('dialog[open] section[aria-labelledby=live-tasks-heading] li').length, listening: /Listening/.test(document.querySelector('dialog[open]')?.innerText ?? '') }));
  const mark = s.items + (s.listening ? 0.5 : 0);
  if (mark !== last && (s.items || s.listening)) {
    last = mark; await sleep(300); await shot(`live${k}`);
    cur.items = await p.evaluate(() => [...document.querySelectorAll('dialog[open] section[aria-labelledby=live-tasks-heading] li')].map((e) => { const x = e.getBoundingClientRect(); return { t: e.innerText.replace(/\s+/g, ' '), r: [x.left, x.top, x.right, x.bottom].map(Math.round) }; }));
    console.log(k, ((Date.now() - t0) / 1000).toFixed(1), cur.items.map((x) => x.t).join(' | '));
    await button('stop', 'Stop and transcribe', 'dialog[open] button');
    k++;
  }
  if (s.items >= 4) break;
}
await click('Stop and transcribe', 'dialog[open] button');
await p.waitForFunction(() => !document.querySelector('dialog[open]'), { timeout: 30000 }).catch(() => {});
await sleep(8500); // the toast leaves
await shot('made');
for (const [key, t] of [['pricing', 'Send the pricing deck'], ['crash', 'Fix the import crash'], ['venue', 'Book the venue'], ['emails', 'Draft the onboarding emails'], ['found', 'tasks and 1 decision found'], ['said', 'Tomas will fix the import crash before Wednesday'], ['ondevice', 'on this device']]) await text(key, t);
await button('add', 'Add 4 tasks');
console.log('made:', await p.evaluate(() => document.querySelector('main').innerText.replace(/\s+/g, ' ').slice(0, 900)));
await click('Add 4 tasks');
await sleep(900);
await shot('added');
await button('board', 'Board');
await click('Board');
await sleep(8500);
await shot('board');
await button('critical', 'Critical path');
await click('Critical path');
await sleep(900);
await shot('critical');
await text('overdue', 'Blocker overdue');
await text('blockedBy', 'Blocked by Fix the CSV import crash');
await text('first', 'Fix the CSV import crash', 0);
// The same card, moved to Done with the keyboard
await click('Critical path');
await p.evaluate(() => { const e = [...document.querySelectorAll('[role=button],button,li,[tabindex="0"]')].filter((x) => /Ship billing settings page/.test((x.getAttribute('aria-label') ?? '') + x.textContent)).at(-1); e?.focus(); });
await p.keyboard.press('Space'); await sleep(300); await p.keyboard.press('ArrowRight'); await sleep(300); await p.keyboard.press('Space'); await sleep(900);
await p.evaluate(() => document.activeElement?.blur());
await sleep(500);
await shot('moved');
await text('card', 'Ship billing settings page');
await click('Decisions');
await sleep(900);
await click('Drift');
await sleep(800);
await shot('drift');
await text('then', 'We decided to go with Paperplane for transactional email', 0);
await text('now', "We'll go with Northmail for transactional email", 1);
await text('changed', 'decision changed over time');
await click('Weekly product sync');
await sleep(1200);
await click('Open questions');
await sleep(500);
await p.evaluate(() => [...document.querySelectorAll('button')].find((e) => e.textContent.trim().startsWith('Open questions'))?.scrollIntoView({ block: 'start' }));
await sleep(500);
await shot('questions');
await text('q1', "When is 'Fix the CSV import crash before the demo' due?");
await text('q3', "Who owns 'Look into the pricing page sometime'?");
await text('hindi', 'मैं शुक्रवार तक संशोधित प्राइसिंग डेक अकॉर्न को भेज दूंगी।');
await text('english', 'I will send the revised pricing deck to Acorn by Friday.');
await p.goto(`${BASE}/app/profile`, { waitUntil: 'networkidle2' });
await sleep(900);
await shot('profile');
await button('schedule', 'Schedule');
await click('Schedule');
await sleep(600);
await p.type('dialog[open] input[name=title]', 'Design review with the team');
await p.evaluate(() => document.activeElement?.blur());
await sleep(300);
await shot('schedule');
cur.save = await p.evaluate(() => { const x = document.querySelector('dialog[open] button[type=submit]').getBoundingClientRect(); return [x.left, x.top, x.right, x.bottom].map(Math.round); });
await p.evaluate(() => document.querySelector('dialog[open] button[type=submit]').click());
await sleep(8500);
await shot('planned');
await text('starts', 'Starts by itself');
await text('meeting', 'Design review with the team');
await text('history', 'Meeting history');
await p.goto(`${BASE}/login`, { waitUntil: 'networkidle2' });
await sleep(1500);
await shot('login');
writeFileSync('src/film.json', JSON.stringify(F, null, 1));
await b.close();
