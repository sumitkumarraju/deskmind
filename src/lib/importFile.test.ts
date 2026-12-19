import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkFile, isCalendarFile, formatBytes, IMPORT_ACCEPT, IMPORT_EXTS, importMessage, MAX_IMPORT_BYTES, MAX_IMPORT_FILES, prepareBody, titleFromFile } from './importFile.ts';

test('constants', () => {
  assert.equal(MAX_IMPORT_BYTES, 2 * 1024 * 1024);
  assert.deepEqual([...IMPORT_EXTS], ['.txt', '.md', '.vtt', '.srt', '.ics']);
  assert.equal(MAX_IMPORT_FILES, 5);
  assert.equal(IMPORT_ACCEPT, '.txt,.md,.vtt,.srt,.ics,text/plain,text/vtt,text/calendar');
});

test('checkFile accepts known extensions case-insensitively', () => {
  assert.deepEqual(checkFile('notes.VTT', 100), { ok: true });
  assert.deepEqual(checkFile('a.srt', 1), { ok: true });
  assert.deepEqual(checkFile('a.md', 1), { ok: true });
});

test('checkFile rejects other types', () => {
  assert.deepEqual(checkFile('a.pdf', 10), { ok: false, problem: 'type' });
  assert.deepEqual(checkFile('README', 10), { ok: false, problem: 'type' });
  assert.deepEqual(checkFile('a.txt.exe', 10), { ok: false, problem: 'type' });
});

test('checkFile enforces the 2 MB limit', () => {
  assert.deepEqual(checkFile('a.txt', 2 * 1024 * 1024 + 1), { ok: false, problem: 'size' });
  assert.deepEqual(checkFile('a.txt', 2 * 1024 * 1024), { ok: true });
});

test('prepareBody strips BOM and CRLF and rejects blank text', () => {
  assert.deepEqual(prepareBody('\uFEFFhello\r\nworld'), { ok: true, body: 'hello\nworld' });
  assert.deepEqual(prepareBody('a\rb'), { ok: true, body: 'a\nb' });
  assert.deepEqual(prepareBody('  \n '), { ok: false, problem: 'empty' });
  assert.deepEqual(prepareBody('\uFEFF'), { ok: false, problem: 'empty' });
});

test('titleFromFile', () => {
  assert.equal(titleFromFile('weekly-sync_notes.final.vtt'), 'Weekly sync notes.final');
  assert.equal(titleFromFile('.txt'), 'Untitled note');
  assert.equal(titleFromFile('  __--.md'), 'Untitled note');
  assert.equal(titleFromFile('standup.txt'), 'Standup');
  assert.ok(titleFromFile('x'.repeat(300) + '.txt').length <= 120);
});

test('importMessage type, size and empty', () => {
  assert.equal(importMessage('type', 'a.pdf'), 'Can\'t import “a.pdf”. Use a .txt, .md, .vtt, .srt or calendar .ics file.');
  assert.equal(importMessage('size', 'big.txt', 3_200_000), '“big.txt” is 3.1 MB. The limit is 2 MB.');
  assert.equal(importMessage('empty', 'e.txt'), '“e.txt” is empty. Nothing to import.');
});

test('importMessage read and too-many', () => {
  assert.equal(importMessage('read', 'x.txt'), 'Couldn\'t read “x.txt”. Save it as plain text and try again.');
  assert.equal(importMessage('too-many', ''), 'Imported the first 5 files. Drop the rest separately.');
});

test('formatBytes', () => {
  assert.equal(formatBytes(839_680), '820 KB');
  assert.equal(formatBytes(1_468_006), '1.4 MB');
  assert.equal(formatBytes(500), '500 B');
});

test('checkFile points Word files at copy and paste', () => {
  assert.deepEqual(checkFile('Sprint planning.docx', 10), { ok: false, problem: 'docx' });
  assert.match(importMessage('docx', 'Sprint planning.docx'), /copy all the text/);
});

test('isCalendarFile', () => {
  assert.equal(isCalendarFile('work.ICS'), true);
  assert.equal(isCalendarFile('notes.txt'), false);
});
