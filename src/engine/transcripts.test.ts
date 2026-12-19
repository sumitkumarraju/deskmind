// Real-world transcript exports (invented people) from data/fixtures: Zoom cloud recording .vtt,
// Zoom .txt, Google Meet .txt and Teams .docx copy-paste. Speakers must become turn speakers so
// Talk time and owner detection work on imported files.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ingest } from './ingest.ts';
import { extractMeeting } from './extract.ts';
import { talkTime } from '../lib/insights.ts';
import { checkFile, prepareBody } from '../lib/importFile.ts';

const M = '2026-12-14'; // Monday
const PEOPLE = ['Nadia Brooks', 'Kenji Mori', 'Lucia Ferreira', 'Omar Haddad'];

function fixture(name: string): string {
  const raw = readFileSync(new URL(`../../data/fixtures/${name}`, import.meta.url), 'utf8');
  assert.deepEqual(checkFile(name, raw.length), { ok: true });
  const body = prepareBody(raw);
  assert.ok(body.ok);
  return body.body;
}

function owners(text: string) {
  return extractMeeting(text, { meetingDate: M, roster: [] }).actions.map((a) => ({ owner: a.owner, due: a.due, title: a.title }));
}

test('Zoom cloud .vtt: cue numbers and timings dropped, "Name: text" speakers, multi-line cues joined', () => {
  const text = fixture('zoom-cloud-recording.vtt');
  const { format, turns } = ingest(text);
  assert.equal(format, 'vtt');
  assert.equal(turns.length, 11);
  assert.deepEqual([...new Set(turns.map((t) => t.speaker))].sort(), [...PEOPLE].sort());
  assert.equal(turns[0].startSec, 1.32);
  // Cue 2 wraps over two lines: one turn, no cue number, no timing text.
  assert.equal(turns[1].speaker, 'Kenji Mori');
  assert.match(turns[1].text, /hard stop at half past,?\s+so let's keep it tight\.$/);
  assert.ok(turns.every((t) => !/-->|^\d+$/.test(t.text)));
  // Three wrapped lines in cue 8 stay with Kenji.
  assert.equal(turns[7].speaker, 'Kenji Mori');
  assert.match(turns[7].text, /I just need a review\.$/);
});

test('Zoom cloud .vtt: owners come from the speaker, Talk time sums to 100', () => {
  const text = fixture('zoom-cloud-recording.vtt');
  const acts = owners(text);
  const find = (re: RegExp) => acts.find((a) => re.test(a.title));
  assert.equal(find(/rollback script/)?.owner, 'Lucia Ferreira');
  assert.equal(find(/rollback script/)?.due, '2026-12-16');
  assert.equal(find(/sign off from finance/)?.owner, 'Omar Haddad');
  assert.equal(find(/sign off from finance/)?.due, '2026-12-18');
  assert.equal(find(/push notification bug/)?.owner, 'Kenji Mori');
  assert.equal(find(/push notification bug/)?.due, '2026-12-15');
  const r = extractMeeting(text, { meetingDate: M, roster: [] });
  assert.ok(r.decisions.some((d) => /move the launch to the fourteenth/.test(d.text)));
  const share = talkTime(r.turns);
  assert.equal(share.length, 4);
  assert.equal(share.reduce((a, s) => a + s.pct, 0), 100);
  assert.equal(share[0].speaker, 'Nadia Brooks');
});

test('Zoom .txt "[hh:mm:ss] Name: text" with a wrapped line', () => {
  const text = fixture('zoom-transcript.txt');
  const { format, turns } = ingest(text);
  assert.equal(format, 'timestamp-name');
  assert.deepEqual([...new Set(turns.map((t) => t.speaker))].sort(), [...PEOPLE].sort());
  assert.equal(turns[4].speaker, 'Omar Haddad');
  assert.match(turns[4].text, /drop the beta label everywhere\.$/);
  assert.equal(turns[4].startSec, 33);
  const acts = owners(text);
  assert.equal(acts.find((a) => /onboarding screens/.test(a.title))?.owner, 'Kenji Mori');
  assert.equal(acts.find((a) => /onboarding screens/.test(a.title))?.due, '2026-12-17');
  assert.equal(acts.find((a) => /empty state copy/.test(a.title))?.owner, 'Omar Haddad');
});

test('Google Meet .txt: title and attendees skipped, blocks of lines share a stamp, Talk time splits them', () => {
  const text = fixture('meet-transcript.txt');
  const { format, turns } = ingest(text);
  assert.equal(format, 'meet');
  assert.equal(turns.length, 5);
  assert.equal(turns[0].speaker, 'Nadia Brooks');
  assert.equal(turns[2].startSec, 72);
  const acts = owners(text);
  assert.equal(acts.find((a) => /final copy deck/.test(a.title))?.owner, 'Omar Haddad');
  assert.equal(acts.find((a) => /final copy deck/.test(a.title))?.due, '2026-12-21');
  // Several speakers share one stamp: nobody gets the whole block, nobody gets zero.
  const share = talkTime(turns);
  assert.equal(share.length, 4);
  assert.ok(share.every((s) => s.pct > 0 && s.pct < 80), JSON.stringify(share));
});

test('Teams .docx copied as text: timing line, name line, text line', () => {
  const text = fixture('teams-docx-copy.txt');
  const { format, turns } = ingest(text);
  assert.equal(format, 'vtt-like');
  assert.deepEqual(
    turns.map((t) => t.speaker),
    ['Nadia Brooks', 'Lucia Ferreira', 'Omar Haddad', 'Kenji Mori'],
  );
  const acts = owners(text);
  assert.equal(acts.find((a) => /export to PDF/.test(a.title))?.owner, 'Lucia Ferreira');
  assert.equal(acts.find((a) => /search indexing bug/.test(a.title))?.owner, 'Kenji Mori');
  assert.equal(acts.find((a) => /search indexing bug/.test(a.title))?.due, '2026-12-15');
});

test('a Teams .docx file itself is refused with copy-paste guidance', () => {
  assert.deepEqual(checkFile('Sprint planning.docx', 2048), { ok: false, problem: 'docx' });
});
