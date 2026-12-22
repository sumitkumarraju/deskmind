import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createIndex, highlight, snippet } from './index.ts';

const filler = (n: number, seed = 0) => Array.from({ length: n }, (_, i) => `word${(i + seed) % 97}`).join(' ');

test('title matches outrank a single body mention', () => {
  const ix = createIndex();
  ix.upsert({ id: 'n1', type: 'note', title: 'Weekly sync', body: `${filler(200)} pricing ${filler(100, 3)}` });
  ix.upsert({ id: 'n2', type: 'note', title: 'Pricing review', body: filler(40, 5) });
  ix.upsert({ id: 'n3', type: 'note', title: 'Other', body: filler(40, 9) });
  const r = ix.search('pricing ');
  assert.deepEqual(r.note.map((h) => h.id), ['n2', 'n1']);
  assert.ok(r.note[0].score > r.note[1].score);
});

test('higher term frequency ranks higher at equal length', () => {
  const ix = createIndex();
  ix.upsert({ id: 'a', type: 'note', title: 'x', body: 'deck alpha beta gamma delta' });
  ix.upsert({ id: 'b', type: 'note', title: 'x', body: 'deck deck deck alpha beta' });
  ix.upsert({ id: 'c', type: 'note', title: 'x', body: 'one two three four five' });
  assert.deepEqual(ix.search('deck ').note.map((h) => h.id), ['b', 'a']);
});

test('last token expands as a prefix with lower weight than an exact hit', () => {
  const ix = createIndex();
  ix.upsert({ id: 't1', type: 'task', title: 'Ask Priya', body: '' });
  ix.upsert({ id: 't2', type: 'task', title: 'Update pricing', body: '' });
  ix.upsert({ id: 't3', type: 'task', title: 'Book room', body: '' });
  const r = ix.search('pri');
  assert.deepEqual(new Set(r.task.map((h) => h.id)), new Set(['t1', 't2']));
  assert.ok(r.matchTerms.has('priya') && r.matchTerms.has('pric'));
  const exact = createIndex();
  exact.upsert({ id: 'e1', type: 'task', title: 'pri thing', body: '' });
  exact.upsert({ id: 'e2', type: 'task', title: 'prism thing', body: '' });
  const re = exact.search('pri');
  assert.equal(re.task[0].id, 'e1');
});

test('a one-character prefix does not expand', () => {
  const ix = createIndex();
  ix.upsert({ id: 't1', type: 'task', title: 'Ask Priya', body: '' });
  const r = ix.search('p');
  assert.equal(r.task.length, 0);
  assert.equal(r.matchTerms.size, 0);
});

test('a fully typed word matches its stemmed form', () => {
  const ix = createIndex();
  ix.upsert({ id: 't2', type: 'task', title: 'Update pricing', body: '' });
  assert.deepEqual(ix.search('pricing').task.map((h) => h.id), ['t2']);
});

test('upsert replaces and remove drops a document', () => {
  const ix = createIndex();
  ix.upsert({ id: 'n1', type: 'note', title: 'Alpha', body: 'postmark email' });
  ix.upsert({ id: 'n2', type: 'note', title: 'Beta', body: 'other text' });
  assert.equal(ix.size(), 2);
  ix.upsert({ id: 'n1', type: 'note', title: 'Alpha', body: 'sendgrid email' });
  assert.equal(ix.size(), 2);
  assert.equal(ix.search('postmark ').note.length, 0);
  assert.equal(ix.search('sendgrid ').note.length, 1);
  ix.remove('n1');
  assert.equal(ix.size(), 1);
  assert.equal(ix.has('n1'), false);
  assert.equal(ix.search('sendgrid ').note.length, 0);
  assert.equal(ix.search('email ').note.length, 0);
  ix.remove('missing');
  assert.equal(ix.size(), 1);
});

