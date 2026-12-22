import { test } from 'node:test';
import assert from 'node:assert/strict';
import { initialRecordState, needsDiscardConfirm, recordReducer, stepsFor, type RecordState } from './recordMachine.ts';

const SIZES = { totalMb: 41 };

function transcribing(patch: Partial<Extract<RecordState, { phase: 'transcribing' }>> = {}): RecordState {
  return { phase: 'transcribing', durationSec: 100, download: null, modelReady: false, done: 0, total: 0, creating: false, ...patch };
}

test('initial state is ready with unknown cache', () => {
  assert.deepEqual(initialRecordState, { phase: 'ready', cached: null });
});

test('cached updates the ready state', () => {
  assert.deepEqual(recordReducer(initialRecordState, { type: 'cached', cached: true }), { phase: 'ready', cached: true });
});

test('ready → start → permission → granted → recording keeps startedAt', () => {
  const p = recordReducer(initialRecordState, { type: 'start' });
  assert.deepEqual(p, { phase: 'permission' });
  const r = recordReducer(p, { type: 'granted', at: 1234 });
  assert.deepEqual(r, { phase: 'recording', startedAt: 1234 });
});

test('permission + fail denied → error denied', () => {
  const s = recordReducer({ phase: 'permission' }, { type: 'fail', kind: 'denied' });
  assert.deepEqual(s, { phase: 'error', kind: 'denied', canRetryTranscription: false });
});

test('recording → stop → transcribing with fresh progress', () => {
  const s = recordReducer({ phase: 'recording', startedAt: 0 }, { type: 'stop', durationSec: 100 });
  assert.deepEqual(s, transcribing());
});

test('transcribing tracks download, modelReady and progress', () => {
  let s = recordReducer(transcribing(), { type: 'download', loaded: 10e6, total: 41e6 });
  assert.deepEqual(s.phase === 'transcribing' && s.download, { loaded: 10e6, total: 41e6 });
  s = recordReducer(s, { type: 'modelReady' });
  assert.equal(s.phase === 'transcribing' && s.modelReady, true);
  s = recordReducer(s, { type: 'progress', done: 2, total: 5 });
  assert.equal(s.phase === 'transcribing' && s.done, 2);
  assert.equal(s.phase === 'transcribing' && s.total, 5);
});

test('download progress and model readiness also apply while recording (background download)', () => {
  // The reducer ignores them while recording; the dialog keeps that status outside the machine.
  const r: RecordState = { phase: 'recording', startedAt: 0 };
  assert.equal(recordReducer(r, { type: 'download', loaded: 1, total: 2 }), r);
});

test('transcribing + fail download with keepAudio → retryable error', () => {
  const s = recordReducer(transcribing(), { type: 'fail', kind: 'download', keepAudio: true });
  assert.deepEqual(s, { phase: 'error', kind: 'download', canRetryTranscription: true });
});

test('retry: stop from a retryable error returns to transcribing; non-retryable errors ignore it', () => {
  const retry = recordReducer({ phase: 'error', kind: 'download', canRetryTranscription: true }, { type: 'stop', durationSec: 100 });
  assert.deepEqual(retry, transcribing());
  const denied: RecordState = { phase: 'error', kind: 'denied', canRetryTranscription: false };
  assert.equal(recordReducer(denied, { type: 'stop', durationSec: 1 }), denied);
});

test('error + reset → ready', () => {
  const s = recordReducer({ phase: 'error', kind: 'silent', canRetryTranscription: false }, { type: 'reset' });
  assert.deepEqual(s, { phase: 'ready', cached: null });
});

test('creating and finished', () => {
  const c = recordReducer(transcribing({ modelReady: true }), { type: 'creating' });
  assert.equal(c.phase === 'transcribing' && c.creating, true);
  assert.deepEqual(recordReducer(c, { type: 'finished', noteId: 'n1' }), { phase: 'done', noteId: 'n1' });
});

test('needsDiscardConfirm only for recording and transcribing', () => {
  assert.equal(needsDiscardConfirm({ phase: 'recording', startedAt: 0 }), true);
  assert.equal(needsDiscardConfirm(transcribing()), true);
  assert.equal(needsDiscardConfirm(initialRecordState), false);
  assert.equal(needsDiscardConfirm({ phase: 'permission' }), false);
  assert.equal(needsDiscardConfirm({ phase: 'error', kind: 'download', canRetryTranscription: true }), false);
  assert.equal(needsDiscardConfirm({ phase: 'done', noteId: 'x' }), false);
});

