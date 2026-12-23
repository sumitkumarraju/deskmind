// Checks the extension and the workspace together in a real Chromium: sign-out, renames, deletes, the
// stored list and tab reuse. Run by hand after changing extension/, src/lib/call or src/app/extensionHistory.ts:
//   npm run build && npx vite preview --port 5180    (or any address, built with DESKMIND_ORIGIN)
//   CHROME=<Chrome for Testing> node scripts/check-extension.mjs [case ...]
// Branded Chrome refuses to load unpacked extensions this way. Puppeteer comes from video/ (npm install
// there). The browser gets a temporary profile and no sound output, so nothing plays on your speakers.
// Accounts are session records without a backend: the site treats an unreachable backend as signed in.
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import puppeteer from '../video/node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js';
import { EXTENSION_ID as ID } from '../src/lib/call/protocol.ts';

const DIST = join(import.meta.dirname, '..', 'extension', 'dist');
const DESK = JSON.parse(readFileSync(join(DIST, 'manifest.json'), 'utf8')).externally_connectable.matches[0].replace('/*', '');
if (!process.env.CHROME) throw new Error('Set CHROME to a Chrome for Testing binary.');
const server = http.createServer((_, r) => r.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><title>Test call</title>')).listen(5990);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify;
let fails = 0;
const ok = (name, pass, detail = '') => {
  if (!pass) fails++;
  console.log(pass ? 'PASS' : 'FAIL', name, detail);
};
async function launch() {
  const b = await puppeteer.launch({
    executablePath: process.env.CHROME,
    headless: false,
    pipe: true,
    enableExtensions: true,
    defaultViewport: null,
    // --mute-audio would also silence tab capture, so the output device is turned off instead.
    ignoreDefaultArgs: ['--mute-audio'],
    args: ['--disable-audio-output', '--no-first-run', '--window-size=1280,900', '--use-fake-device-for-media-stream'],
  });
  await b.installExtension(DIST);
  await b.defaultBrowserContext().overridePermissions(DESK, ['microphone']);
  b.cdp = await b.target().createCDPSession();
  return b;
}
async function click(b, url) {
  const { targetInfos } = await b.cdp.send('Target.getTargets', { filter: [{ type: 'tab' }] });
  await b.cdp.send('Extensions.triggerAction', { id: ID, targetId: targetInfos.find((t) => t.url.includes(url)).targetId });
}
const panel = async (b) => (await b.waitForTarget((t) => t.url().includes(`${ID}/panel.html`), { timeout: 8000 })).asPage();
const sw = async (b) => (await b.waitForTarget((t) => t.type() === 'service_worker' && t.url().includes(ID))).worker();
const desk = (b) => b.waitForTarget((t) => t.type() === 'page' && t.url().startsWith(DESK), { timeout: 10000 });
const text = (p) => p.evaluate(() => document.body.innerText);
/** The "no longer in your workspace" line, only when it is really on screen above the button. */
const noticeSeen = (p) =>
  p.evaluate(() => {
    const n = document.querySelector('.notice');
    return !!n && /no longer in your workspace/.test(n.textContent) && n.getBoundingClientRect().top >= 0 && n.getBoundingClientRect().bottom < document.querySelector('footer').getBoundingClientRect().top;
  });
async function until(f, ms, step = 300) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(step)) {
    const v = await f().catch(() => null);
    if (v) return v;
  }
  return null;
}
const only=process.argv.slice(2);
const T=async(name,f)=>{if(only.length&&!only.includes(name))return;console.log('##',name);const b=await launch({h:900});try{const m=await b.newPage();await m.goto('http://localhost:5990/');await sleep(1200);await click(b,':5990');const p=await panel(b);await sleep(500);await f(b,m,p)}catch(e){fails++;console.log('ERR',name,e.stack.slice(0,500))}finally{await b.close().catch(()=>{})}};
const rows=p=>p.evaluate(()=>[...document.querySelectorAll('.history button')].map(b=>b.firstChild.textContent));const corner=p=>p.evaluate(()=>document.getElementById('account').textContent);
const store=async b=>(await sw(b)).evaluate(async()=>({...await chrome.storage.local.get(null),...await chrome.storage.session.get(null)}));
const pages=b=>b.targets().filter(t=>t.type()==='page'&&t.url().startsWith(DESK));
// an account session without a backend: the site treats an unreachable backend as "still signed in"
const openAs=async(b,who,remember=true)=>{const w=await b.newPage();await w.goto(DESK+'/extension');await w.evaluate((who,remember)=>{(remember?localStorage:sessionStorage).setItem('deskmind:session',JSON.stringify({name:who?who:'',createdAt:Date.now(),remember,...(who?{account:{userId:'u-'+who,email:who+'@example.com'}}:{})}));localStorage.setItem('deskmind:tour-seen','1')},who,remember);await w.goto(DESK+'/app');await sleep(1500);return w};
const mkNote=async(w,title)=>{await w.bringToFront();await w.evaluate(()=>[...document.querySelectorAll('button')].find(b=>b.offsetParent&&b.getAttribute('aria-label')==='Add a note').click());await sleep(200);await w.evaluate(()=>[...document.querySelectorAll('[role=menuitem]')].find(b=>/New note/.test(b.innerText)).click());await sleep(500);await w.evaluate(()=>{const e=[...document.querySelectorAll('input,textarea')].find(x=>x.value==='Untitled note');e.focus();e.select()});await w.keyboard.type(title);await sleep(900)};
const signOut=async(w,choice)=>{await w.bringToFront();await w.evaluate(()=>[...document.querySelectorAll('button')].find(b=>/^Account and workspace/.test(b.getAttribute('aria-label')||'')).click());await sleep(400);await w.evaluate(()=>[...document.querySelectorAll('[role=menuitem]')].find(b=>/Sign out/.test(b.innerText)).click());await sleep(500);if(choice)await w.evaluate(c=>[...document.querySelectorAll('dialog[open] button')].find(b=>b.innerText.includes(c)).click(),choice)};
for(const choice of ['Keep on this device','Remove and sign out'])await T(choice.split(' ')[0].toLowerCase(),async(b,m,p)=>{
 const w=await openAs(b,'Ana');await mkNote(w,'Ana private plan');ok('listed while signed in',J(await rows(p))==='["Ana private plan"]'&&await corner(p)==='Ana',J([await rows(p),await corner(p)]));
 await signOut(w,choice);const t=Date.now();const cleared=await until(async()=>(await rows(p)).length===0&&await corner(p)==='Sign in',4000,20);ok('panel cleared at sign-out',cleared,(Date.now()-t)+' ms');
 await sleep(1200);ok('stored copy is empty',!J(await store(b)).includes('Ana'),J(await store(b)));ok('site is signed out',await w.evaluate(()=>location.pathname==='/'&&!localStorage['deskmind:session']));
 // guest afterwards, straight from the panel
 await m.bringToFront();await sleep(300);const n0=pages(b).length;await p.evaluate(()=>document.querySelector('button.link')?.click());
 const g=await openAs(b,null);await sleep(600);ok('guest afterwards sees nothing of Ana',(await rows(p)).length===0&&!J(await store(b)).includes('Ana'),J(await rows(p)));
 await mkNote(g,'Guest note');ok('guest list works',J(await rows(p))==='["Guest note"]',J(await rows(p)));
 if(choice.startsWith('Keep')){const q=await openAs(b,'Ben');ok('another account sees nothing of Ana',!J([await rows(p),await store(b)]).includes('Ana'),J([await rows(p),await corner(p)]));
  const r=await openAs(b,'Ana');ok('Ana gets her own back',(await rows(p)).includes('Ana private plan'),J([await rows(p),await corner(p)]))}});
