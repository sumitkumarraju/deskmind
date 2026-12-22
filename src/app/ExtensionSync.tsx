import { useEffect } from 'react';
import { MAX_HISTORY, type WorkspaceInfo } from '../lib/call/protocol.ts';
import { tellExtension } from '../lib/call/site.ts';
import { getSession } from '../lib/session.ts';
import { getState, subscribeWorkspace, untouchedSample } from '../lib/store.ts';

const SETTLE_MS = 400;

function workspaceInfo(): WorkspaceInfo {
  const session = getSession();
  const sample = untouchedSample().noteIds;
  const notes = getState()
    .notes.filter((n) => !sample.has(n.id))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, MAX_HISTORY)
    .map((n) => ({ id: n.id, title: n.title, createdAt: n.createdAt, tasks: n.extraction?.actionCount ?? 0 }));
  const account = session?.account ? session.name || session.account.email : null;
  return { account, notes, keep: !session?.account || session.remember };
}

/**
 * Keeps the browser extension's history and sign-in in step with this workspace: titles, dates and
 * task counts, never the text of a meeting. Does nothing when the extension is not installed.
 */
export function ExtensionSync() {
  useEffect(() => {
    let last = '';
    let timer: number | undefined;
    const push = () => {
      const info = workspaceInfo();
      const key = JSON.stringify(info);
      if (key === last) return;
      last = key;
      void tellExtension({ type: 'workspace', info });
    };
    push();
    const stop = subscribeWorkspace(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(push, SETTLE_MS);
    });
    return () => {
      stop();
      window.clearTimeout(timer);
      push(); // signing out leaves the workspace: the extension follows
    };
  }, []);
  return null;
}