test('stepsFor while downloading the model', () => {
  const steps = stepsFor(transcribing({ download: { loaded: 10e6, total: 41e6 } }), SIZES);
  assert.deepEqual(
    steps.map((s) => [s.id, s.label, s.state]),
    [
      ['model', 'Speech model', 'active'],
      ['transcribe', 'Transcribing', 'pending'],
      ['create', 'Creating note', 'pending'],
    ],
  );
  assert.equal(steps[0].detail, '10 of 41 MB');
  assert.ok(Math.abs((steps[0].progress ?? 0) - 10 / 41) < 0.01);
});

test('stepsFor before any download event uses the known model size', () => {
  const steps = stepsFor(transcribing(), SIZES);
  assert.equal(steps[0].state, 'active');
  assert.equal(steps[0].detail, '0 of 41 MB');
});

test('stepsFor while transcribing shows audio time', () => {
  const steps = stepsFor(transcribing({ modelReady: true, done: 2, total: 5 }), SIZES);
  assert.equal(steps[0].state, 'done');
  assert.equal(steps[0].detail, 'Ready');
  assert.equal(steps[1].state, 'active');
  assert.equal(steps[1].detail, '00:40 of 01:40');
  assert.equal(steps[1].progress, 0.4);
  assert.equal(steps[2].state, 'pending');
});

test('stepsFor caps audio time at the duration', () => {
  const steps = stepsFor(transcribing({ durationSec: 30, modelReady: true, done: 3, total: 3 }), SIZES);
  assert.equal(steps[1].detail, '00:30 of 00:30');
});

test('stepsFor while creating', () => {
  const steps = stepsFor(transcribing({ modelReady: true, done: 5, total: 5, creating: true }), SIZES);
  assert.equal(steps[2].label, 'Creating note');
  assert.equal(steps[2].state, 'active');
  assert.equal(steps[1].state, 'done');
});

test('stepsFor marks the failing step on errors', () => {
  assert.equal(stepsFor({ phase: 'error', kind: 'download', canRetryTranscription: true }, SIZES)[0].state, 'error');
  const t = stepsFor({ phase: 'error', kind: 'transcribe', canRetryTranscription: true }, SIZES);
  assert.equal(t[0].state, 'done');
  assert.equal(t[1].state, 'error');
  assert.deepEqual(stepsFor(initialRecordState, SIZES), []);
});

test('stepsFor when done keeps every step checked while the dialog closes', () => {
  assert.deepEqual(
    stepsFor({ phase: 'done', noteId: 'n' }, SIZES).map((s) => s.state),
    ['done', 'done', 'done'],
  );
});

test('invalid transitions return the same state object', () => {
  const ready = initialRecordState;
  assert.equal(recordReducer(ready, { type: 'stop', durationSec: 5 }), ready);
  assert.equal(recordReducer(ready, { type: 'granted', at: 1 }), ready);
  const rec: RecordState = { phase: 'recording', startedAt: 0 };
  assert.equal(recordReducer(rec, { type: 'start' }), rec);
  assert.equal(recordReducer(rec, { type: 'finished', noteId: 'x' }), rec);
  const done: RecordState = { phase: 'done', noteId: 'n' };
  assert.equal(recordReducer(done, { type: 'fail', kind: 'transcribe' }), done);
  const cachedReady: RecordState = { phase: 'ready', cached: true };
  assert.equal(recordReducer(cachedReady, { type: 'cached', cached: true }), cachedReady);
});

test('closing the tab picker goes back to the start; a call error is an error', () => {
  const asking = recordReducer(initialRecordState, { type: 'start' });
  assert.deepEqual(recordReducer(asking, { type: 'cancel' }), initialRecordState);
  const recording = recordReducer(asking, { type: 'granted', at: 1 });
  assert.equal(recordReducer(recording, { type: 'cancel' }), recording);
  assert.deepEqual(recordReducer(asking, { type: 'fail', kind: 'no-tab-audio' }), { phase: 'error', kind: 'no-tab-audio', canRetryTranscription: false });
});
