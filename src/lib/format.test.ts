import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatDue, formatDuration, formatListDate, isOverdue, plural, resultsHeader, wordCount } from './format.ts';

test('resultsHeader pluralizes each count', () => {
  assert.equal(resultsHeader(1, 0), '1 task and 0 decisions found');
  assert.equal(resultsHeader(3, 2), '3 tasks and 2 decisions found');
  assert.equal(resultsHeader(0, 1), '0 tasks and 1 decision found');
});

test('formatDue: today, tomorrow, else weekday day month', () => {
  assert.equal(formatDue('2026-12-18', '2026-12-18'), 'Today');
  assert.equal(formatDue('2026-12-19', '2026-12-18'), 'Tomorrow');
  assert.equal(formatDue('2026-12-25', '2026-12-18'), 'Fri 25 Dec');
  assert.equal(formatDue('2027-01-01', '2026-12-31'), 'Tomorrow');
});

test('isOverdue', () => {
  assert.equal(isOverdue('2026-12-17', '2026-12-18', false), true);
  assert.equal(isOverdue('2026-12-17', '2026-12-18', true), false);
  assert.equal(isOverdue(null, '2026-12-18', false), false);
  assert.equal(isOverdue('2026-12-18', '2026-12-18', false), false);
});

test('formatDuration', () => {
  assert.equal(formatDuration(252), '04:12');
  assert.equal(formatDuration(3730), '1:02:10');
  assert.equal(formatDuration(0), '00:00');
});

test('wordCount and plural', () => {
  assert.equal(wordCount('  a b\nc '), 3);
  assert.equal(wordCount('   '), 0);
  assert.equal(plural(1, 'word', 'words'), '1 word');
  assert.equal(plural(2, 'word', 'words'), '2 words');
});

test('formatListDate: same day shows time', () => {
  const now = new Date(2026, 11, 18, 20, 0);
  assert.equal(formatListDate(new Date(2026, 11, 18, 9, 5).toISOString(), now), '09:05');
});

test('formatListDate: same year shows day and month', () => {
  const now = new Date(2026, 11, 20, 20, 0);
  assert.equal(formatListDate(new Date(2026, 11, 18, 9, 5).toISOString(), now), '18 Dec');
});

test('formatListDate: older shows the year', () => {
  const now = new Date(2026, 11, 20, 20, 0);
  assert.equal(formatListDate(new Date(2025, 11, 18, 9, 5).toISOString(), now), '18 Dec 2025');
  assert.equal(formatListDate('not a date', now), '');
});
