// Landing film section check: 1440 and 375 px, light and dark, autoplay/pause/reduced motion, CLS.
import puppeteer from 'puppeteer-core';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--autoplay-policy=user-gesture-required', '--hide-scrollbars'] });
for (const [w, h] of [[1440, 900], [375, 812]]) for (const scheme of ['dark', 'light']) for (const rm of scheme === 'dark' && w === 1440 ? ['no-preference', 'reduce'] : ['no-preference']) {
  const p = await b.newPage();
  await p.setViewport({ width: w, height: h, deviceScaleFactor: 1, isMobile: w < 500, hasTouch: w < 500 });
  await p.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: scheme }, { name: 'prefers-reduced-motion', value: rm }]);
  await p.evaluateOnNewDocument(() => { window.__cls = 0; new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: 'layout-shift', buffered: true }); });
  const reqs = [];
  p.on('request', (r) => r.url().includes('/video/') && reqs.push(r.url().split('/').pop()));
  await p.goto('http://localhost:5180/', { waitUntil: 'networkidle2' });
  await sleep(1500);
  const before = [...reqs];
  // scroll down in steps so the Deferred sections mount
  for (let i = 0; i < 40; i++) { await p.evaluate(() => window.scrollBy(0, window.innerHeight * 0.8)); await sleep(150); }
  await p.waitForSelector('#film video', { timeout: 15000 });
  await p.evaluate(() => document.querySelector('#film .launch-film').scrollIntoView({ block: 'center' }));
  await sleep(3500);
  const st = await p.evaluate(() => { const v = document.querySelector('#film video'); const r = v.getBoundingClientRect(); return { paused: v.paused, muted: v.muted, t: +v.currentTime.toFixed(2), src: v.currentSrc.split('/').pop(), w: Math.round(r.width), h: Math.round(r.height), track: v.textTracks[0]?.mode, docW: document.documentElement.scrollWidth, cls: +window.__cls.toFixed(4) }; });
  const tag = `${w}-${scheme}${rm === 'reduce' ? '-rm' : ''}`;
  await p.screenshot({ path: `out/landing-${tag}.png` });
  let after = {};
  if (rm !== 'reduce' && w === 1440 && scheme === 'dark') {
    // sound toggle + keyboard
    await p.focus('#film button:last-of-type');
    const label = await p.evaluate(() => [...document.querySelectorAll('#film button')].map((b) => b.getAttribute('aria-label') || b.textContent.trim()));
    await p.evaluate(() => [...document.querySelectorAll('#film button')].find((b) => b.textContent.includes('Sound on')).click());
    await sleep(800);
    const snd = await p.evaluate(() => { const v = document.querySelector('#film video'); return { muted: v.muted, t: +v.currentTime.toFixed(2), paused: v.paused }; });
    await p.evaluate(() => window.scrollTo(0, 0)); await sleep(800);
    const away = await p.evaluate(() => document.querySelector('#film video').paused);
    after = { label, snd, pausedWhenAway: away };
  }
  console.log(tag, JSON.stringify({ videoReqsBeforeScroll: before, ...st, ...after }));
  await p.close();
}
await b.close();
