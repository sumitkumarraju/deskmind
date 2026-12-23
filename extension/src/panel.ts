// Side panel beside the meeting: shows the call's state and sends the user's three commands. It
// never touches audio, so closing it does not stop the recording.
import { PANEL_PORT, isActive, parsePanelUpdate, type CallErrorCode, type CallItem, type CallSnapshot, type HistoryNote, type PanelMessage, type WorkspaceInfo } from '../../src/lib/call/protocol.ts';
import { formatDue, formatDuration, formatListDate, plural } from '../../src/lib/format.ts';

const WARN_SEC = 120;
const LEVEL_MS = 200;
const GAPS_SHOWN = 2;
const HISTORY_SHOWN = 6;

const main = document.getElementById('main') as HTMLElement;
const actions = document.getElementById('actions') as HTMLElement;
const status = document.getElementById('status') as HTMLElement;
const account = document.getElementById('account') as HTMLButtonElement;

const ERRORS: Record<CallErrorCode, { title: string; body: string; open?: boolean }> = {
  'no-access': {
    title: 'Click the Deskmind icon again',
    body: 'The browser gives access to a tab only after you click the icon in the toolbar while that tab is in front. Click it, then start.',
  },
  'cannot-capture': {
    title: 'This page cannot be recorded',
    body: 'The browser would not hand over its sound. Open the call in a normal tab and click the Deskmind icon there.',
  },
  'page-closed': { title: 'The Deskmind tab was closed', body: 'The recording lived in that tab, so it is gone. Keep the tab open next time; it can stay in the background.' },
  'page-timeout': { title: 'Deskmind did not open', body: `Check that ${DESKMIND_ORIGIN} loads in this browser, then try again.` },
  'no-tab-audio': { title: 'This tab has no sound to record', body: 'Join the call in this tab first, then start again.' },
  silent: { title: 'No speech was heard', body: 'Check that you can hear the call in this tab, then record again.' },
  download: { title: 'The speech model did not download', body: 'Your recording is still in the Deskmind tab. Open it to retry.', open: true },
  failed: { title: 'The recording stopped', body: 'Open the Deskmind tab to see what is left, or start again.', open: true },
};

const STATUS: Record<CallSnapshot['phase'], string> = {
  opening: 'Starting',
  microphone: 'Recording',
  recording: 'Recording',
  transcribing: 'Writing up',
  done: 'Note ready',
  error: 'Stopped',
};

type Child = Node | string;
function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, string> = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) el.setAttribute(k, v);
  el.append(...children);
  return el;
}

function button(label: string, kind: 'accent-glass' | 'liquid', onClick: () => void): HTMLButtonElement {
  const b = h('button', { type: 'button', class: kind }, label);
  b.addEventListener('click', onClick);
  return b;
}

// ---------------------------------------------------------------------------------------------
// Connection. The browser stops an idle service worker, which closes this port: reopen it when it
// is needed, straight away during a call.

let port: ChromePort | null = null;
let current: CallSnapshot | null = null;
let workspace: WorkspaceInfo | null = null;
/** A meeting that was clicked no longer exists. */
let gone = false;

function connect(): ChromePort {
  if (port) return port;
  const p = chrome.runtime.connect({ name: PANEL_PORT });
  p.onMessage.addListener((raw) => {
    const m = parsePanelUpdate(raw);
    if (m?.type === 'state') render(m.snapshot);
    else if (m) {
      if (m.type === 'gone') gone = true;
      else workspace = m.info;
      if (view === 'idle') buildIdle();
      if (m.type === 'gone') main.scrollTop = 0;
      showCorner();
    }
  });
  p.onDisconnect.addListener(() => {
    port = null;
    if (isActive(current?.phase)) setTimeout(connect, 700);
  });
  port = p;
  return p;
}

function send(m: PanelMessage): void {
  connect().postMessage(m);
}

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) connect();
});

// ---------------------------------------------------------------------------------------------
// Level meter: one bar per update, gliding between updates.

const reduced = matchMedia('(prefers-reduced-motion: reduce)');
let levels: number[] = [];
let levelAt = 0;

