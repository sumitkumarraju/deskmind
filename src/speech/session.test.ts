import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SAMPLE_RATE } from './audio.ts';
import type { LanguageScores } from './languages.ts';
import { cleanText, createSession, type Models } from './session.ts';

/** Speech of `sec` seconds whose loudness says which scripted line it is. */
const say = (id: number, sec = 5) => Float32Array.from({ length: sec * SAMPLE_RATE }, (_, i) => (0.4 + id * 0.05) * (i % 2 ? 1 : -1));
const pause = (sec = 1) => new Float32Array(sec * SAMPLE_RATE);
const idOf = (pcm: Float32Array) => Math.round((pcm.reduce((m, v) => Math.max(m, Math.abs(v)), 0) - 0.4) / 0.05);

type Line = { scores: LanguageScores; english?: string; hinglish?: string; translate?: string; transcribe?: string; language?: string };
function setup(lines: Line[], over: Partial<Parameters<typeof createSession>[0]> = {}, ready = { hinglish: true, multilingual: false }) {
  const calls: string[] = [];
  let inFlight = 0;
  const once = async <T>(name: string, v: T) => {
    assert.equal(inFlight++, 0, 'one pass at a time');
    calls.push(name);
    await new Promise((r) => setTimeout(r, 1));
    inFlight--;
    return v;
  };
  const models: Models = {
    detect: (pcm) => once(`detect ${idOf(pcm)}`, lines[idOf(pcm)].scores),
    transcribe: (pcm, o) => {
      const l = lines[idOf(pcm)];
      const text = o.model === 'multilingual' ? l[o.task] : l[o.model];
      return once(`${o.model}${o.model === 'multilingual' ? ` ${o.task}` : ''} ${idOf(pcm)}`, { text: text ?? '?', language: o.language ?? l.language ?? 'en' });
    },
    ensure: async (m) => {
      if (!ready[m]) calls.push(`load ${m}`);
      ready[m] = true;
    },
    ready: (m) => ready[m],
  };
  const heard: string[] = [];
  const session = createSession({ models, defaults: async () => {}, picked: null, hindi: false, onEnglish: (t) => heard.push(t), ...over });
  return { session, calls, heard };
}
const tick = (ms = 40) => new Promise((r) => setTimeout(r, ms));

test('finished pieces are transcribed while recording; Stop leaves only the last one', async () => {
  const en = { en: 0.98 };
  const t = setup([{ scores: en, english: 'One.' }, { scores: en, english: 'Two.' }, { scores: en, english: 'Three.' }]);
  for (const id of [0, 1]) {
    t.session.push(say(id));
    t.session.push(pause());
  }
  t.session.push(say(2, 2));
  await tick();
  assert.deepEqual(t.heard, ['One.', 'Two.']);
  const before = t.calls.length;
  const r = await t.session.finish();
  assert.deepEqual(t.calls.slice(before), ['english 2'], 'the settled language is not detected again');
  assert.deepEqual(r, { original: 'One. Two. Three.', english: 'One. Two. Three.', language: 'en' });
});

test('the reported bug: an unclear line is checked and its words decide', async () => {
  const t = setup([{ scores: { en: 0.41, hi: 0.3 }, english: 'WhatsApp install guru.', hinglish: 'WhatsApp install karo.' }]);
  t.session.push(say(0, 2));
  const r = await t.session.finish();
  assert.deepEqual(r, { original: 'WhatsApp install karo.', english: 'Please install WhatsApp.', language: 'hinglish' });
  assert.deepEqual(t.calls, ['detect 0', 'hinglish 0']);
});

test('Hindi words in the English model\'s text trigger the check even when detection was sure', async () => {
  const t = setup([{ scores: { en: 0.97 }, english: 'Login page fix karo.', hinglish: 'Login page fix karo.' }]);
  t.session.push(say(0, 2));
  assert.equal((await t.session.finish()).english, 'Please fix the login page.');
});

test('a check that turns out English uses the English model\'s text', async () => {
  const t = setup([{ scores: { en: 0.5, hi: 0.2 }, english: 'We ship on Friday.', hinglish: 'We sheep on Friday.' }]);
  t.session.push(say(0, 2));
  assert.deepEqual(await t.session.finish(), { original: 'We ship on Friday.', english: 'We ship on Friday.', language: 'en' });
});

