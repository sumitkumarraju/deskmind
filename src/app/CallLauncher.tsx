import { useEffect } from 'react';
import { CALL_PARAM, isCallCode } from '../lib/call/protocol.ts';
import { openRecordForCall } from '../lib/ui.ts';

/** The browser extension opens /app?call=<code>: take the code out of the address and start recording. */
export function CallLauncher() {
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const code = params.get(CALL_PARAM);
    if (code === null) return;
    params.delete(CALL_PARAM);
    const q = params.toString();
    history.replaceState(history.state, '', location.pathname + (q ? `?${q}` : '') + location.hash);
    if (isCallCode(code)) openRecordForCall(code);
  }, []);
  return null;
}