test('results are grouped by type, capped and sorted', () => {
  const ix = createIndex();
  for (let i = 0; i < 8; i++) ix.upsert({ id: `n${i}`, type: 'note', title: `note ${i}`, body: 'budget '.repeat(i + 1) + filler(10) });
  ix.upsert({ id: 't1', type: 'task', title: 'Budget review', body: '' });
  ix.upsert({ id: 'd1', type: 'decision', title: 'Budget is frozen', body: '' });
  const r = ix.search('budget ');
  assert.equal(r.note.length, 5);
  assert.equal(r.task.length, 1);
  assert.equal(r.decision.length, 1);
  for (let i = 1; i < r.note.length; i++) assert.ok(r.note[i - 1].score >= r.note[i].score);
  assert.equal(r.note[0].id, 'n7');
  assert.equal(ix.search('budget ', 2).note.length, 2);
  assert.ok(r.task.every((h) => h.type === 'task'));
});

test('diacritics fold in queries and highlights', () => {
  const ix = createIndex();
  ix.upsert({ id: 'n1', type: 'note', title: 'Call José', body: '' });
  const r = ix.search('jose ');
  assert.equal(r.note.length, 1);
  const segs = highlight('José met Jose', r.matchTerms);
  assert.deepEqual(segs, [{ text: 'José', mark: true }, { text: ' met ', mark: false }, { text: 'Jose', mark: true }]);
  assert.deepEqual(highlight('', r.matchTerms), []);
  assert.deepEqual(highlight('<b>x</b>', new Set()), [{ text: '<b>x</b>', mark: false }]);
});

test('snippet picks the window with the most hits', () => {
  const text = `${'lorem '.repeat(40)}budget once. ${'ipsum '.repeat(40)}budget plan budget cost budget. ${'dolor '.repeat(40)}`;
  const s = snippet(text, new Set(['budget']));
  assert.ok(s.text.length <= 160);
  assert.equal(text.slice(s.offset, s.offset + s.text.length), s.text);
  assert.ok(s.text.includes('budget plan budget cost budget'));
  assert.equal(s.cutStart, true);
  assert.equal(s.cutEnd, true);
  const short = snippet('short budget text', new Set(['budget']));
  assert.deepEqual(short, { text: 'short budget text', offset: 0, cutStart: false, cutEnd: false });
  const none = snippet('x'.repeat(300), new Set(['budget']));
  assert.equal(none.offset, 0);
  assert.equal(none.cutEnd, true);
});

test('perf: 2,000 docs of ~300 words build and query quickly', () => {
  // Random letter words so prefixes spread over the vocabulary like real text.
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const letters = 'abcdefghijklmnopqrstuvwxyz';
  const vocab = Array.from({ length: 5000 }, () =>
    Array.from({ length: 3 + Math.floor(rnd() * 7) }, () => letters[Math.floor(rnd() * 26)]).join(''),
  );
  const docs = Array.from({ length: 2000 }, (_, i) => ({
    id: `n${i}`,
    type: 'note' as const,
    title: `Meeting ${i}`,
    body: Array.from({ length: 300 }, () => vocab[Math.floor(rnd() * vocab.length)]).join(' '),
  }));
  // Other work on the machine can slow one run but not every one, so the fastest of five has to be
  // within the limit. Code that is really too slow misses it five times.
  const fastest = (limit: number, run: () => void) => {
    let best = Infinity;
    for (let i = 0; i < 5 && best >= limit; i++) {
      const t0 = performance.now();
      run();
      best = Math.min(best, performance.now() - t0);
    }
    return best;
  };
  let ix = createIndex();
  const build = fastest(1500, () => {
    ix = createIndex();
    for (const d of docs) ix.upsert(d);
  });
  let r = ix.search('');
  const query = fastest(20, () => (r = ix.search(`${vocab[1]} ${vocab[2].slice(0, 3)}`)));
  console.log(`build ${build.toFixed(0)} ms, query ${query.toFixed(2)} ms`);
  assert.ok(r.note.length > 0);
  assert.ok(build < 1500, `build ${build}`);
  assert.ok(query < 20, `query ${query}`);
});
