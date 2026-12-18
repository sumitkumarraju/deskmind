// Runs the 2,000-word benchmark inside a node:worker_threads Worker (D-17 "in the worker").
import { parentPort } from 'node:worker_threads';
import { extractMeeting } from '../src/engine/extract.ts';
import { makeBenchTranscript } from '../src/engine/bench-fixture.ts';

const { text, roster } = makeBenchTranscript(2000);
const opts = { meetingDate: '2026-12-17', roster };

let t = performance.now();
extractMeeting(text, opts);
const cold = performance.now() - t;
for (let i = 0; i < 2; i++) extractMeeting(text, opts);
const times: number[] = [];
for (let i = 0; i < 10; i++) {
  t = performance.now();
  extractMeeting(text, opts);
  times.push(performance.now() - t);
}
times.sort((a, b) => a - b);
const median = (times[4] + times[5]) / 2;
parentPort?.postMessage({ median, cold });