await T('closedpanel',async(b,m,p)=>{const w=await openAs(b,'Ana');await mkNote(w,'Ana private plan');ok('listed',(await rows(p)).length===1);
 await p.close();await sleep(500);ok('panel is closed',!b.targets().some(t=>t.url().includes('panel.html')));
 const k=await sw(b);await k.close();await sleep(300);await signOut(w,'Keep on this device');await sleep(1200);ok('stored copy empty with panel closed',!J(await store(b)).includes('Ana'),J(await store(b)));
 await m.bringToFront();await click(b,':5990');const p2=await panel(b);const seen=[];for(let i=0;i<20;i++){seen.push(await text(p2));await sleep(50)}ok('reopened panel never shows Ana',!seen.some(x=>/Ana/.test(x)))});
await T('history',async(b,m,p)=>{
 const w=await openAs(b,'');await mkNote(w,'Guest call');const all=()=>p.evaluate(()=>[...document.querySelectorAll('button')].find(x=>x.textContent==='See all').click());const n=pages(b).length;
 await all();ok('See all opens the history in the open tab',!!(await until(()=>w.evaluate(()=>location.pathname==='/app/profile'&&document.querySelector('main').innerText.includes('Meeting history')),4000))&&pages(b).length===n);
 await w.close();await sleep(500);await all();const t=await desk(b);const q=await t.page();ok('and in a new tab when none is open',!!(await until(()=>q.evaluate(()=>location.pathname==='/app/profile'),6000)),q.url());
});
await T('edits',async(b,m,p)=>{const w=await openAs(b,null);await mkNote(w,'Budget review');ok('new note appears',J(await rows(p))==='["Budget review"]',J(await rows(p)));
 await w.evaluate(()=>{const e=[...document.querySelectorAll('input,textarea')].find(x=>x.value==='Budget review');e.focus();e.select()});await w.keyboard.type('Budget sign-off');ok('rename follows',await until(async()=>J(await rows(p))==='["Budget sign-off"]',4000,50),J(await rows(p)));
 await mkNote(w,'Second');ok('newest first',J(await rows(p))==='["Second","Budget sign-off"]',J(await rows(p)));
 await w.evaluate(()=>[...document.querySelectorAll('button')].find(b=>/Note actions/.test(b.getAttribute('aria-label')||'')).click());await sleep(300);await w.evaluate(()=>[...document.querySelectorAll('[role=menuitem]')].find(b=>/Delete/.test(b.innerText)).click());await sleep(300);await w.evaluate(()=>[...document.querySelectorAll('dialog[open] button')].find(b=>/Delete/.test(b.innerText))?.click());
 ok('delete follows',await until(async()=>J(await rows(p))==='["Budget sign-off"]',4000,50),J(await rows(p)))});
