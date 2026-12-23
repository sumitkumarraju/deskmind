import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { accountKeys } from './accountData.ts';
import { resolveTheme, THEME_KEY } from './theme.ts';

test('follows the device until a mode is picked', () => {
  assert.equal(resolveTheme(null, true), 'dark');
  assert.equal(resolveTheme(null, false), 'light');
  assert.equal(resolveTheme('blue', true), 'dark');
});

test('a picked mode wins over the device', () => {
  assert.equal(resolveTheme('light', true), 'light');
  assert.equal(resolveTheme('dark', false), 'dark');
});

test('index.html sets the mode before first paint with the same key', () => {
  const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
  assert.ok(html.includes(`'${THEME_KEY}'`));
  assert.ok(html.indexOf('dataset.theme') < html.indexOf('<body>'));
});

test('signing out keeps the picked mode', () => {
  const keys = [THEME_KEY, 'deskmind:meta'];
  assert.deepEqual(accountKeys({ length: keys.length, key: (i) => keys[i] ?? null }), ['deskmind:meta']);
});
