import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_RECORD_SEC, WARN_AT_SEC, SAMPLE_RATE, createDownsampler, createSegmenter, isFaint, longestPause, normalizeLevel, recordingNoteTitle, rms, smoothLevel, suspiciousTranscript, windowCount } from './audio.ts';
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

test('suspiciousTranscript flags empty or tiny output from long audio', () => {
  assert.equal(suspiciousTranscript('you', 12), true);
  assert.equal(suspiciousTranscript('you', 5), false);
  assert.equal(suspiciousTranscript('', 2), true);
  assert.equal(suspiciousTranscript('   ', 2), true);
  assert.equal(suspiciousTranscript('We agreed to ship Friday', 12), false);
  assert.equal(suspiciousTranscript('Thank you.', 12), true);
  // Chinese and Japanese have no spaces: a full sentence is one "word" but is real speech.
  assert.equal(suspiciousTranscript('我们决定把演示改到下周二。', 12), false);
  assert.equal(suspiciousTranscript('デモは来週の火曜日に行います。', 12), false);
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
  assert.equal(isToWorker({ type: 'transcribe', id: 1, audio: new Float32Array(10), language: null, task: 'transcribe', model: 'english' }), true);
  assert.equal(isToWorker({ type: 'transcribe', id: 1, audio: new Float32Array(10), language: 'hi', task: 'translate', model: 'multilingual' }), true);
  assert.equal(isToWorker({ type: 'detect', id: 3, audio: new Float32Array(10) }), true);
  assert.equal(isToWorker({ type: 'load', model: 'multilingual' }), true);
  assert.equal(isToWorker({ type: 'transcribe', id: 1, audio: new Float32Array(10), language: null, task: 'transcribe', model: 'hinglish' }), true);
  assert.equal(isToWorker({ type: 'cached', model: 'detect' }), true);
});

test('isToWorker rejects malformed requests', () => {
  assert.equal(isToWorker({ type: 'transcribe', id: 1, audio: [0, 0, 0] }), false);
  assert.equal(isToWorker({ type: 'transcribe', id: 1.5, audio: new Float32Array(10) }), false);
  assert.equal(isToWorker({ type: 'transcribe', id: 1, audio: { length: 10 } }), false);
  assert.equal(isToWorker({ type: 'transcribe', id: 1, audio: new Float32Array(10) }), false);
  assert.equal(isToWorker({ type: 'transcribe', id: 1, audio: new Float32Array(10), language: 'auto', task: 'transcribe' }), false);
  assert.equal(isToWorker({ type: 'transcribe', id: 1, audio: new Float32Array(10), language: 'xx', task: 'transcribe' }), false);
  assert.equal(isToWorker({ type: 'transcribe', id: 1, audio: new Float32Array(10), language: null, task: 'summarize' }), false);
  assert.equal(isToWorker({ type: 'transcribe', id: 1, audio: new Float32Array(10), language: null, task: 'transcribe' }), false);
  assert.equal(isToWorker({ type: 'transcribe', id: 1, audio: new Float32Array(10), language: null, task: 'transcribe', model: 'detect' }), false);
  assert.equal(isToWorker({ type: 'load' }), false);
  assert.equal(isToWorker({ type: 'load', model: 'large' }), false);
  assert.equal(isToWorker({ type: 'detect', id: 1.5, audio: new Float32Array(10) }), false);
  assert.equal(isToWorker({ type: 'x' }), false);
  assert.equal(isToWorker(null), false);
  assert.equal(isToWorker('load'), false);
});

test('isToWorker rejects audio longer than 30 minutes', () => {
  assert.equal(isToWorker({ type: 'transcribe', id: 2, audio: new Float32Array(MAX_SAMPLES + 1), language: null, task: 'transcribe', model: 'english' }), false);
  assert.equal(isToWorker({ type: 'transcribe', id: 2, audio: new Float32Array(MAX_SAMPLES), language: null, task: 'transcribe', model: 'english' }), true);
});

