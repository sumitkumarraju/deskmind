import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  EXTENSION_ID,
  blankSnapshot,
  isActive,
  isDeskmindSender,
  isPanelSender,
  parseExtensionMessage,
  parsePageMessage,
  parsePanelMessage,
  parsePanelUpdate,
  parseSiteMessage,
  parseSiteReply,
  parseSiteRequest,
  parseSnapshot,
  parseWorkspaceInfo,
} from './protocol.ts';

const ORIGIN = 'https://deskmind.example';
const page = { origin: ORIGIN, url: `${ORIGIN}/app?call=1`, frameId: 0, tab: { id: 7 } };

test('only the top frame of a tab on exactly the Deskmind origin is accepted', () => {
  assert.ok(isDeskmindSender(page, ORIGIN));
  const refused = {
    'another site': { ...page, origin: 'https://evil.example', url: 'https://evil.example/' },
    'a look-alike host': { ...page, origin: 'https://deskmind.example.evil.example', url: 'https://deskmind.example.evil.example/' },
    'another port': { ...page, origin: `${ORIGIN}:8443`, url: `${ORIGIN}:8443/` },
    'plain http': { ...page, origin: 'http://deskmind.example', url: 'http://deskmind.example/' },
    'an iframe': { ...page, frameId: 3 },
    'no tab': { ...page, tab: undefined },
    'no origin': { ...page, origin: undefined },
    'an opaque origin': { ...page, origin: 'null' },
    'origin and address that disagree': { ...page, url: 'https://evil.example/' },
    'another extension': { ...page, id: 'a'.repeat(32) },
  };
  for (const [name, sender] of Object.entries(refused)) assert.equal(isDeskmindSender(sender, ORIGIN), false, name);
  assert.equal(isDeskmindSender(undefined, ORIGIN), false);
});

test('panel commands come only from this extension\'s own panel page', () => {
  assert.ok(isPanelSender({ id: EXTENSION_ID, url: `chrome-extension://${EXTENSION_ID}/panel.html?tab=3` }, EXTENSION_ID));
  assert.equal(isPanelSender({ id: 'b'.repeat(32), url: `chrome-extension://${'b'.repeat(32)}/panel.html` }, EXTENSION_ID), false);
  assert.equal(isPanelSender({ id: EXTENSION_ID, url: 'https://evil.example/panel.html' }, EXTENSION_ID), false);
  assert.equal(isPanelSender({ id: EXTENSION_ID }, EXTENSION_ID), false);
});

test('a page has no message that starts a capture', () => {
  for (const type of ['start', 'capture', 'stop', 'open', 'getMediaStreamId']) assert.equal(parsePageMessage({ type, streamId: 'x', meetingTabId: 1 }), null, type);
});

test('hello needs a well-formed one-time code', () => {
  const code = '0123456789abcdef0123456789abcdef';
  assert.deepEqual(parsePageMessage({ type: 'hello', code, extra: 1 }), { type: 'hello', code });
  for (const bad of ['', '1', code.toUpperCase(), code + '0', 5, null]) assert.equal(parsePageMessage({ type: 'hello', code: bad }), null);
});

test('a page can say its recording was thrown away, and nothing else rides along', () => {
  assert.deepEqual(parsePageMessage({ type: 'ended', snapshot: 1 }), { type: 'ended' });
});

test('malformed messages are refused in every direction', () => {
  for (const parse of [parsePageMessage, parseExtensionMessage, parsePanelMessage, parsePanelUpdate, parseSnapshot]) {
    for (const bad of [null, undefined, 1, 'start', [], {}, { type: 1 }, { type: 'state' }, { type: 'state', snapshot: [] }]) assert.equal(parse(bad), null);
  }
  assert.equal(parseExtensionMessage({ type: 'start', streamId: '', meetingTabId: 1 }), null);
  assert.equal(parseExtensionMessage({ type: 'start', streamId: 'a', meetingTabId: 1.5 }), null);
  assert.deepEqual(parseExtensionMessage({ type: 'start', streamId: 'a', meetingTabId: 4 }), { type: 'start', streamId: 'a', meetingTabId: 4 });
});

test('a snapshot survives the trip and is rebuilt without unknown fields', () => {
  const s = blankSnapshot('recording', {
    elapsedSec: 12,
    limitSec: 1800,
    level: 0.4,
    modelProgress: 0.5,
    items: [{ id: 'l1', kind: 'action', title: 'Send the deck', owner: 'Priya', due: '2026-12-25' }],
    gaps: [{ id: 'l1:due', prompt: 'When is it due?' }],
  });
  assert.deepEqual(parseSnapshot(JSON.parse(JSON.stringify(s))), s);
  assert.deepEqual(parseSnapshot({ ...s, transcript: 'secret' }), s);
  assert.deepEqual(parsePanelUpdate({ type: 'state', snapshot: null }), { type: 'state', snapshot: null });
});

