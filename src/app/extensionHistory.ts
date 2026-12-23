// What this workspace tells the browser extension: the latest meetings and who is signed in, never the
// text of a meeting. The workspace is the only source; the extension just shows its last report.
import { MAX_HISTORY, SIGNED_OUT, type ShowResult, type WorkspaceInfo } from '../lib/call/protocol.ts';
import { listenToExtension, tellExtension } from '../lib/call/site.ts';
import { heldLockNames, orphanedEphemeralOwner } from '../lib/accountData.ts';
import { hiddenNotes, rememberKept } from '../lib/keptNotes.ts';
import { navigate } from '../lib/router.ts';
import { formatRoute } from '../lib/routes.ts';
import { getSession } from '../lib/session.ts';
import { getState, subscribeWorkspace, untouchedSample } from '../lib/store.ts';
import { getUi } from '../lib/ui.ts';

const SETTLE_MS = 400;
/** Set from the moment someone signs out, so no late report can bring their list back. */
let leaving = false;

function storage(): Storage | null {
  try {
    return localStorage;
  } catch {
    return null;
  }
}

function report(): WorkspaceInfo {
  const session = getSession();
  if (leaving || !session) return SIGNED_OUT;
  const kv = storage();
  const skip = untouchedSample().noteIds;
  if (kv) for (const id of hiddenNotes(kv, session.account?.userId ?? null)) skip.add(id);
  const notes = getState()
    .notes.filter((n) => !skip.has(n.id))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, MAX_HISTORY)
    .map((n) => ({ id: n.id, title: n.title, createdAt: n.createdAt, tasks: n.extraction?.actionCount ?? 0 }));
  return { open: true, account: session.account ? session.name || session.account.email : null, notes, keep: !session.account || session.remember };
}

/** First thing at sign-out, before any network call. `keep`: the account's notes stay in this browser. */
export function forgetInExtension(keep: boolean): void {
  const kv = storage();
  const userId = getSession()?.account?.userId;
  if (keep && kv && userId) rememberKept(kv, userId, getState().notes.map((n) => n.id));
  leaving = true;
  void tellExtension({ type: 'workspace', info: SIGNED_OUT });
}

function show(id: string | null): ShowResult {
  if (getUi().recordOpen) return 'busy';
  if (id === null) {
    navigate(formatRoute({ view: 'profile' }));
    return 'ok';
  }
  if (!getState().notes.some((n) => n.id === id)) return 'gone';
  navigate(formatRoute({ view: 'note', id, decisionStart: null, query: null }));
  return 'ok';
}

/** Keeps the extension in step with this workspace while it is open. Does nothing without the extension. */
export function linkExtension(): () => void {
  leaving = false;
  let last = '';
  let timer: number | undefined;
  let stopped = false;
  let ready = false;
  const push = (force = false) => {
    if (!ready && !stopped) return;
    const info = report();
    const key = JSON.stringify(info);
    if (key === last && !force) return;
    last = key;
    void tellExtension({ type: 'workspace', info });
  };
  // A not-remembered account's leftovers are cleared just after this tab starts (HI-02): wait for that.
  void heldLockNames().then((held) => {
    const kv = storage();
    if (stopped) return;
    ready = true;
    if (!kv || !orphanedEphemeralOwner(kv, getSession()?.account?.userId ?? null, held)) push();
  });
  const unsubscribe = subscribeWorkspace(() => {
    window.clearTimeout(timer);
    timer = window.setTimeout(push, SETTLE_MS);
  });
  const unlisten = listenToExtension({ report: () => push(true), show });
  return () => {
    stopped = true;
    unsubscribe();
    window.clearTimeout(timer);
    push();
    unlisten();
  };
}