function drawLevels(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext('2d');
  if (!ctx || !canvas.isConnected) return;
  const dpr = Math.min(devicePixelRatio || 1, 2);
  const w = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (canvas.width !== Math.round(w * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(height * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, height);
  ctx.fillStyle = getComputedStyle(canvas).color;
  const step = 7;
  const slide = reduced.matches ? 0 : Math.min(1, (performance.now() - levelAt) / LEVEL_MS) * step;
  for (let i = 0; i * step < w + step; i++) {
    const v = levels[levels.length - 1 - i] ?? 0;
    const bar = Math.max(3, v * height);
    ctx.globalAlpha = 0.35 + 0.65 * v;
    ctx.beginPath();
    ctx.roundRect(w - i * step - slide + 1, (height - bar) / 2, 3, bar, 1.5);
    ctx.fill();
  }
  requestAnimationFrame(() => drawLevels(canvas));
}

// ---------------------------------------------------------------------------------------------
// Views. A view is built once per state; the running call only updates the parts that changed.

let view = '';
let confirming = false;
let live: { timer: HTMLElement; note: HTMLElement; tasks: HTMLElement; gaps: HTMLElement; key: string; seen: Set<string> } | null = null;

function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function itemRow(item: CallItem, isNew: boolean): HTMLLIElement {
  const meta =
    item.kind === 'decision' ? 'Decision' : [item.owner ?? 'No owner yet', item.due ? formatDue(item.due, today()) : null].filter(Boolean).join(', ');
  return h('li', isNew ? { 'data-new': '' } : {}, item.title, h('span', { class: 'small meta' }, meta));
}

function fillLists(s: CallSnapshot): void {
  if (!live) return;
  const key = JSON.stringify([s.items, s.gaps]);
  if (key === live.key) return;
  live.key = key;
  const { seen } = live;
  const rows = s.items.map((i) => itemRow(i, !seen.has(i.id)));
  for (const i of s.items) seen.add(i.id);
  live.tasks.replaceChildren(
    h('h2', {}, 'Tasks and decisions'),
    // Newest first: the line that was just said is always in view.
    rows.length > 0 ? h('ul', {}, ...rows.reverse()) : h('p', { class: 'small empty' }, 'They appear here as people agree to things.'),
  );
  live.gaps.hidden = s.gaps.length === 0;
  live.gaps.replaceChildren(
    h('h2', {}, s.gaps.length > GAPS_SHOWN ? `Before you hang up, ${GAPS_SHOWN} of ${s.gaps.length}` : 'Before you hang up'),
    h('ul', {}, ...s.gaps.slice(-GAPS_SHOWN).map((g) => h('li', {}, g.prompt))),
  );
}

function recordingNote(s: CallSnapshot): string {
  if (s.phase === 'microphone') return 'Allow the microphone in the Deskmind tab to add your own voice.';
  const left = s.limitSec - s.elapsedSec;
  if (s.limitSec > 0 && left <= WARN_SEC) return `Stops by itself at ${formatDuration(s.limitSec)}.`;
  if (!s.mic) return 'No microphone: only the others are recorded.';
  if (s.modelProgress !== null) return `Getting the speech model, ${Math.floor(s.modelProgress * 100)}%. The call is already recording.`;
  return 'Recording this tab and your microphone.';
}

function recordingActions(): void {
  if (confirming) {
    actions.replaceChildren(
      h('p', { class: 'small' }, 'Discard this recording? It cannot be brought back.'),
      h(
        'div',
        { class: 'row' },
        button('Discard', 'liquid', () => {
          confirming = false;
          send({ type: 'discard' });
        }),
        button('Keep recording', 'accent-glass', () => {
          confirming = false;
          recordingActions();
        }),
      ),
    );
    return;
  }
  actions.replaceChildren(
    button('Stop and get the note', 'accent-glass', () => send({ type: 'stop' })),
    button('Discard', 'liquid', () => {
      confirming = true;
      recordingActions();
      actions.querySelector<HTMLButtonElement>('.accent-glass')?.focus();
    }),
  );
}

function historyRow(n: HistoryNote): HTMLLIElement {
  const b = h('button', { type: 'button', class: 'note' }, n.title, h('span', { class: 'small meta' }, `${formatListDate(n.createdAt)}, ${plural(n.tasks, 'task', 'tasks')}`));
  b.addEventListener('click', () => {
    gone = false;
    send({ type: 'openNote', id: n.id });
  });
  return h('li', {}, b);
}

/** Top right: the call's state, or who is signed in when there is no call. */
function showCorner(): void {
  account.hidden = current !== null;
  status.hidden = current === null;
  account.textContent = workspace?.account ?? (DESKMIND_ACCOUNTS ? 'Sign in' : 'Workspace');
  account.title = workspace?.account ? 'Open your profile and meeting history' : 'Optional: share tasks with your team';
}

function buildIdle(): void {
  const notes = workspace?.notes ?? [];
  const focused = document.activeElement instanceof HTMLElement && document.activeElement.classList.contains('accent-glass');
  const all = h('button', { type: 'button', class: 'link' }, 'See all');
  all.addEventListener('click', () => send({ type: 'openWorkspace' }));
  main.replaceChildren(
    ...(gone ? [h('p', { class: 'notice', role: 'alert' }, 'That meeting is no longer in your workspace, so it was taken off this list.')] : []),
    h(
      'div',
      notes.length > 0 || gone ? {} : { class: 'center' },
      h('h1', {}, 'Record this call'),
      h('p', { class: 'lede' }, 'Deskmind listens to this tab and your microphone, and lists tasks here while people talk.'),
      h('p', { class: 'consent' }, 'Tell everyone on the call that you are recording.'),
    ),
    ...(notes.length > 0
      ? [h('section', {}, h('div', { class: 'between' }, h('h2', {}, 'Your meetings'), all), h('ul', { class: 'history' }, ...notes.slice(0, HISTORY_SHOWN).map(historyRow)))]
      : []),
  );
  actions.replaceChildren(button('Start recording', 'accent-glass', () => send({ type: 'start' })), h('p', { class: 'small' }, workspace?.account ? 'Audio stays on this computer.' : 'No account needed. Audio stays on this computer.'));
  if (focused) actions.querySelector('button')?.focus();
}

function buildRecording(): void {
  levels = [];
  confirming = false;
  const timer = h('p', { class: 'timer', role: 'timer', 'aria-live': 'off' }, '00:00');
  const note = h('p', { class: 'small' });
  const canvas = h('canvas', { 'aria-hidden': 'true' });
  const tasks = h('section', { 'aria-live': 'polite' });
  const gaps = h('section', { class: 'ask', hidden: '' });
  live = { timer, note, tasks, gaps, key: '', seen: new Set() };
  main.replaceChildren(timer, canvas, note, gaps, tasks);
  recordingActions();
  drawLevels(canvas);
}

function buildTranscribing(): void {
  main.replaceChildren(
    h(
      'div',
      { class: 'center' },
      h('h1', {}, 'Writing up the call'),
      h('p', { class: 'lede' }, 'The whole recording is being turned into text on this computer. You can leave the call.'),
      h('div', { class: 'bar' }, h('span')),
    ),
  );
  actions.replaceChildren(h('p', { class: 'small' }, 'Keep the Deskmind tab open until this is done.'));
}

function buildDone(s: CallSnapshot): void {
  const tasks = s.items.filter((i) => i.kind === 'action').length;
  const decisions = s.items.length - tasks;
  const found = [tasks ? plural(tasks, 'task', 'tasks') : '', decisions ? plural(decisions, 'decision', 'decisions') : ''].filter(Boolean).join(' and ');
  const list = s.items.length
    ? h('section', {}, h('h2', {}, 'Heard during the call'), h('ul', {}, ...s.items.map((i) => itemRow(i, false))))
    : h('section', { hidden: '' });
  main.replaceChildren(
    h('h1', {}, 'Your note is ready'),
    h('p', { class: 'lede' }, `${found ? `${found} heard during the call. ` : ''}Check owners and dates in Deskmind before they go on the board.`),
    list,
  );
  actions.replaceChildren(
    button('Review in Deskmind', 'accent-glass', () => send({ type: 'open' })),
    button('Record again', 'liquid', () => send({ type: 'reset' })),
  );
}

function buildError(s: CallSnapshot): void {
  const e = ERRORS[s.error ?? 'failed'];
  main.replaceChildren(h('div', { class: 'center' }, h('h1', {}, e.title), h('p', { class: 'lede' }, e.body)));
  if (e.open) {
    actions.replaceChildren(
      button('Open Deskmind', 'accent-glass', () => send({ type: 'open' })),
      button('Start again', 'liquid', () => send({ type: 'reset' })),
    );
  } else actions.replaceChildren(button('Start again', 'accent-glass', () => send({ type: 'reset' })));
}

function render(s: CallSnapshot | null): void {
  current = s;
  const recording = s?.phase === 'recording' || s?.phase === 'microphone';
  const next = !s ? 'idle' : recording ? 'recording' : `${s.phase}:${s.error ?? ''}`;
  if (next !== view) {
    view = next;
    gone = false;
    main.scrollTop = 0;
    status.textContent = s ? STATUS[s.phase] : '';
    showCorner();
    status.toggleAttribute('data-on', recording);
    if (!recording) live = null;
    if (!s) buildIdle();
    else if (recording) buildRecording();
    else if (s.phase === 'transcribing') buildTranscribing();
    else if (s.phase === 'done') buildDone(s);
    else if (s.phase === 'error') buildError(s);
    else {
      main.replaceChildren(h('div', { class: 'center' }, h('h1', {}, 'Opening Deskmind'), h('p', { class: 'lede' }, 'It opens in a background tab and does the listening there.')));
      actions.replaceChildren();
    }
  }
  if (!s) return;
  if (recording && live) {
    levels.push(s.level);
    if (levels.length > 200) levels = levels.slice(-100);
    levelAt = performance.now();
    live.timer.textContent = formatDuration(s.elapsedSec);
    live.timer.toggleAttribute('data-warn', s.limitSec > 0 && s.limitSec - s.elapsedSec <= WARN_SEC);
    const note = recordingNote(s);
    if (live.note.textContent !== note) live.note.textContent = note;
    fillLists(s);
  } else if (s.phase === 'transcribing') {
    const fill = main.querySelector<HTMLElement>('.bar > span');
    if (fill) fill.style.transform = `scaleX(${Math.max(0.04, s.progress ?? 0)})`;
  }
}

account.addEventListener('click', () => send({ type: workspace?.account || !DESKMIND_ACCOUNTS ? 'openWorkspace' : 'signIn' }));
render(null);
connect();
