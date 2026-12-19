// Real app footage: 2x screenshots of the running dev server (dark theme), demo workspace.
import puppeteer from 'puppeteer-core';
const DPR = Number(process.env.DPR ?? 2);
const out = (n) => `capture/raw/${n}.png`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--no-first-run', '--hide-scrollbars'] });
const p = await b.newPage();
await p.setViewport({ width: 1440, height: 900, deviceScaleFactor: DPR });
await p.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }, { name: 'prefers-reduced-motion', value: 'reduce' }]);
const clickText = async (sel, text) => {
  const ok = await p.evaluate((sel, text) => {
    const el = [...document.querySelectorAll(sel)].find((e) => (e.getAttribute('aria-label') || e.textContent || '').trim().startsWith(text));
    if (el) { el.click(); return true; } return false;
  }, sel, text);
  if (!ok) console.warn('not found:', text);
  return ok;
};
await p.goto('http://localhost:5180/app?demo=1', { waitUntil: 'networkidle2' });
await sleep(4000);
for (let i = 0; i < 20 && !(await clickText('button', 'Skip')); i++) await sleep(300);
await sleep(800);
await p.screenshot({ path: out('note-review') });
// Open questions (gap coach) at the end of the review panel
await p.evaluate(() => { const h = [...document.querySelectorAll('h3')].find((e) => e.textContent.trim() === 'Open questions'); h?.scrollIntoView({ block: 'center' }); });
await sleep(600);
await p.screenshot({ path: out('note-gaps') });
// Translation + review in the right pane, scrolled to the slipped card
await p.evaluate(() => document.querySelector('[aria-label="Note actions"]')?.blur());
// Board
await p.goto('http://localhost:5180/app/board', { waitUntil: 'networkidle2' });
await sleep(1500);
await p.screenshot({ path: out('board') });
await clickText('button', 'Critical path');
await sleep(900);
await p.screenshot({ path: out('board-critical') });
// Decisions + drift
await p.goto('http://localhost:5180/app/decisions', { waitUntil: 'networkidle2' });
await sleep(1500);
await p.screenshot({ path: out('decisions') });
const drift = await p.evaluate(() => [...document.querySelectorAll('button')].map((e) => e.textContent.trim()).filter((t) => /chang|drift/i.test(t)));
console.log('drift buttons', drift);
await clickText('button', drift[0] ?? 'Changes');
await sleep(900);
await p.screenshot({ path: out('decisions-drift') });
await b.close();
