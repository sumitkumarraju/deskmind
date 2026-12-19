// Test kit for the sync runner (04 review fixes): browser globals for store.ts, and an in-memory
// stand-in for the Data API client. Only *.test.ts files import this; the app never does.
import type { BackendClient } from './backend.ts';

export class MemStorage {
  private m = new Map<string, string>();
  constructor(init: Record<string, string> = {}) {
    for (const [k, v] of Object.entries(init)) this.m.set(k, v);
  }
  get length() {
    return this.m.size;
  }
  key(i: number) {
    return [...this.m.keys()][i] ?? null;
  }
  getItem(k: string) {
    return this.m.has(k) ? this.m.get(k)! : null;
  }
  setItem(k: string, v: string) {
    this.m.set(k, String(v));
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
  clear() {
    this.m.clear();
  }
  keys() {
    return [...this.m.keys()];
  }
}

/** Installs window, document, localStorage and sessionStorage before store.ts is imported. */
export function installBrowser(local: Record<string, string> = {}): { local: MemStorage; session: MemStorage } {
  const g = globalThis as Record<string, unknown>;
  const ls = new MemStorage(local);
  const ss = new MemStorage();
  for (const [k, v] of [
    ['localStorage', ls],
    ['sessionStorage', ss],
  ] as const) {
    Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
  }
  if (typeof g.addEventListener !== 'function') {
    g.addEventListener = () => {};
    g.removeEventListener = () => {};
  }
  g.window = globalThis;
  g.document = { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} };
  return { local: ls, session: ss };
}

type Row = Record<string, unknown>;
export type Op = { table: string; kind: 'select' | 'insert' | 'upsert' | 'update' | 'delete' | 'rpc'; payload?: unknown; filters?: [string, unknown][] };

const KEYS: Record<string, string[]> = {
  tasks: ['team_id', 'id'],
  decisions: ['team_id', 'local_key'],
  teams: ['id'],
  team_members: ['team_id', 'user_id'],
};

/**
 * A tiny Data API: from().select/insert/upsert/update with eq/gt/order/range, rpc and getSession.
 * `hold(table, kind)` returns a release function; the next matching request waits until it is called.
 */
