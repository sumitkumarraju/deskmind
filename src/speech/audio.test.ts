import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_RECORD_SEC, WARN_AT_SEC, isSilent, recordingNoteTitle, rms, smoothLevel, suspiciousTranscript, windowCount } from './audio.ts';
import { MAX_SAMPLES, isToWorker } from './protocol.ts';

test('rms of a square wave and of an empty buffer', () => {
  assert.equal(rms(new Float32Array([0.5, -0.5, 0.5, -0.5])), 0.5);
  assert.equal(rms(new Float32Array(0)), 0);
});

test('windowCount matches 30 s chunks with 5 s stride', () => {
  assert.equal(windowCount(16000 * 30), 1);
  assert.equal(windowCount(16000 * 31), 2);
  assert.equal(windowCount(16000 * 284), 14);
  assert.equal(windowCount(0), 1);
});

test('isSilent flags short or quiet recordings', () => {
  assert.equal(isSilent(0.8, 0.5), true);
  assert.equal(isSilent(5, 0.005), true);
  assert.equal(isSilent(5, 0.05), false);
});

test('suspiciousTranscript flags empty or tiny output from long audio', () => {
  assert.equal(suspiciousTranscript('you', 12), true);
  assert.equal(suspiciousTranscript('you', 5), false);
  assert.equal(suspiciousTranscript('', 2), true);
  assert.equal(suspiciousTranscript('   ', 2), true);
  assert.equal(suspiciousTranscript('We agreed to ship Friday', 12), false);
});

test('smoothLevel attacks fast and releases slowly', () => {
  const up = smoothLevel(0, 1, 50);
  assert.ok(up > 0.5 && up < 0.75, `attack ${up}`);
  assert.ok(smoothLevel(1, 0, 50) > 0.7);
  assert.equal(smoothLevel(0.3, 0.3, 16), 0.3);
});

test('recordingNoteTitle uses day, English month and 24h zero-padded time', () => {
  assert.equal(recordingNoteTitle(new Date(2026, 11, 18, 9, 5)), 'Recording 18 Dec, 09:05');
  assert.equal(recordingNoteTitle(new Date(2027, 0, 3, 14, 30)), 'Recording 3 Jan, 14:30');
});

test('recording limits', () => {
  assert.equal(MAX_RECORD_SEC, 1800);
  assert.equal(WARN_AT_SEC, 1680);
  assert.equal(MAX_SAMPLES, 30 * 60 * 16000);
});

test('isToWorker accepts valid requests', () => {
  assert.equal(isToWorker({ type: 'transcribe', id: 1, audio: new Float32Array(10) }), true);
  assert.equal(isToWorker({ type: 'load' }), true);
  assert.equal(isToWorker({ type: 'cached' }), true);
});

test('isToWorker rejects malformed requests', () => {
  assert.equal(isToWorker({ type: 'transcribe', id: 1, audio: [0, 0, 0] }), false);
  assert.equal(isToWorker({ type: 'transcribe', id: 1.5, audio: new Float32Array(10) }), false);
  assert.equal(isToWorker({ type: 'transcribe', id: 1, audio: { length: 10 } }), false);
  assert.equal(isToWorker({ type: 'x' }), false);
  assert.equal(isToWorker(null), false);
  assert.equal(isToWorker('load'), false);
});

test('isToWorker rejects audio longer than 30 minutes', () => {
  assert.equal(isToWorker({ type: 'transcribe', id: 2, audio: new Float32Array(MAX_SAMPLES + 1) }), false);
  assert.equal(isToWorker({ type: 'transcribe', id: 2, audio: new Float32Array(MAX_SAMPLES) }), true);
});
