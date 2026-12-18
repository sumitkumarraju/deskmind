import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendSlice, createLive, finalizeLive, liveKey, mergeLive } from './incremental.ts';
import { extractMeeting } from './extract.ts';
import type { Action, Decision } from './types.ts';

const opts = { meetingDate: '2026-12-17', roster: ['Priya', 'Tomas', 'Marco', 'Amara'] };

function act(title: string, owner: string | null, start: number, end: number, confidence = 0.8): Action {
  return { title, text: title, owner, ownerSource: owner ? 'explicit' : null, due: null, duePhrase: null, dueConfidence: null, priority: 'medium', confidence, start, end, turnIndex: 0 };
}
function dec(text: string, start: number, end: number, confidence = 0.8): Decision {
  return { text, confidence, start, end, turnIndex: 0 };
}

test('createLive returns an empty state', () => {
  assert.deepEqual(createLive(), { text: '', committed: 0, items: [], seq: 0 });
});

test('empty or whitespace slices are a no-op', () => {
  const s = createLive();
  assert.equal(appendSlice(s, '').state, s);
  assert.equal(appendSlice(s, '   \n').state, s);
});

test('appendSlice window starts at committed and covers the rest', () => {
  const w = appendSlice(createLive(), 'Maya will send the deck by Friday. Tomas');
  assert.equal(w.windowStart, 0);
  assert.equal(w.window, 'Maya will send the deck by Friday. Tomas');
});

test('a sentence split across slices is re-segmented whole', () => {
  const w1 = appendSlice(createLive(), 'Maya will send the deck by Friday. Tomas');
  const s1 = mergeLive(w1.state, { actions: [act('Send the deck', 'Maya', 0, 34)], decisions: [] }, w1.windowStart);
  assert.equal(s1.committed, 'Maya will send the deck by Friday. '.length);
  const w2 = appendSlice(s1, ' will fix the CSV import.');
  assert.ok(w2.window.startsWith('Tomas will fix'), w2.window);
  assert.equal(w2.state.text, 'Maya will send the deck by Friday. Tomas will fix the CSV import.');
});

test('liveKey folds owner and normalizes title', () => {
  assert.equal(liveKey('Maya', 'Send the deck'), liveKey('maya', 'send deck'));
  assert.notEqual(liveKey(null, 'Send the deck'), liveKey('Maya', 'Send the deck'));
});

test('mergeLive dedupes by key, keeps original id and higher confidence, and shifts offsets', () => {
  let s = appendSlice(createLive(), 'Hello there. Maya will send the deck. More').state;
  s = mergeLive(s, { actions: [act('Send the deck', 'Maya', 13, 37, 0.6)], decisions: [] }, 0);
  const id = s.items[0].id;
  assert.match(id, /^l[0-9a-z]+$/);
  s = mergeLive(s, { actions: [act('send deck', 'maya', 2, 10, 0.9)], decisions: [] }, 100);
  assert.equal(s.items.length, 1);
  assert.equal(s.items[0].id, id);
  assert.equal(s.items[0].confidence, 0.9);
  assert.equal(s.items[0].start, 102);
  assert.equal(s.items[0].end, 110);
});

test('mergeLive never removes earlier items, keeps order and assigns monotonic seq', () => {
  let s = createLive();
  s = mergeLive(s, { actions: [act('Fix CSV import', 'Tomas', 0, 5)], decisions: [] }, 0);
  s = mergeLive(s, { actions: [act('Book venue', 'Marco', 0, 5)], decisions: [dec('Use Postmark', 6, 10)] }, 0);
  s = mergeLive(s, { actions: [], decisions: [] }, 0);
  assert.deepEqual(s.items.map((i) => i.title), ['Fix CSV import', 'Book venue', 'Use Postmark']);
  assert.deepEqual(s.items.map((i) => i.seq), [1, 2, 3]);
  assert.equal(s.items[2].kind, 'decision');
  assert.ok(s.items[2].key.startsWith('d|'));
});

test('functions are pure (input state is not mutated)', () => {
  const s = createLive();
  const snap = JSON.stringify(s);
  const w = appendSlice(s, 'Maya will send the deck. Ok');
  mergeLive(w.state, { actions: [act('Send the deck', 'Maya', 0, 5)], decisions: [] }, 0);
  assert.equal(JSON.stringify(s), snap);
});

test('uncommitted tail is capped so windows stay bounded', () => {
  const long = Array.from({ length: 80 }, (_, i) => `Sentence number ${i} is here.`).join(' ');
  let s = createLive();
  const w = appendSlice(s, long);
  s = mergeLive(w.state, { actions: [], decisions: [] }, w.windowStart);
  assert.ok(s.text.length - s.committed <= 1500);
  assert.ok(s.committed > 0);
});

test('finalizeLive keeps ids for matched items, drops unmatched, appends new', () => {
  let s = createLive();
  s = mergeLive(s, { actions: [act('Send the deck', 'Maya', 0, 5, 0.5), act('Bogus', null, 6, 9)], decisions: [] }, 0);
  const id = s.items[0].id;
  const f = finalizeLive(s, { actions: [act('Send the deck', 'Maya', 0, 20, 0.95), act('Fix import', 'Tomas', 21, 30)], decisions: [] });
  assert.deepEqual(f.items.map((i) => i.title), ['Send the deck', 'Fix import']);
  assert.equal(f.items[0].id, id);
  assert.equal(f.items[0].confidence, 0.95);
  assert.equal(f.items[0].end, 20);
});

test('slice-by-slice extraction plus finalize equals one full extraction', () => {
  const full =
    'Priya will send the revised pricing deck to Acorn by Friday. Tomas: fix the CSV import crash before the demo. ' +
    'Marco should book the venue for the January offsite by next week. We agreed to keep the free tier at three seats. ' +
    "Amara will draft the onboarding email sequence. We'll go with Postmark for transactional email.";
  // Cut mid-sentence: inside the first sentence and inside the third one.
  const cuts = [full.indexOf(' to Acorn'), full.indexOf(' the venue')];
  const slices = [full.slice(0, cuts[0]), full.slice(cuts[0], cuts[1]), full.slice(cuts[1])];
  let s = createLive();
  for (const sl of slices) {
    const w = appendSlice(s, sl);
    s = mergeLive(w.state, extractMeeting(w.window, opts), w.windowStart);
  }
  const fullResult = extractMeeting(s.text, opts);
  const f = finalizeLive(s, fullResult);
  assert.equal(s.text, full);
  const titles = f.items.filter((i) => i.kind === 'action').map((i) => i.title);
  assert.deepEqual(titles, fullResult.actions.map((a) => a.title));
  assert.ok(titles.length >= 3);
  const keys = f.items.map((i) => i.key);
  assert.equal(new Set(keys).size, keys.length);
  // ids that existed live survive finalize
  const liveIds = new Set(s.items.map((i) => i.id));
  assert.ok(f.items.some((i) => liveIds.has(i.id)));
});