export function fakeBackend(userId: string) {
  const db: Record<string, Row[]> = { teams: [], team_members: [], tasks: [], decisions: [] };
  const ops: Op[] = [];
  const holds: { table: string; kind: Op['kind']; gate: Promise<void> }[] = [];
  let clock = Date.parse('2026-12-19T10:00:00.000Z');
  // Runs once, right before the next write (a teammate's write landing between pull and push).
  const hooks: { beforeWrite: (() => void) | null } = { beforeWrite: null };
  const stamp = () => new Date((clock += 1000)).toISOString();

  function hold(table: string, kind: Op['kind']): () => void {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    holds.push({ table, kind, gate });
    return release;
  }

  async function gateFor(table: string, kind: Op['kind']) {
    const i = holds.findIndex((h) => h.table === table && h.kind === kind);
    if (i >= 0) {
      const [h] = holds.splice(i, 1);
      await h.gate;
    }
  }

  const sameKey = (table: string, a: Row, b: Row) => (KEYS[table] ?? ['id']).every((k) => a[k] === b[k]);

  function query(table: string) {
    let kind: Op['kind'] = 'select';
    let payload: unknown;
    let onConflict = '';
    const filters: [string, unknown][] = [];
    const gts: [string, string][] = [];
    let range: [number, number] | null = null;
    let single = false;
    let maybe = false;
    const q = {
      select() {
        return q;
      },
      insert(p: unknown) {
        kind = 'insert';
        payload = p;
        return q;
      },
      upsert(p: unknown, o?: { onConflict?: string }) {
        kind = 'upsert';
        payload = p;
        onConflict = o?.onConflict ?? '';
        return q;
      },
      update(p: unknown) {
        kind = 'update';
        payload = p;
        return q;
      },
      delete() {
        kind = 'delete';
        return q;
      },
      eq(c: string, v: unknown) {
        filters.push([c, v]);
        return q;
      },
      in(c: string, v: unknown[]) {
        filters.push([c, { in: v }]);
        return q;
      },
      gt(c: string, v: string) {
        gts.push([c, v]);
        return q;
      },
      order() {
        return q;
      },
      range(a: number, b: number) {
        range = [a, b];
        return q;
      },
      single() {
        single = true;
        return q;
      },
      maybeSingle() {
        maybe = true;
        return q;
      },
      then<R>(ok: (v: { data: unknown; error: { message: string; code?: string } | null; status: number }) => R, bad?: (e: unknown) => R) {
        return run().then(ok, bad);
      },
    };
    const match = (r: Row) =>
      filters.every(([c, v]) => (v && typeof v === 'object' && 'in' in (v as Row) ? ((v as { in: unknown[] }).in).includes(r[c]) : r[c] === v)) &&
      gts.every(([c, v]) => String(r[c]) > v);
    async function run() {
      ops.push({ table, kind, payload: payload === undefined ? undefined : structuredClone(payload), filters: [...filters] });
      await gateFor(table, kind);
      if (kind !== 'select' && hooks.beforeWrite) {
        const h = hooks.beforeWrite;
        hooks.beforeWrite = null;
        h();
      }
      const rows = db[table];
      if (kind === 'select') {
        let out = rows.filter(match).sort((a, b) => String(a.updated_at ?? '').localeCompare(String(b.updated_at ?? '')));
        if (range) out = out.slice(range[0], range[1] + 1);
        out = structuredClone(out);
        if (single || maybe) return { data: out[0] ?? null, error: null, status: 200 };
        return { data: out, error: null, status: 200 };
      }
      if (kind === 'insert' || kind === 'upsert') {
        const list = (Array.isArray(payload) ? payload : [payload]) as Row[];
        const out: Row[] = [];
        for (const p of list) {
          const row: Row = { ...p };
          if (table === 'teams') {
            row.id ??= crypto.randomUUID();
            row.join_code ??= 'ABCDEF1234';
            row.created_by = userId;
          }
          if (table === 'tasks' || table === 'decisions') {
            row.updated_at = stamp();
            row.deleted_at ??= null;
          }
          const i = rows.findIndex((r) => sameKey(table, r, row));
          if (i >= 0) {
            if (kind === 'insert') return { data: null, error: { message: 'duplicate key', code: '23505' }, status: 409 };
            rows[i] = { ...rows[i], ...row };
            out.push(rows[i]);
          } else {
            rows.push(row);
            out.push(row);
          }
        }
        void onConflict;
        const data = structuredClone(out);
        return { data: single ? data[0] : data, error: null, status: 201 };
      }
      if (kind === 'update') {
        const out: Row[] = [];
        for (let i = 0; i < rows.length; i++) {
          if (!match(rows[i])) continue;
          rows[i] = { ...rows[i], ...(payload as Row) };
          if (table === 'tasks' || table === 'decisions') rows[i].updated_at = stamp();
          out.push(rows[i]);
        }
        return { data: structuredClone(out), error: null, status: 200 };
      }
      if (kind === 'delete') {
        const keep = rows.filter((r) => !match(r));
        const gone = rows.filter(match);
        db[table] = keep;
        return { data: structuredClone(gone), error: null, status: 200 };
      }
      return { data: null, error: { message: 'unsupported' }, status: 400 };
    }
    return q;
  }

  const rpcs: Record<string, (args: Row) => { data: unknown; error: { message: string; code?: string } | null }> = {
    create_team(args) {
      const team = { id: crypto.randomUUID(), name: String(args.p_name ?? 'My team'), join_code: 'ABCDEF1234', created_by: userId };
      db.teams.push(team);
      db.team_members.push({ team_id: team.id, user_id: userId, display_name: String(args.p_display_name ?? ''), role: 'owner' });
      return { data: [{ id: team.id, name: team.name, join_code: team.join_code }], error: null };
    },
  };

  const client = {
    from: (t: string) => query(t),
    async rpc(name: string, args: Row) {
      ops.push({ table: name, kind: 'rpc', payload: args });
      await gateFor(name, 'rpc');
      const f = rpcs[name];
      return f ? { ...f(args), status: 200 } : { data: null, error: { message: 'no such function' }, status: 404 };
    },
    auth: {
      async getSession() {
        return { data: { session: { user: { id: userId } } }, error: null };
      },
      async signOut() {
        return { error: null };
      },
    },
  };

  /** Seeds a team this user belongs to. */
  function addTeam(id: string, name = 'Team') {
    db.teams.push({ id, name, join_code: 'JOIN' + id.slice(0, 6), created_by: userId });
    db.team_members.push({ team_id: id, user_id: userId, display_name: 'Me', role: 'owner' });
  }

  return { client: client as unknown as BackendClient, db, ops, hold, addTeam, stamp, hooks };
}

/** Polls until pred() is true (or throws after ms). */
export async function waitFor(pred: () => boolean, ms = 2000): Promise<void> {
  const end = Date.now() + ms;
  while (!pred()) {
    if (Date.now() > end) throw new Error('waitFor timed out');
    await new Promise((r) => setTimeout(r, 5));
  }
}

export const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
