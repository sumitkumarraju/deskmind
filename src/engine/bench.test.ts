import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Worker } from 'node:worker_threads';
import { extractMeeting } from './extract.ts';
import { makeBenchTranscript } from './bench-fixture.ts';

const BUDGET_MS = 200;

test('bench fixture is deterministic and has >= 2,000 words', () => {
  const a = makeBenchTranscript(2000);
  const b = makeBenchTranscript(2000);
  assert.equal(a.text, b.text);
  assert.ok(a.text.split(/\s+/).filter(Boolean).length >= 2000);
});

test('2,000-word transcript: median of 10 runs < 200 ms on the main thread', () => {
  const { text, roster } = makeBenchTranscript(2000);
  const opts = { meetingDate: '2026-12-17', roster };
  for (let i = 0; i < 3; i++) extractMeeting(text, opts);
  const times: number[] = [];
  let words = 0;
  for (let i = 0; i < 10; i++) {
    const t = performance.now();
    const r = extractMeeting(text, opts);
    times.push(performance.now() - t);
    words = r.stats.words;
  }
  times.sort((a, b) => a - b);
  const median = (times[4] + times[5]) / 2;
  console.log(`main-thread median ${median.toFixed(1)} ms over ${words} words`);
  assert.ok(words >= 2000);
  assert.ok(median < BUDGET_MS, `median ${median} ms`);
});

test('2,000-word transcript: median < 200 ms inside a worker thread', async () => {
  const w = new Worker(new URL('../../scripts/bench-thread.ts', import.meta.url));
  const msg = await new Promise<{ median: number; cold: number }>((resolve, reject) => {
    w.once('message', resolve);
    w.once('error', reject);
  });
  await w.terminate();
  console.log(`worker-thread median ${msg.median.toFixed(1)} ms (cold ${msg.cold.toFixed(1)} ms)`);
  assert.ok(msg.median < BUDGET_MS, `median ${msg.median} ms`);
});

test('200 KB adversarial input completes in < 2,000 ms without throwing', () => {
  const parts = [
    'Priya will send the deck by Friday and Tomas will fix the crash.\n'.repeat(300),
    'x: y\n'.repeat(2000),
    '00:00:01.000 --> 00:00:02.000 x\n'.repeat(200),
    'a'.repeat(50_000),
    '.'.repeat(100_000),
    ' by'.repeat(10_000),
  ];
  const input = parts.join('\n').slice(0, 200_000);
  const t = performance.now();
  const r = extractMeeting(input, { meetingDate: '2026-12-17', roster: ['Priya'] });
  const ms = performance.now() - t;
  console.log(`adversarial ${input.length} chars, ${r.sentences.length} sentences in ${ms.toFixed(1)} ms`);
  assert.ok(r.sentences.length > 300);
  assert.ok(Array.isArray(r.actions));
  assert.ok(ms < 2000, `${ms} ms`);
});
