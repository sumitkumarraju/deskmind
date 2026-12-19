import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  closePalette,
  closeRecord,
  consumeAutoExtract,
  consumeImportRequest,
  getUi,
  openPalette,
  openRecord,
  requestAutoExtract,
  requestImport,
  setFolder,
  subscribeUi,
  togglePalette,
} from './ui.ts';

test('import request is consumed once', () => {
  assert.equal(consumeImportRequest(), false);
  requestImport();
  requestImport();
  assert.equal(consumeImportRequest(), true);
  assert.equal(consumeImportRequest(), false);
});

test('auto-extract is consumed once for the matching note only', () => {
  requestAutoExtract('n1');
  assert.equal(consumeAutoExtract('n2'), false);
  assert.equal(consumeAutoExtract('n1'), true);
  assert.equal(consumeAutoExtract('n1'), false);
});

test('palette and record flags notify and replace the snapshot', () => {
  let calls = 0;
  const off = subscribeUi(() => calls++);
  const before = getUi();
  openPalette();
  assert.equal(getUi().paletteOpen, true);
  assert.notEqual(getUi(), before);
  const same = getUi();
  openPalette();
  assert.equal(getUi(), same, 'no-op keeps identity');
  togglePalette();
  assert.equal(getUi().paletteOpen, false);
  togglePalette();
  closePalette();
  openRecord();
  assert.equal(getUi().recordOpen, true);
  closeRecord();
  assert.equal(getUi().recordOpen, false);
  off();
  assert.equal(calls, 6);
});

test('folder filter is set, deduped and cleared', () => {
  assert.equal(getUi().folder, null);
  let calls = 0;
  const off = subscribeUi(() => calls++);
  setFolder('launch');
  setFolder('launch');
  assert.equal(getUi().folder, 'launch');
  assert.equal(calls, 1);
  setFolder(null);
  assert.equal(getUi().folder, null);
  assert.equal(calls, 2);
  off();
});
