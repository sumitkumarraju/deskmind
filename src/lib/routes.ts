// Pure parse/format for /app routes (D-11). Path and query are user-controlled: anything odd is not-found or null.

export type Route =
  | { view: 'home' }
  | { view: 'note'; id: string; decisionStart: number | null; query: string | null }
  | { view: 'board'; taskId: string | null }
  | { view: 'decisions' }
  | { view: 'profile' }
  | { view: 'not-found'; path: string };

const MAX_ID = 100;
const MAX_QUERY = 200;

function decodeId(raw: string | null): string | null {
  if (!raw) return null;
  let id: string;
  try {
    id = decodeURIComponent(raw);
  } catch {
    return null;
  }
  return id.length > 0 && id.length <= MAX_ID && !id.includes('/') ? id : null;
}

function cleanId(raw: string | null): string | null {
  return raw && raw.length <= MAX_ID && !raw.includes('/') ? raw : null;
}

export function parseRoute(pathname: string, search = ''): Route {
  const notFound: Route = { view: 'not-found', path: pathname };
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(search);
  } catch {
    params = new URLSearchParams();
  }
  if (pathname === '/app' || pathname === '/app/') return { view: 'home' };
  if (pathname === '/app/board' || pathname === '/app/board/') return { view: 'board', taskId: cleanId(params.get('task')) };
  if (pathname === '/app/decisions' || pathname === '/app/decisions/') return { view: 'decisions' };
  if (pathname === '/app/profile' || pathname === '/app/profile/') return { view: 'profile' };

  const m = /^\/app\/notes\/([^/]+)$/.exec(pathname);
  if (!m) return notFound;
  const id = decodeId(m[1]);
  if (!id) return notFound;
  const d = params.get('d');
  const decisionStart = d !== null && /^\d{1,9}$/.test(d) ? Number(d) : null;
  const q = params.get('q');
  const query = q !== null && q.trim() !== '' ? q.slice(0, MAX_QUERY) : null;
  return { view: 'note', id, decisionStart, query };
}

export function formatRoute(r: Route): string {
  switch (r.view) {
    case 'home':
      return '/app';
    case 'decisions':
      return '/app/decisions';
    case 'profile':
      return '/app/profile';
    case 'board':
      return r.taskId ? `/app/board?${new URLSearchParams({ task: r.taskId })}` : '/app/board';
    case 'note': {
      const p = new URLSearchParams();
      if (r.decisionStart !== null) p.set('d', String(r.decisionStart));
      if (r.query) p.set('q', r.query);
      const qs = p.toString();
      return `/app/notes/${encodeURIComponent(r.id)}${qs ? `?${qs}` : ''}`;
    }
    case 'not-found':
      return r.path;
  }
}
