import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SESSION_KEY,
  clearSession,
  displayName,
  getSession,
  guardRedirect,
  isSignedIn,
  parseSession,
  safeNext,
  saveSession,
  workspaceTarget,
  type Stores,
} from './session.ts';

function memStore() {
  const m = new Map<string, string>();
  return {
    map: m,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
}
function stores() {
  const local = memStore();
  const session = memStore();
  return { local, session, s: { local, session } as Stores };
}

test('remembered sessions go to localStorage, others to sessionStorage', () => {
  const a = stores();
  saveSession({ name: ' Priya Shah ', remember: true }, a.s, 1000);
  assert.ok(a.local.map.has(SESSION_KEY));
  assert.ok(!a.session.map.has(SESSION_KEY));
  assert.deepEqual(getSession(a.s), { name: 'Priya Shah', createdAt: 1000, remember: true });

  saveSession({ name: 'Priya', remember: false }, a.s, 2000);
  assert.ok(!a.local.map.has(SESSION_KEY), 'switching to not-remembered clears the device copy');
  assert.deepEqual(getSession(a.s), { name: 'Priya', createdAt: 2000, remember: false });
});

test('stored value holds only name, createdAt and remember', () => {
  const a = stores();
  saveSession({ name: 'Priya', remember: true, password: 'x' } as never, a.s, 5);
  assert.deepEqual(Object.keys(JSON.parse(a.local.map.get(SESSION_KEY)!)).sort(), ['createdAt', 'name', 'remember']);
});

test('guest session (empty name) counts as signed in; clearSession signs out', () => {
  const a = stores();
  assert.equal(isSignedIn(a.s), false);
  saveSession({ name: '', remember: true }, a.s);
  assert.equal(isSignedIn(a.s), true);
  clearSession(a.s);
  assert.equal(isSignedIn(a.s), false);
  assert.equal(getSession({ local: null, session: null }), null);
});

test('malformed sessions read as signed out', () => {
  assert.equal(parseSession('nope'), null);
  assert.equal(parseSession(JSON.stringify({ name: 'a' })), null);
  assert.equal(parseSession(JSON.stringify([1])), null);
  assert.equal(parseSession(null), null);
});

test('displayName joins and trims', () => {
  assert.equal(displayName(' Priya ', ' Shah '), 'Priya Shah');
  assert.equal(displayName('', ''), '');
  assert.equal(displayName('a'.repeat(90), '').length, 80);
});

test('safeNext only allows workspace paths', () => {
  assert.equal(safeNext('/app/board?x=1'), '/app/board?x=1');
  assert.equal(safeNext('/app'), '/app');
  for (const bad of ['https://evil.test', '//evil.test', '/apple', '/login', '/app//evil', '/\\evil', null, '']) {
    assert.equal(safeNext(bad), '/app', String(bad));
  }
});

test('guard and CTA targets', () => {
  assert.equal(workspaceTarget(true), '/app');
  assert.equal(workspaceTarget(false), '/login?next=%2Fapp');
  assert.equal(guardRedirect('/app/board', '?f=1', false), '/login?next=%2Fapp%2Fboard%3Ff%3D1');
  assert.equal(guardRedirect('/app', '', true), null);
  assert.equal(guardRedirect('/login', '?next=%2Fapp%2Fboard', true), '/app/board');
  assert.equal(guardRedirect('/login', '?next=https%3A%2F%2Fevil.test', true), '/app');
  assert.equal(guardRedirect('/login', '', false), null);
  assert.equal(guardRedirect('/', '', false), null);
});