// ---------- pauses ----------

const tone = (sec: number, level = 0.1) => Float32Array.from({ length: Math.round(sec * SAMPLE_RATE) }, (_, i) => level * Math.SQRT2 * Math.sin(i * 0.17));
const hush = (sec: number, level = 0.0004) => tone(sec, level);
const joinAll = (...parts: Float32Array[]) => {
  const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};
function cutUp(audio: Float32Array, block = 4800, opts = {}) {
  const s = createSegmenter(opts);
  const live = [];
  for (let i = 0; i < audio.length; i += block) live.push(...s.push(audio.subarray(i, i + block)));
  return { live, rest: s.flush(), heard: s.heard() };
}

test('segmenter cuts at pauses while recording and leaves only the tail for Stop', () => {
  const audio = joinAll(hush(1), tone(5), hush(0.8), tone(6), hush(0.8), tone(2));
  const { live, rest } = cutUp(audio);
  assert.equal(live.length, 2);
  assert.equal(rest.length, 1);
  // Every piece holds its speech with a little room on both sides, and pieces never overlap.
  const secs = [...live, ...rest].map((s) => [s.start / SAMPLE_RATE, s.end / SAMPLE_RATE]);
  assert.ok(secs[0][0] <= 1 && secs[0][1] >= 6 && secs[0][1] <= 6.8, String(secs[0]));
  assert.ok(secs[1][0] >= secs[0][1] && secs[1][0] <= 6.8 && secs[1][1] >= 12.8, String(secs[1]));
  assert.ok(secs[2][0] <= 13.6 && Math.abs(secs[2][1] - 15.6) < 0.05, String(secs[2]));
});

test('segmenter does not cut at a breath in a short sentence', () => {
  const { live, rest } = cutUp(joinAll(tone(1), hush(0.3), tone(1), hush(0.6), tone(1)));
  assert.equal(live.length, 0);
  assert.equal(rest.length, 1);
});

test('segmenter gives the same pieces whatever the block size', () => {
  const audio = joinAll(hush(0.5), tone(5), hush(0.9), tone(4.5), hush(0.9), tone(1));
  const at = (b: number) => { const r = cutUp(audio, b); return [...r.live, ...r.rest].map((s) => [s.start, s.end]); };
  assert.deepEqual(at(1600), at(16000));
  assert.deepEqual(at(1600), at(audio.length));
});

test('segmenter never exceeds the Whisper window and loses no speech when nobody pauses', () => {
  const { live, rest } = cutUp(tone(95));
  const all = [...live, ...rest];
  assert.ok(all.length >= 4);
  for (const s of all) assert.ok(s.pcm.length <= 28 * SAMPLE_RATE);
  for (let i = 1; i < all.length; i++) assert.equal(all[i].start, all[i - 1].end);
  assert.ok(all.at(-1)!.end >= 94.9 * SAMPLE_RATE);
});

test('segmenter hears quiet speech and ignores silence and clicks', () => {
  assert.equal(cutUp(hush(20)).heard, false);
  assert.equal(cutUp(joinAll(hush(2), tone(0.04, 0.3), hush(3))).heard, false);
  // About -46 dBFS: below the old silence limit, clearly above the room.
  const quiet = cutUp(joinAll(hush(1), tone(1.5, 0.005), hush(1)));
  assert.equal(quiet.heard, true);
  assert.equal(quiet.rest.length, 1);
  // A very quiet microphone: speech at -60 dBFS over a nearly silent line.
  const faint = cutUp(joinAll(hush(1, 0.0001), tone(3, 0.001), hush(1, 0.0001)));
  assert.equal(faint.rest.length, 1);
  assert.ok(faint.rest[0].pcm.length >= 3 * SAMPLE_RATE);
  assert.equal(cutUp(joinAll(hush(0.3), tone(0.6), hush(0.2))).rest.length, 1, 'one short word is kept');
});

