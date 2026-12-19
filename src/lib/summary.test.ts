import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recapText, summarize } from './summary.ts';
import { noteSentences, type NoteSentence } from './ask.ts';
import { SAMPLE_NOTE } from './sample.ts';

test('summary of the sample note: 2..5 body substrings in document order', () => {
  const out = summarize(noteSentences(SAMPLE_NOTE));
  assert.ok(out.length >= 2 && out.length <= 5, `got ${out.length}`);
  for (const s of out) assert.equal(SAMPLE_NOTE.slice(s.start, s.end), s.text);
  for (let i = 1; i < out.length; i++) assert.ok(out[i].start > out[i - 1].start);
});

test('questions and short sentences are never picked', () => {
  const body = 'Short one here.\nShould we move the pricing launch to next quarter instead?\nThe pricing launch moves to next quarter for the enterprise plan.\nThe enterprise plan launch needs a pricing review first.\nWho owns the pricing launch for the enterprise plan';
  const sents = noteSentences(body).map((s, i): NoteSentence => (i === 4 ? { ...s, kind: 'question' } : s));
  const out = summarize(sents);
  for (const s of out) {
    assert.ok(!s.text.endsWith('?'));
    assert.notEqual(s.text, 'Short one here.');
    assert.ok(!s.text.startsWith('Who owns'));
  }
  assert.ok(out.length >= 1);
});

test('a decision outranks an otherwise equal info sentence', () => {
  const mk = (text: string, start: number, kind: NoteSentence['kind']): NoteSentence => ({ text, start, end: start + text.length, kind });
  const a = 'alpha beta gamma red blue.';
  const b = 'alpha beta gamma green pink.';
  const c = 'alpha beta gamma gold gray.';
  const sents = [mk(a, 0, 'info'), mk(b, 30, 'info'), mk(c, 60, 'decision')];
  assert.deepEqual(summarize(sents, { max: 1 }).map((s) => s.text), [c]);
  const plain = sents.map((s) => ({ ...s, kind: 'info' as const }));
  assert.deepEqual(summarize(plain, { max: 1 }).map((s) => s.text), [a]);
});

test('empty and single sentence inputs', () => {
  assert.deepEqual(summarize([]), []);
  const one = noteSentences('The team agreed to ship the beta on Friday.');
  assert.deepEqual(summarize(one).map((s) => s.text), ['The team agreed to ship the beta on Friday.']);
});

test('recapText is plain text with sections and no markdown', () => {
  const text = recapText({
    title: 'Weekly sync',
    summary: [{ text: 'We keep the free tier.', start: 0, end: 22 }],
    decisions: ['Go with Postmark.'],
    actions: [
      { title: 'Send pricing deck', owner: 'Priya', due: '2026-12-20' },
      { title: 'Draft email', owner: null, due: null },
    ],
  });
  assert.ok(text.startsWith('Weekly sync\n\nSummary\n- We keep the free tier.'));
  assert.ok(text.includes('\n\nDecisions\n- Go with Postmark.'));
  assert.ok(text.includes('\n\nAction items\n- Send pricing deck (Priya, due 2026-12-20)\n- Draft email'));
  assert.ok(!text.includes('*') && !text.includes('\u2014'));
  const bare = recapText({ title: 'T', summary: [], decisions: [], actions: [] });
  assert.equal(bare, 'T');
});
