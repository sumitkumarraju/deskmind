import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatRoute, parseRoute, type Route } from './routes.ts';

test('/app and /app/ are home', () => {
  assert.deepEqual(parseRoute('/app'), { view: 'home' });
  assert.deepEqual(parseRoute('/app/'), { view: 'home' });
});

test('note route without query', () => {
  assert.deepEqual(parseRoute('/app/notes/abc-123'), { view: 'note', id: 'abc-123', decisionStart: null, query: null });
});

test('note route with decision start and query', () => {
  assert.deepEqual(parseRoute('/app/notes/abc', '?d=42&q=pricing%20deck'), { view: 'note', id: 'abc', decisionStart: 42, query: 'pricing deck' });
});

test('invalid decision start is ignored', () => {
  for (const d of ['-3', 'x', '1.5', '']) {
    const r = parseRoute('/app/notes/abc', `?d=${d}`);
    assert.equal(r.view === 'note' && r.decisionStart, null, d);
  }
});

test('board route with and without task', () => {
  assert.deepEqual(parseRoute('/app/board', '?task=t1'), { view: 'board', taskId: 't1' });
  assert.deepEqual(parseRoute('/app/board'), { view: 'board', taskId: null });
  assert.deepEqual(parseRoute('/app/board/'), { view: 'board', taskId: null });
});

test('decisions route', () => {
  assert.deepEqual(parseRoute('/app/decisions'), { view: 'decisions' });
  assert.deepEqual(parseRoute('/app/profile'), { view: 'profile' });
  assert.equal(formatRoute({ view: 'profile' }), '/app/profile');
});

test('unknown paths are not-found', () => {
  assert.deepEqual(parseRoute('/app/nope'), { view: 'not-found', path: '/app/nope' });
  assert.deepEqual(parseRoute('/app/notes/'), { view: 'not-found', path: '/app/notes/' });
  assert.deepEqual(parseRoute('/app/notes/a/b'), { view: 'not-found', path: '/app/notes/a/b' });
});

test('ids are decoded and rejected when too long or containing a slash', () => {
  const r = parseRoute('/app/notes/' + encodeURIComponent('a b'));
  assert.equal(r.view === 'note' && r.id, 'a b');
  assert.equal(parseRoute('/app/notes/' + 'x'.repeat(101)).view, 'not-found');
  assert.equal(parseRoute('/app/notes/' + 'x'.repeat(100)).view, 'note');
  assert.equal(parseRoute('/app/notes/a%2Fb').view, 'not-found');
  assert.equal(parseRoute('/app/notes/%E0%A4%A').view, 'not-found');
  assert.equal(parseRoute('/app/board', '?task=' + 'x'.repeat(101)).view === 'board' && (parseRoute('/app/board', '?task=' + 'x'.repeat(101)) as { taskId: string | null }).taskId, null);
});

test('formatRoute round-trips every route', () => {
  const routes: Route[] = [
    { view: 'home' },
    { view: 'note', id: 'abc-123', decisionStart: null, query: null },
    { view: 'note', id: 'abc', decisionStart: 42, query: 'pricing deck' },
    { view: 'note', id: 'a b&c', decisionStart: 0, query: null },
    { view: 'note', id: 'n', decisionStart: null, query: 'x&y=z' },
    { view: 'board', taskId: null },
    { view: 'board', taskId: 't 1' },
    { view: 'decisions' },
  ];
  for (const r of routes) {
    const s = formatRoute(r);
    const q = s.indexOf('?');
    const parsed = q < 0 ? parseRoute(s) : parseRoute(s.slice(0, q), s.slice(q));
    assert.deepEqual(parsed, r, s);
  }
  assert.equal(formatRoute({ view: 'home' }), '/app');
  assert.equal(formatRoute({ view: 'board', taskId: null }), '/app/board');
});