test('steady hiss after digital silence is not speech, and speech after it is still heard', () => {
  const sr = SAMPLE_RATE;
  // Deterministic noise at the level a microphone's automatic gain gives a quiet room.
  let seed = 7;
  const hiss = (sec: number, level: number) => Float32Array.from({ length: sec * sr }, () => (((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) * 2 - 1) * level * 1.73);
  const run = (parts: Float32Array[]) => {
    const s = createSegmenter();
    const out = parts.flatMap((p) => s.push(p));
    return { heard: [...out, ...s.flush()], s };
  };
  assert.equal(run([new Float32Array(sr), hiss(15, 0.009)]).heard.length, 0);
  const voice = Float32Array.from({ length: 2 * sr }, (_, i) => 0.1 * Math.sin(i / 8));
  const { heard } = run([new Float32Array(sr), hiss(3, 0.004), voice, new Float32Array(sr), hiss(6, 0.004)]);
  assert.equal(heard.length, 1);
  assert.ok(heard[0].start <= 4 * sr && heard[0].end >= 6 * sr && heard[0].end < 7.5 * sr);
});

test('isFaint: a short rustle, not quiet speech and not a long piece', () => {
  assert.equal(isFaint(tone(1, 0.002)), true);
  assert.equal(isFaint(Float32Array.from(tone(1, 0.001), (v, i) => (i % 800 === 0 ? 0.006 : v))), false); // speech has peaks
  assert.equal(isFaint(tone(5, 0.002)), false);
});

test('normalizeLevel raises quiet speech and leaves normal speech untouched', () => {
  const quiet = normalizeLevel(new Float32Array([0.01, -0.02]));
  assert.ok(Math.abs(quiet[1] + 0.6) < 1e-6);
  const loud = new Float32Array([0.5, -0.9]);
  assert.equal(normalizeLevel(loud), loud);
  assert.equal(normalizeLevel(new Float32Array(4)).length, 4);
});

test('downsampler keeps length and pitch, removes what 16 kHz cannot hold, and has no seams', () => {
  for (const rate of [48000, 44100]) {
    const run = (hz: number) => {
      const down = createDownsampler(rate);
      const src = Float32Array.from({ length: rate }, (_, i) => Math.sin((2 * Math.PI * hz * i) / rate));
      const out: number[] = [];
      for (let i = 0; i < src.length; i += 4800) out.push(...down(src.subarray(i, i + 4800)));
      return Float32Array.from(out);
    };
    const speech = run(440);
    assert.ok(Math.abs(speech.length - SAMPLE_RATE) < 40, `${rate}: ${speech.length}`);
    const mid = speech.subarray(2000, 14000);
    assert.ok(Math.abs(rms(mid) - Math.SQRT1_2) < 0.01);
    let jump = 0;
    for (let i = 1; i < mid.length; i++) jump = Math.max(jump, Math.abs(mid[i] - mid[i - 1]));
    assert.ok(jump < 0.18, `${rate}: seam of ${jump}`);
    assert.ok(rms(run(11000).subarray(2000, 14000)) < 0.02);
  }
});

test('longestPause finds the gap between two sentences, and nothing in steady speech or silence', () => {
  const tone = (sec: number, level: number) => Float32Array.from({ length: Math.round(sec * SAMPLE_RATE) }, (_, i) => level * Math.sin(i * 0.2));
  const join = (...parts: Float32Array[]) => {
    const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) {
      out.set(p, at);
      at += p.length;
    }
    return out;
  };
  const cut = longestPause(join(tone(3, 0.3), tone(0.45, 0.0005), tone(2, 0.3), tone(1.2, 0.0005), tone(3, 0.3)));
  assert.ok(cut !== null && Math.abs(cut / SAMPLE_RATE - 6.05) < 0.1, String(cut && cut / SAMPLE_RATE));
  assert.equal(longestPause(tone(8, 0.3)), null);
  assert.equal(longestPause(tone(8, 0)), null);
  assert.equal(longestPause(join(tone(0.3, 0.3), tone(1, 0), tone(5, 0.3))), null);
});