await T('reuse',async(b,m,p)=>{const w=await openAs(b,null);await mkNote(w,'First');await mkNote(w,'Second');const n=pages(b).length;
 for(const i of [1,0,1]){await m.bringToFront();await sleep(300);await p.evaluate(i=>document.querySelectorAll('.history button')[i].click(),i);await sleep(900)}
 ok('three clicks, no new tab',pages(b).length===n,`${n} -> ${pages(b).length}`);ok('shows the clicked note in front',await w.evaluate(()=>document.visibilityState==='visible'&&[...document.querySelectorAll('input,textarea')].some(x=>x.value==='First')));
 await sleep(35000);await m.bringToFront();await sleep(300);await p.evaluate(()=>document.querySelectorAll('.history button')[0].click());await sleep(1500);ok('still reuses after the worker went idle',pages(b).length===n,`${pages(b).length}`);
 // the tab leaves Deskmind: it must not be hijacked
 await w.goto('http://localhost:5990/');await m.bringToFront();await sleep(400);await p.evaluate(()=>document.querySelectorAll('.history button')[0].click());await sleep(1500);ok('a tab that left Deskmind is left alone',w.url()==='http://localhost:5990/'&&pages(b).length===1,w.url())});
await T('busy',async(b,m,p)=>{const w=await openAs(b,null);await mkNote(w,'Keep me');await w.close();await m.bringToFront();await sleep(300);await p.click('footer button.accent-glass');await until(async()=>/\d\d:0[2-9]/.test(await text(p)),20000);
 const d=await desk(b);const k=await sw(b);const before=pages(b).length;const m2=await b.newPage();await m2.goto('http://localhost:5990/');await k.evaluate(()=>0);
 // the panel has no list during a call, so ask the worker directly, as the panel's message would
 const id=await p.evaluate(async()=>{const x=(await chrome.storage.local.get('workspace')).workspace.notes[0].id;chrome.runtime.connect({name:'deskmind-panel'}).postMessage({type:'openNote',id:x});return x});await sleep(2500);
 ok('recording tab is not moved, a new one opens',pages(b).length===before+1,`${before} -> ${pages(b).length}`);await m.bringToFront();await sleep(500);ok('call still recording',/Recording/.test(await text(p)))});
