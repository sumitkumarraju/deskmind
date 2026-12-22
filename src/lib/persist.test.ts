import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  KEYS,
  SCHEMA_VERSION,
  isQuotaError,
  loadState,
  migrateV1,
  sanitizeState,
  writeAll,
  writeNote,
  type KV,
  type Note,
} from './persist.ts';

const fixture: unknown = JSON.parse(readFileSync(new URL('./__fixtures__/workspace-v1.json', import.meta.url), 'utf8'));

type FakeKV = KV & { map: Map<string, string>; throwOnSet: ((k: string) => unknown) | null };

function fakeKV(entries: Record<string, string> = {}): FakeKV {
  const map = new Map(Object.entries(entries));
  return {
    map,
    throwOnSet: null,
    getItem(k) {
      return map.has(k) ? (map.get(k) as string) : null;
    },
    setItem(k, v) {
      if (this.throwOnSet) throw this.throwOnSet(k);
      map.set(k, String(v));
    },
    removeItem(k) {
      map.delete(k);
    },
    key(i) {
      return [...map.keys()][i] ?? null;
    },
    get length() {
      return map.size;
    },
  };
}

function validState() {
  return {
    teamName: 'Team',
    members: ['Ann'],
    notes: [{ id: 'a', title: 'A', body: 'hello', createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-02T00:00:00.000Z', extraction: null }],
    tasks: [{ id: 't', title: 'Do it', status: 'todo', assignee: 'Ann', due: '2026-12-20', priority: 'high', sourceNoteId: 'a', position: 1, notes: 'x', createdAt: '2026-12-01T00:00:00.000Z' }],
  };
}

test('SCHEMA_VERSION is 4 and keys are namespaced', () => {
  assert.equal(SCHEMA_VERSION, 4);
  assert.equal(KEYS.v1, 'deskmind:workspace:v1');
  assert.equal(KEYS.notePrefix, 'deskmind:note:');
});

test('migrateV1 keeps notes and tasks and fills v2 fields', () => {
  const s = migrateV1(fixture);
  assert.ok(s);
  assert.equal(s.teamName, 'Northwind Product');
  assert.deepEqual(s.members, ['Priya', 'Tomas', 'Marco', 'Amara']);
  assert.deepEqual(s.notes.map((n) => n.id), ['n1', 'n2']);
  const raw = fixture as { notes: { title: string; body: string; createdAt: string }[] };
  s.notes.forEach((n, i) => {
    assert.equal(n.title, raw.notes[i].title);
    assert.equal(n.body, raw.notes[i].body);
    assert.equal(n.updatedAt, n.createdAt);
    assert.equal(n.extraction, null);
  });
  assert.equal(s.tasks.length, 3);
  for (const t of s.tasks) {
    assert.equal(t.notes, '');
    assert.deepEqual(t.blockedBy, []);
    assert.equal(typeof t.createdAt, 'string');
    assert.ok(!Number.isNaN(Date.parse(t.createdAt)));
  }
  assert.equal(s.tasks[0].sourceNoteId, 'n1');
  assert.equal(s.tasks[0].due, '2026-12-18');
});

test('migrateV1 returns null for non-objects', () => {
  assert.equal(migrateV1(null), null);
  assert.equal(migrateV1('x'), null);
  assert.equal(migrateV1([1, 2]), null);
});

test('sanitizeState drops malformed records and coerces fields', () => {
  const raw = validState() as Record<string, unknown> & ReturnType<typeof validState>;
  const notes: unknown[] = [...raw.notes, { title: 'no id', body: 'b', createdAt: '2026-12-01T00:00:00.000Z' }];
  const tasks: unknown[] = [
    ...raw.tasks,
    { id: 'b1', title: 'Blocked', status: 'blocked', assignee: null, due: null, priority: 'low', sourceNoteId: null, position: 2 },
    { id: 'p1', title: 'No priority', status: 'doing', assignee: null, due: 'tomorrow', sourceNoteId: null, position: 'x' },
  ];
  const s = sanitizeState({ ...raw, notes, tasks });
  assert.ok(s);
  assert.deepEqual(s.notes.map((n) => n.id), ['a']);
  assert.deepEqual(s.tasks.map((t) => t.id), ['t', 'p1']);
  const p1 = s.tasks[1];
  assert.equal(p1.priority, 'medium');
  assert.equal(p1.due, null);
  assert.equal(p1.position, 3); // index 2 in the raw array + 1
});

test('sanitizeState returns null for non-objects', () => {
  assert.equal(sanitizeState(null), null);
  assert.equal(sanitizeState(42), null);
  assert.equal(sanitizeState('state'), null);
  assert.equal(sanitizeState(undefined), null);
});

test('sanitizeState ignores __proto__ keys and builds plain objects', () => {
  const json = JSON.stringify(validState()).replace('"teamName"', '"__proto__":{"polluted":true},"teamName"');
  const parsed: unknown = JSON.parse(json.replace('"title":"A"', '"__proto__":{"evil":1},"title":"A"'));
  const s = sanitizeState(parsed);
  assert.ok(s);
  assert.equal(Object.getPrototypeOf(s), Object.prototype);
  assert.equal((s as unknown as Record<string, unknown>).polluted, undefined);
  assert.equal((s.notes[0] as unknown as Record<string, unknown>).evil, undefined);
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
  assert.deepEqual(Object.keys(s).sort(), ['members', 'notes', 'tasks', 'teamName']);
});

test('sanitizeState truncates note bodies over 5,000,000 chars', () => {
  const raw = validState();
  raw.notes[0].body = 'a'.repeat(5_000_050);
  const s = sanitizeState(raw);
  assert.ok(s);
  assert.equal(s.notes[0].body.length, 5_000_000);
});

test('sanitizeState validates extraction and drops oversized decision lists', () => {
  const raw = validState() as unknown as { notes: Record<string, unknown>[] };
  raw.notes[0].extraction = { bodyHash: 1, at: '2026-12-02T00:00:00.000Z', ms: 12, actionCount: 2, decisions: [{ text: 'We agreed', start: 0, end: 9, confidence: 0.9 }] };
  const ok = sanitizeState(raw);
  assert.ok(ok?.notes[0].extraction);
  assert.equal(ok.notes[0].extraction.decisions.length, 1);
  raw.notes[0].extraction = { bodyHash: 1, at: '2026-12-02T00:00:00.000Z', ms: 12, actionCount: 2, decisions: Array.from({ length: 501 }, () => ({ text: 'x', start: 0, end: 1, confidence: 1 })) };
  assert.equal(sanitizeState(raw)?.notes[0].extraction, null);
});

test('writeAll writes version, meta without bodies and one key per note', () => {
  const kv = fakeKV();
  const s = migrateV1(fixture);
  assert.ok(s);
  assert.equal(writeAll(kv, s), 'ok');
  assert.equal(kv.getItem(KEYS.version), '4');
  const meta = kv.getItem(KEYS.meta);
  assert.ok(meta);
  for (const n of s.notes) {
    assert.ok(!meta.includes(n.body.slice(0, 40)), 'meta must not contain note bodies');
    const stored = JSON.parse(kv.getItem(KEYS.notePrefix + n.id) as string) as { id: string; body: string };
    assert.equal(stored.id, n.id);
    assert.equal(stored.body, n.body);
  }
  assert.equal([...kv.map.keys()].filter((k) => k.startsWith(KEYS.notePrefix)).length, 2);
});

test('loadState migrates v1, writes v4 keys and removes v1', () => {
  const kv = fakeKV({ [KEYS.v1]: JSON.stringify(fixture) });
  const r = loadState(kv);
  assert.equal(r.issue, null);
  assert.ok(r.state);
  assert.equal(r.state.notes.length, 2);
  assert.equal(kv.getItem(KEYS.version), '4');
  assert.ok(kv.getItem(KEYS.meta));
  assert.ok(kv.getItem(KEYS.notePrefix + 'n1'));
  assert.equal(kv.getItem(KEYS.v1), null);
});

test('loadState keeps v1 when migration write fails', () => {
  const kv = fakeKV({ [KEYS.v1]: JSON.stringify(fixture) });
  kv.throwOnSet = () => new DOMException('full', 'QuotaExceededError');
  const r = loadState(kv);
  assert.ok(r.state, 'migrated state is still returned in memory');
  assert.ok(kv.getItem(KEYS.v1));
});

test('loadState reports migration-failed on corrupt v1 and keeps it', () => {
  const kv = fakeKV({ [KEYS.v1]: '{"teamName": "x", notes: [' });
  const r = loadState(kv);
  assert.deepEqual(r, { state: null, issue: 'migration-failed' });
  assert.equal(kv.getItem(KEYS.v1), '{"teamName": "x", notes: [');
});

test('loadState returns nothing for an empty store', () => {
  assert.deepEqual(loadState(fakeKV()), { state: null, issue: null });
});

test('loadState round-trips a state written with writeAll', () => {
  const kv = fakeKV();
  const s = sanitizeState(validState());
  assert.ok(s);
  s.notes[0].extraction = { bodyHash: 7, at: '2026-12-02T00:00:00.000Z', ms: 3, actionCount: 1, decisions: [{ text: 'We go', start: 0, end: 5, confidence: 0.8 }] };
  writeAll(kv, s);
  const r = loadState(kv);
  assert.equal(r.issue, null);
  assert.deepEqual(r.state, s);
});

test('loadState gives an empty body when a note key is missing', () => {
  const kv = fakeKV();
  const s = sanitizeState(validState());
  assert.ok(s);
  writeAll(kv, s);
  kv.removeItem(KEYS.notePrefix + 'a');
  const r = loadState(kv);
  assert.equal(r.state?.notes[0].body, '');
});

test('writeNote returns quota for QuotaExceededError and blocked for other throws', () => {
  const kv = fakeKV();
  const note: Note = { id: 'a', title: 'A', body: 'b', createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z', extraction: null, tags: [] };
  assert.equal(writeNote(kv, note), 'ok');
  kv.throwOnSet = () => new DOMException('full', 'QuotaExceededError');
  assert.equal(writeNote(kv, note), 'quota');
  kv.throwOnSet = () => new Error('SecurityError');
  assert.equal(writeNote(kv, note), 'blocked');
});

test('isQuotaError recognises Firefox names and legacy code 22', () => {
  assert.equal(isQuotaError(new DOMException('x', 'NS_ERROR_DOM_QUOTA_REACHED')), true);
  const coded = new DOMException('x', 'SomethingElse');
  Object.defineProperty(coded, 'code', { value: 22 });
  assert.equal(isQuotaError(coded), true);
  assert.equal(isQuotaError(new DOMException('x', 'SecurityError')), false);
  assert.equal(isQuotaError(new Error('QuotaExceededError')), false);
});

function v2Store(): Record<string, string> {
  const raw = validState();
  return {
    [KEYS.version]: '2',
    [KEYS.meta]: JSON.stringify({
      teamName: raw.teamName,
      members: raw.members,
      notes: raw.notes.map((n) => ({ id: n.id, title: n.title, createdAt: n.createdAt, updatedAt: n.updatedAt })),
      tasks: [...raw.tasks, { ...raw.tasks[0], id: 't2', title: 'Second' }],
    }),
    [KEYS.notePrefix + 'a']: JSON.stringify({ id: 'a', body: 'hello', extraction: null }),
  };
}

test('loadState upgrades a v2 store: blockedBy [] on every task, rewritten as v4, data kept', () => {
  const kv = fakeKV(v2Store());
  const r = loadState(kv);
  assert.equal(r.issue, null);
  assert.ok(r.state);
  assert.deepEqual(r.state.tasks.map((t) => [t.id, t.blockedBy]), [['t', []], ['t2', []]]);
  assert.equal(r.state.notes[0].body, 'hello');
  assert.equal(r.state.tasks[0].notes, 'x');
  assert.deepEqual(r.state.notes[0].tags, []);
  assert.equal(kv.getItem(KEYS.version), '4');
  const meta = JSON.parse(kv.getItem(KEYS.meta) as string) as { tasks: { blockedBy: string[] }[] };
  assert.deepEqual(meta.tasks.map((t) => t.blockedBy), [[], []]);
  assert.deepEqual(loadState(kv).state, r.state, 'v4 reload is identical');
});

test('loadState keeps v2 readable when the v4 rewrite fails', () => {
  const entries = v2Store();
  const kv = fakeKV(entries);
  kv.throwOnSet = () => new DOMException('full', 'QuotaExceededError');
  const r = loadState(kv);
  assert.ok(r.state, 'upgraded state still returned in memory');
  assert.equal(kv.getItem(KEYS.version), '2');
  assert.equal(kv.getItem(KEYS.meta), entries[KEYS.meta]);
});

function v3Store(): Record<string, string> {
  const raw = validState();
  return {
    [KEYS.version]: '3',
    [KEYS.meta]: JSON.stringify({
      teamName: raw.teamName,
      members: raw.members,
      notes: [
        ...raw.notes.map((n) => ({ id: n.id, title: n.title, createdAt: n.createdAt, updatedAt: n.updatedAt })),
        { id: 'b', title: 'B', createdAt: '2026-12-03T00:00:00.000Z', updatedAt: '2026-12-03T00:00:00.000Z' },
      ],
      tasks: [{ ...raw.tasks[0], blockedBy: [] }, { ...raw.tasks[0], id: 't2', title: 'Second', blockedBy: ['t'] }],
    }),
    [KEYS.notePrefix + 'a']: JSON.stringify({ id: 'a', body: 'hello', extraction: null }),
    [KEYS.notePrefix + 'b']: JSON.stringify({ id: 'b', body: 'second body', extraction: null }),
  };
}

test('loadState upgrades a v3 store: tags [] on every note, rewritten as v4, notes and tasks unchanged', () => {
  const entries = v3Store();
  const kv = fakeKV(entries);
  const r = loadState(kv);
  assert.equal(r.issue, null);
  assert.ok(r.state);
  assert.deepEqual(r.state.notes.map((n) => [n.id, n.body, n.tags]), [['a', 'hello', []], ['b', 'second body', []]]);
  assert.deepEqual(r.state.tasks.map((t) => [t.id, t.title, t.blockedBy, t.notes]), [['t', 'Do it', [], 'x'], ['t2', 'Second', ['t'], 'x']]);
  assert.equal(r.state.teamName, 'Team');
  assert.equal(kv.getItem(KEYS.version), '4');
  const meta = JSON.parse(kv.getItem(KEYS.meta) as string) as { notes: { tags: string[] }[] };
  assert.deepEqual(meta.notes.map((n) => n.tags), [[], []]);
  assert.equal(kv.getItem(KEYS.notePrefix + 'b'), JSON.stringify({ id: 'b', body: 'second body', extraction: null }));
  assert.deepEqual(loadState(kv).state, r.state, 'v4 reload is identical');
});

test('loadState keeps v3 readable when the v4 rewrite fails', () => {
  const entries = v3Store();
  const kv = fakeKV(entries);
  kv.throwOnSet = () => new DOMException('full', 'QuotaExceededError');
  const r = loadState(kv);
  assert.ok(r.state);
  assert.equal(kv.getItem(KEYS.version), '3');
  assert.equal(kv.getItem(KEYS.meta), entries[KEYS.meta]);
});

test('v4 round-trips note tags through writeAll and writeMeta', () => {
  const kv = fakeKV();
  const s = sanitizeState(validState());
  assert.ok(s);
  s.notes[0].tags = ['launch', 'product'];
  writeAll(kv, s);
  const meta = JSON.parse(kv.getItem(KEYS.meta) as string) as { notes: { tags: string[] }[] };
  assert.deepEqual(meta.notes[0].tags, ['launch', 'product']);
  assert.deepEqual(loadState(kv).state?.notes[0].tags, ['launch', 'product']);
});

test('sanitizeState cleans junk tags: non-strings, dupes, too long, cap 5', () => {
  const raw = validState() as unknown as { notes: Record<string, unknown>[] };
  raw.notes[0].tags = [1, null, ' Launch ', 'launch', 'x'.repeat(25), '', 'a', 'b', 'c', 'd', 'e', 'f'];
  assert.deepEqual(sanitizeState(raw)?.notes[0].tags, ['launch', 'a', 'b', 'c', 'd']);
  raw.notes[0].tags = 'launch';
  assert.deepEqual(sanitizeState(raw)?.notes[0].tags, []);
});

test('loadState never overwrites an unknown newer version', () => {
  const kv = fakeKV({ [KEYS.version]: '9', [KEYS.meta]: '{"future":true}' });
  assert.deepEqual(loadState(kv), { state: null, issue: 'migration-failed' });
  assert.equal(kv.getItem(KEYS.version), '9');
  assert.equal(kv.getItem(KEYS.meta), '{"future":true}');
});

test('sanitizeState cleans blockedBy: non-strings, self, unknown ids, duplicates, cap 20', () => {
  const raw = validState();
  const base = raw.tasks[0];
  const others = Array.from({ length: 25 }, (_, i) => ({ ...base, id: 'o' + i, title: 'Other ' + i }));
  const s = sanitizeState({
    ...raw,
    tasks: [
      { ...base, blockedBy: [42, null, 't', 'o1', 'o1', 'ghost', '', ' o2', 'o2'] },
      { ...base, id: 'big', blockedBy: others.map((o) => o.id) },
      { ...base, id: 'bad', blockedBy: 'o1' },
      ...others,
    ],
  });
  assert.ok(s);
  const byId = new Map(s.tasks.map((t) => [t.id, t]));
  assert.deepEqual(byId.get('t')?.blockedBy, ['o1', 'o2']);
  assert.equal(byId.get('big')?.blockedBy.length, 20);
  assert.deepEqual(byId.get('bad')?.blockedBy, []);
  assert.deepEqual(byId.get('o0')?.blockedBy, []);
});

test('a note as long as the largest import comes back whole', () => {
  const kv = fakeKV();
  const body = 'x'.repeat(2 * 1024 * 1024);
  const state = sanitizeState({ teamName: 'T', members: [], notes: [{ id: 'n1', title: 'Long', body, createdAt: '2026-12-01T10:00:00.000Z' }], tasks: [] });
  assert.ok(state);
  writeAll(kv, state);
  assert.equal(loadState(kv).state?.notes[0].body.length, body.length);
});