test('sizes and numbers are bounded', () => {
  const items = Array.from({ length: 500 }, (_, i) => ({ id: `i${i}`, kind: 'action', title: 'x'.repeat(5000), owner: null, due: 'tomorrow' }));
  const s = parseSnapshot({ ...blankSnapshot('recording'), items, level: 99, elapsedSec: 1e12 });
  assert.ok(s);
  assert.equal(s.items.length, 200);
  assert.equal(s.items[0].title.length, 300);
  assert.equal(s.items[0].due, null);
  assert.equal(s.level, 1);
  assert.equal(s.elapsedSec, 43_200);
  assert.equal(parseSnapshot({ ...blankSnapshot('recording'), level: Number.NaN }), null);
  assert.equal(parseSnapshot({ ...blankSnapshot('recording'), items: [{ id: 'a', kind: 'script', title: 'x' }] }), null);
  assert.equal(parseSnapshot({ ...blankSnapshot('recording'), error: '<img>' })?.error, null);
});

test('active phases are the ones that would lose audio', () => {
  assert.deepEqual((['opening', 'microphone', 'recording', 'transcribing', 'done', 'error'] as const).filter(isActive), ['opening', 'microphone', 'recording', 'transcribing']);
  assert.equal(isActive(undefined), false);
});

test('a site message only reports: installed check, and history without any meeting text', () => {
  assert.deepEqual(parseSiteMessage({ type: 'ping' }), { type: 'ping' });
  for (const type of ['start', 'capture', 'openNote', 'signIn']) assert.equal(parseSiteMessage({ type, id: 'a' }), null, type);
  const note = { id: 'a-1', title: 'Call', createdAt: '2026-12-22T10:00:00.000Z', tasks: 3 };
  const info = { open: true, account: null, notes: [note], keep: true };
  assert.deepEqual(parseSiteMessage({ type: 'workspace', info: { ...info, token: 'x', notes: [{ ...note, body: 'secret' }] } }), { type: 'workspace', info });
  assert.equal(parseWorkspaceInfo({ ...info, notes: Array.from({ length: 90 }, () => note) })?.notes.length, 20);
  for (const bad of [{ id: '../login' }, { id: '' }, { createdAt: 'soon' }, { tasks: '3' }]) assert.equal(parseWorkspaceInfo({ ...info, notes: [{ ...note, ...bad }] }), null);
  assert.equal(parseWorkspaceInfo({ account: null, notes: [], keep: true }), null);
});

test('the panel can open a note by a plain id only', () => {
  assert.deepEqual(parsePanelMessage({ type: 'openNote', id: 'e8d6de87-2e5f' }), { type: 'openNote', id: 'e8d6de87-2e5f' });
  for (const id of ['../../login', 'a/b', 'https://evil.example', '', 5]) assert.equal(parsePanelMessage({ type: 'openNote', id }), null);
});

test('a signed-out report carries nothing, whatever it says', () => {
  const left = { open: false, account: 'Ana', keep: false, notes: [{ id: 'a', title: 'Hers', createdAt: '2026-12-22T10:00:00.000Z', tasks: 1 }] };
  assert.deepEqual(parseWorkspaceInfo(left), { open: false, account: null, notes: [], keep: true });
});

test('asking a workspace tab to show a note, and its answers', () => {
  assert.deepEqual(parseSiteRequest({ type: 'report' }), { type: 'report' });
  assert.deepEqual(parseSiteRequest({ type: 'show', ask: 1, id: null }), { type: 'show', ask: 1, id: null });
  assert.deepEqual(parseSiteRequest({ type: 'show', ask: 1, id: 'n-1' }), { type: 'show', ask: 1, id: 'n-1' });
  for (const bad of [{ ask: 1 }, { ask: '1', id: null }, { ask: 1, id: '../login' }]) assert.equal(parseSiteRequest({ type: 'show', ...bad }), null);
  for (const result of ['ok', 'busy', 'gone']) assert.deepEqual(parseSiteReply({ type: 'shown', ask: 2, result }), { type: 'shown', ask: 2, result });
  assert.equal(parseSiteReply({ type: 'shown', ask: 2, result: 'yes' }), null);
  assert.deepEqual(parsePanelUpdate({ type: 'gone' }), { type: 'gone' });
});