await T('stale',async(b,m,p)=>{const w=await openAs(b,null);await mkNote(w,'Alive');await mkNote(w,'Doomed');
 // the stored copy is behind the workspace
 const k=await sw(b);await k.evaluate(async()=>{const o=await chrome.storage.local.get('workspace');o.workspace.notes.unshift({...o.workspace.notes[0],id:'ghost-1',title:'Ghost'});await chrome.storage.local.set(o)});
 await m.bringToFront();await p.reload();const first=[];for(let i=0;i<30;i++){first.push(J(await rows(p)));await sleep(30)}ok('open workspace replaces the stored copy',first.at(-1)==='["Doomed","Alive"]',[...new Set(first)].join(' -> '));
 // no Deskmind tab: the copy may show, a dead entry says so
 await w.evaluate(()=>localStorage.clear());await w.close();await sleep(500);ok('stored copy shows with no Deskmind tab',(await rows(p)).length===2,J(await rows(p)));
 await p.evaluate(()=>document.querySelector('.history button').click());const d=await(await desk(b)).page();await sleep(2500);console.log('  site says:',J(await d.evaluate(()=>[location.pathname,[...document.querySelectorAll('h1,h2')].map(x=>x.innerText).slice(0,4)])));
 await m.bringToFront();await sleep(400);const t=await text(p);if(process.env.SHOT)await p.screenshot({path:process.env.SHOT});ok('panel says so and drops the list',(await noticeSeen(p))&&(await rows(p)).length===0,J(t.slice(-190)));});
await T('gone',async(b,m,p)=>{const w=await openAs(b,null);await mkNote(w,'Alive');const k=await sw(b);await m.bringToFront();await sleep(300);const n=pages(b).length;
 // the list is a moment behind: the note goes between drawing and click
 await p.evaluate(()=>{});await k.evaluate(async()=>{const o=await chrome.storage.local.get('workspace');o.workspace.notes.unshift({...o.workspace.notes[0],id:'ghost-1',title:'Ghost'});await chrome.storage.local.set(o)});
 await p.evaluate(()=>{const c=chrome.runtime.connect({name:'deskmind-panel'});c.postMessage({type:'openNote',id:'ghost-1'})});await sleep(900);const t=await text(p);
 ok('open workspace: says so, no new tab, entry dropped',(await noticeSeen(p))&&J(await rows(p))==='["Alive"]'&&pages(b).length===n&&!J(await store(b)).includes('Ghost'),J(await rows(p)))});
await T('ephemeral',async(b,m,p)=>{const w=await openAs(b,'Ana',false);await mkNote(w,'Ana on a shared computer');const k=await sw(b);ok('kept only for this browser session',!J(await k.evaluate(()=>chrome.storage.local.get(null))).includes('Ana')&&J(await k.evaluate(()=>chrome.storage.session.get(null))).includes('Ana'));
 await w.close();await sleep(800);const seen=[];const poll=(async()=>{for(let i=0;i<40;i++){seen.push(J([await rows(p),await corner(p)]));await sleep(60)}})();const g=await openAs(b,null);await poll;await sleep(500);ok('a guest after her sees nothing',!J([await rows(p),await store(b)]).includes('Ana'),J(await rows(p)))});
console.log(fails?`${fails} FAILED`:'ALL PASS');server.close();process.exit(fails?1:0);
