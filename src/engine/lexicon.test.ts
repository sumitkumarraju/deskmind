import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as lex from './lexicon.ts';

const lists: Record<string, Iterable<string>> = {
  ABBREVIATIONS: lex.ABBREVIATIONS,
  MODALS: lex.MODALS,
  COMMIT_CUES: lex.COMMIT_CUES,
  REQUEST_CUES: lex.REQUEST_CUES,
  DECISION_CUES: lex.DECISION_CUES,
  URGENCY_CUES: lex.URGENCY_CUES,
  FILLERS: lex.FILLERS,
  ACTION_VERBS: lex.ACTION_VERBS,
  PRONOUNS_FIRST: lex.PRONOUNS_FIRST,
  PRONOUNS_TEAM: lex.PRONOUNS_TEAM,
  WH_WORDS: lex.WH_WORDS,
  SPEAKER_DENY: lex.SPEAKER_DENY,
};

test('every lexicon entry is lowercase and trimmed', () => {
  for (const [name, list] of Object.entries(lists)) {
    for (const w of list) {
      assert.equal(w, w.toLowerCase().trim(), `${name}: "${w}"`);
      assert.ok(w.length > 0, `${name}: empty entry`);
    }
  }
});

test('no duplicates within a list', () => {
  for (const [name, list] of Object.entries(lists)) {
    const seen = new Set<string>();
    for (const w of list) {
      assert.ok(!seen.has(w), `${name}: duplicate "${w}"`);
      seen.add(w);
    }
  }
});

test('abbreviations carry no trailing dot', () => {
  for (const a of lex.ABBREVIATIONS) assert.ok(!a.endsWith('.'), a);
});

test('ACTION_VERBS has at least 200 entries', () => {
  assert.ok(lex.ACTION_VERBS.length >= 200, `only ${lex.ACTION_VERBS.length}`);
});

test('required cue entries are present', () => {
  for (const w of ['send', 'review', 'fix', 'book', 'set up', 'follow up', 'reach out', 'loop in']) {
    assert.ok(lex.ACTION_VERBS.includes(w), w);
  }
  for (const w of ['dr', 'e.g', 'i.e', 'u.s', 'no', 'approx']) assert.ok(lex.ABBREVIATIONS.has(w), w);
  for (const w of ['action item', 'todo', 'note', 'decision', 'https']) assert.ok(lex.SPEAKER_DENY.has(w), w);
});
