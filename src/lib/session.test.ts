import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SESSION_KEY,
  clearSession,
  displayName,
  getAccount,
  getSession,
  guardRedirect,
  isSignedIn,
  openAsGuest,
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

test('stored value holds only name, createdAt and remember when no account is passed', () => {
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
  assert.equal(guardRedirect('/login', '?next=%2Fapp', true, false), null, 'a guest can sign up');
  assert.equal(guardRedirect('/app', '', true, false), null);
  assert.equal(guardRedirect('/', '', false), null);
});

test('old sessions without an account still parse; getAccount is null for them', () => {
  const raw = JSON.stringify({ name: 'Priya', createdAt: 1, remember: true });
  assert.deepEqual(parseSession(raw), { name: 'Priya', createdAt: 1, remember: true });
  const a = stores();
  a.local.map.set(SESSION_KEY, raw);
  assert.equal(getAccount(a.s), null);
  assert.equal(isSignedIn(a.s), true);
});

test('account sessions store exactly name, createdAt, remember and account; never a password', () => {
  const a = stores();
  saveSession({ name: 'Priya', remember: false, account: { userId: 'u-1', email: 'p@x.test' }, password: 'pw' } as never, a.s, 9);
  const stored = JSON.parse(a.session.map.get(SESSION_KEY)!);
  assert.deepEqual(Object.keys(stored).sort(), ['account', 'createdAt', 'name', 'remember']);
  assert.deepEqual(Object.keys(stored.account).sort(), ['email', 'userId']);
  assert.deepEqual(getAccount(a.s), { userId: 'u-1', email: 'p@x.test' });
  assert.equal(isSignedIn(a.s), true);
  clearSession(a.s);
  assert.equal(getAccount(a.s), null);
});

test('a malformed account reads as no account but keeps a valid device session', () => {
  const base = { name: 'P', createdAt: 1, remember: true };
  for (const account of [{ userId: 1, email: 'a' }, { userId: 'u', email: null }, { userId: 'u'.repeat(101), email: 'a' }, 'x', [1]]) {
    assert.deepEqual(parseSession(JSON.stringify({ ...base, account })), base, JSON.stringify(account));
  }
  assert.equal(parseSession(JSON.stringify({ name: 1, createdAt: 1, remember: true, account: { userId: 'u', email: 'e' } })), null);
});

test('openAsGuest starts a remembered guest on the workspace and sign-in pages only', () => {
  for (const path of ['/', '/extension', '/apple', '/login-help']) {
    const a = stores();
    openAsGuest(path, a.s);
    assert.equal(isSignedIn(a.s), false, path);
  }
  for (const path of ['/app', '/app/board', '/login', '/login/']) {
    const a = stores();
    openAsGuest(path, a.s);
    assert.equal(isSignedIn(a.s), true, path);
    assert.equal(getAccount(a.s), null, path);
    assert.ok(a.local.map.has(SESSION_KEY), path);
  }
  assert.equal(guardRedirect('/login', '?next=%2Fapp%2Fboard', true, true), '/app/board');
});

test('openAsGuest keeps an existing session', () => {
  const a = stores();
  saveSession({ name: 'Priya', remember: false }, a.s, 5);
  openAsGuest('/app', a.s);
  assert.equal(parseSession(a.session.map.get(SESSION_KEY)!)?.name, 'Priya');
  assert.equal(a.local.map.has(SESSION_KEY), false);
});

test('guardRedirect lets a password reset link open while signed in', () => {
  assert.equal(guardRedirect('/login', '?reset=1&token=abc', true, true), null);
  assert.equal(guardRedirect('/login', '?reset=1', true, true), '/app');
});
