import { useEffect, useRef, useState } from 'react';
import { Button } from '../components/ui/Button.tsx';
import { Dialog } from '../components/ui/Dialog.tsx';
import { navigate, useLocationKey } from '../lib/router.ts';
import { formatRoute } from '../lib/routes.ts';
import { loadDemoWorkspace, workspaceIsDisposable } from '../lib/store.ts';
import { toast } from '../lib/toast.ts';
import { consumeDemoRequest, requestAutoExtract, useUi } from '../lib/ui.ts';

const TITLE_ID = 'demo-title';

function load() {
  const id = loadDemoWorkspace();
  requestAutoExtract(id); // NotesView consumes it and runs extraction on this device
  navigate(formatRoute({ view: 'note', id, decisionStart: null, query: null }), { replace: true });
  toast({ text: 'Demo meeting loaded. Tasks are extracted on this device, nothing is uploaded.' });
}

/**
 * "Try the demo" (landing ?demo=1, empty workspace, palette). Loads the bilingual sample meeting
 * into the workspace, or asks first when the workspace holds the user's own notes or tasks.
 */
export function DemoLauncher() {
  const { demoPending } = useUi();
  const locationKey = useLocationKey();
  const [confirm, setConfirm] = useState(false);
  const keepRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let wanted = consumeDemoRequest();
    const params = new URLSearchParams(location.search);
    if (params.get('demo') === '1') {
      wanted = true;
      params.delete('demo');
      const q = params.toString();
      history.replaceState(history.state, '', location.pathname + (q ? `?${q}` : '') + location.hash);
    }
    if (!wanted) return;
    if (workspaceIsDisposable()) load();
    else setConfirm(true); // eslint-disable-line react-hooks/set-state-in-effect -- consume-once request
  }, [demoPending, locationKey]);

  return (
    <Dialog open={confirm} onClose={() => setConfirm(false)} labelledBy={TITLE_ID} size="sm" initialFocusRef={keepRef}>
      <h2 id={TITLE_ID} className="text-[20px] font-medium leading-6 tracking-[-0.01em] text-ink">
        Replace your workspace with the demo?
      </h2>
      <p className="mt-2 text-[14px] leading-5 text-muted">
        The demo loads a sample team and a Hindi and English meeting. Your own notes and tasks in this browser would be replaced. This cannot be undone.
      </p>
      <div className="mt-6 flex flex-wrap justify-end gap-2">
        <Button ref={keepRef} variant="secondary" onClick={() => setConfirm(false)}>
          Keep my workspace
        </Button>
        <Button
          variant="danger"
          onClick={() => {
            setConfirm(false);
            load();
          }}
        >
          Load the demo
        </Button>
      </div>
    </Dialog>
  );
}
