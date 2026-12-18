// Validates data/eval/*.gold.json against data/LABELING.md (sections 8 and 9)
// and checks that the eval corpus covers the phenomena the engine must handle.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const EVAL_DIR: string = join(dirname(fileURLToPath(import.meta.url)), '..', 'data', 'eval');

const FORMATS: readonly string[] = [
  'vtt', 'srt', 'vtt-like', 'timestamp-name', 'name-timestamp', 'zoom-live', 'meet', 'name-colon', 'plain',
];

interface GoldAction {
  text: string;
  title: string;
  owner: string | null;
  due: string | null;
  duePhrase: string | null;
  alsoAt?: string[];
}

interface GoldSpan {
  text: string;
}

interface Gold {
  id: string;
  file: string;
  format: string;
  asr: boolean;
  meetingDate: string;
  locale: string;
  roster: string[];
  actions: GoldAction[];
  decisions: GoldSpan[];
  questions: GoldSpan[];
}

interface Loaded {
  name: string;
  gold: Gold;
  transcript: string;
}

function isIsoDate(s: unknown): boolean {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number) as [number, number, number];
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function loadAll(): Loaded[] {
  if (!existsSync(EVAL_DIR)) return [];
  const out: Loaded[] = [];
  for (const name of readdirSync(EVAL_DIR).filter((f: string) => f.endsWith('.gold.json')).sort()) {
    const gold = JSON.parse(readFileSync(join(EVAL_DIR, name), 'utf8')) as Gold;
    const path = join(EVAL_DIR, gold.file);
    const transcript = existsSync(path) ? readFileSync(path, 'utf8') : '';
    out.push({ name, gold, transcript });
  }
  return out;
}

/** Returns [start, end) of a span that must occur exactly once. */
function uniqueSpan(where: string, transcript: string, text: unknown): [number, number] {
  assert.equal(typeof text, 'string', `${where}: text must be a string`);
  const s = text as string;
  assert.ok(s.trim().length > 0, `${where}: empty text`);
  const i = transcript.indexOf(s);
  assert.notEqual(i, -1, `${where}: not found in transcript: ${JSON.stringify(s)}`);
  assert.equal(i, transcript.lastIndexOf(s), `${where}: occurs more than once: ${JSON.stringify(s)}`);
  return [i, i + s.length];
}

/** Line index of a raw offset (each cue body is a single line in our transcripts). */
function lineOf(transcript: string, offset: number): number {
  let n = 0;
  for (let i = 0; i < offset; i++) if (transcript.charCodeAt(i) === 10) n++;
  return n;
}

test('gold files are valid', () => {
  for (const { name, gold, transcript } of loadAll()) {
    assert.ok(existsSync(join(EVAL_DIR, gold.file)), `${name}: missing transcript ${gold.file}`);
    assert.equal(gold.id + '.gold.json', name, `${name}: id must match file name`);
    assert.ok(isIsoDate(gold.meetingDate), `${name}: bad meetingDate ${gold.meetingDate}`);
    assert.ok(gold.locale === 'en-US' || gold.locale === 'en-GB', `${name}: bad locale`);
    assert.equal(typeof gold.asr, 'boolean', `${name}: asr must be boolean`);
    assert.ok(Array.isArray(gold.roster) && gold.roster.length > 0, `${name}: empty roster`);
    for (const r of gold.roster) assert.equal(typeof r, 'string', `${name}: roster entries must be strings`);
    assert.ok(FORMATS.includes(gold.format), `${name}: bad format ${gold.format}`);
    assert.ok(Array.isArray(gold.actions) && Array.isArray(gold.decisions) && Array.isArray(gold.questions), `${name}: missing arrays`);

    const spans: Array<[number, number, string]> = [];
    gold.actions.forEach((a: GoldAction, k: number) => {
      const where = `${name} actions[${k}]`;
      const [s, e] = uniqueSpan(where, transcript, a.text);
      spans.push([s, e, where]);
      assert.ok(typeof a.title === 'string' && a.title.trim().length > 0, `${where}: empty title`);
      assert.ok(a.owner === null || gold.roster.includes(a.owner), `${where}: owner ${a.owner} not in roster`);
      assert.ok(a.due === null || isIsoDate(a.due), `${where}: bad due ${a.due}`);
      assert.equal(a.due === null, a.duePhrase === null, `${where}: duePhrase must be null iff due is null`);
      if (a.duePhrase !== null) {
        assert.ok(a.text.toLowerCase().includes(a.duePhrase.toLowerCase()), `${where}: duePhrase ${JSON.stringify(a.duePhrase)} not in text`);
      }
      if (a.alsoAt !== undefined) {
        assert.ok(Array.isArray(a.alsoAt) && a.alsoAt.length > 0, `${where}: alsoAt must be a non-empty array when present`);
        a.alsoAt.forEach((t: string, j: number) => {
          const w = `${where}.alsoAt[${j}]`;
          const [s2, e2] = uniqueSpan(w, transcript, t);
          spans.push([s2, e2, w]);
        });
      }
    });
    gold.decisions.forEach((d: GoldSpan, k: number) => {
      const where = `${name} decisions[${k}]`;
      const [s, e] = uniqueSpan(where, transcript, d.text);
      spans.push([s, e, where]);
    });
    gold.questions.forEach((q: GoldSpan, k: number) => {
      const where = `${name} questions[${k}]`;
      const [s, e] = uniqueSpan(where, transcript, q.text);
      spans.push([s, e, where]);
    });

    spans.sort((x: [number, number, string], y: [number, number, string]) => x[0] - y[0]);
    for (let i = 1; i < spans.length; i++) {
      const prev = spans[i - 1]!;
      const cur = spans[i]!;
      assert.ok(cur[0] >= prev[1], `${name}: spans overlap: ${prev[2]} and ${cur[2]}`);
    }
  }
});

test('corpus coverage', () => {
  const all = loadAll();
  assert.ok(all.length >= 8, `need >= 8 gold files, have ${all.length}`);
  const formats = new Set<string>(all.map((l: Loaded) => l.gold.format));
  assert.ok(formats.size >= 6, `need >= 6 distinct formats, have ${formats.size}`);
  const asr = all.filter((l: Loaded) => l.gold.asr).length;
  assert.ok(asr >= 2, `need >= 2 asr transcripts, have ${asr}`);

  let actions = 0;
  let decisions = 0;
  let questions = 0;
  let repeated = 0;
  let sameLinePairs = 0;
  for (const { gold, transcript } of all) {
    actions += gold.actions.length;
    decisions += gold.decisions.length;
    questions += gold.questions.length;
    repeated += gold.actions.filter((a: GoldAction) => (a.alsoAt?.length ?? 0) > 0).length;
    const lines = gold.actions.map((a: GoldAction) => lineOf(transcript, transcript.indexOf(a.text)));
    const counts = new Map<number, number>();
    for (const l of lines) counts.set(l, (counts.get(l) ?? 0) + 1);
    for (const c of counts.values()) sameLinePairs += (c * (c - 1)) / 2;
  }
  assert.ok(actions >= 70, `need >= 70 actions, have ${actions}`);
  assert.ok(decisions >= 20, `need >= 20 decisions, have ${decisions}`);
  assert.ok(questions >= 25, `need >= 25 questions, have ${questions}`);
  assert.ok(repeated >= 4, `need >= 4 actions with alsoAt, have ${repeated}`);
  assert.ok(sameLinePairs >= 6, `need >= 6 same-line action pairs, have ${sameLinePairs}`);
});