test('English only: no other model is ever loaded', async () => {
  const t = setup([{ scores: { en: 0.97 }, english: 'We decided to ship.' }], {}, { hinglish: false, multilingual: false });
  t.session.push(say(0));
  await t.session.finish();
  assert.ok(!t.calls.some((c) => c.startsWith('load')), t.calls.join());
});

test('an unavailable Hinglish model does not lose an unclear line', async () => {
  const t = setup([{ scores: { en: 0.5 }, english: 'We ship.' }]);
  const failing = createSession({
    models: {
      detect: async () => ({ en: 0.5 }),
      transcribe: async () => ({ text: 'We ship.', language: 'en' }),
      ensure: async () => {
        throw new Error('download: offline');
      },
      ready: () => false,
    },
    defaults: async () => {},
    picked: null,
    hindi: false,
  });
  failing.push(say(0, 2));
  assert.equal((await failing.finish()).english, 'We ship.');
  t.session.cancel();
});

test('other languages: tasks first, the transcript afterwards', async () => {
  const t = setup([{ scores: { es: 0.99 }, translate: 'Ana will send the report.', transcribe: 'Ana enviará el informe.', language: 'es' }]);
  t.session.push(say(0, 3));
  const first = await t.session.finish();
  assert.deepEqual(first, { original: null, english: 'Ana will send the report.', language: 'es' });
  const all = await t.session.complete();
  assert.deepEqual(all, { original: 'Ana enviará el informe.', english: 'Ana will send the report.', language: 'es' });
  assert.deepEqual(t.calls, ['detect 0', 'load multilingual', 'multilingual translate 0', 'multilingual transcribe 0']);
});

test('an unclear piece that is neither Hindi nor English goes to the language detection heard', async () => {
  const t = setup([{ scores: { es: 0.6, en: 0.1 }, hinglish: 'Buenos dias a todos.', translate: 'Good morning everyone.', transcribe: 'Buenos días a todos.', language: 'es' }], { hindi: true });
  t.session.push(say(0, 2));
  assert.equal((await t.session.finish()).english, 'Good morning everyone.');
  assert.ok(!t.calls.includes('english 0'));
});

test('one meeting may switch languages', async () => {
  const t = setup([
    { scores: { en: 0.98 }, english: 'Good morning.' },
    { scores: { hi: 0.9 }, hinglish: 'Report bhej do.' },
    { scores: { en: 0.98 }, english: 'Thanks all.' },
  ]);
  for (const id of [0, 1, 2]) {
    t.session.push(say(id));
    t.session.push(pause());
  }
  const r = await t.session.finish();
  assert.equal(r.original, 'Good morning. Report bhej do. Thanks all.');
  assert.equal(r.english, 'Good morning. Please send the report. Thanks all.');
  assert.equal(r.language, 'hinglish');
});

test('a failed pass keeps finished pieces, and retry completes the rest', async () => {
  let fail = true;
  const done: number[] = [];
  const s = createSession({
    models: {
      detect: async () => ({ en: 0.99 }),
      transcribe: async (pcm) => {
        const id = idOf(pcm);
        if (id === 1 && fail) throw new Error('transcribe: boom');
        done.push(id);
        return { text: `Line ${id}.`, language: 'en' };
      },
      ensure: async () => {},
      ready: () => true,
    },
    defaults: async () => {},
    picked: null,
    hindi: false,
  });
  s.push(say(0));
  s.push(pause());
  s.push(say(1, 2));
  await assert.rejects(s.finish(), /boom/);
  fail = false;
  assert.equal((await s.retry()).english, 'Line 0. Line 1.');
  assert.deepEqual(done, [0, 1]);
});

test('silence is not heard and gives no text', async () => {
  const t = setup([]);
  t.session.push(pause(4));
  const r = await t.session.finish();
  assert.equal(t.session.heard(), false);
  assert.equal(r.english, '');
  assert.deepEqual(t.calls, []);
});

test('cleanText drops non-speech tags and cut-off ellipses', () => {
  assert.equal(cleanText(' [BLANK_AUDIO] ...and send it. (music) '), 'and send it.');
  assert.equal(cleanText('We ship...'), 'We ship');
});
