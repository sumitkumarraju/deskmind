import { useEffect } from 'react';
import { startTicker } from '../lib/call/ticker.ts';
import { dueMeeting, nextStart } from '../lib/schedule.ts';
import { getState, setPlan, useWorkspace } from '../lib/store.ts';
import { getUi, openRecordForMeeting } from '../lib/ui.ts';

const MINUTE = 60_000;
/** How long one tab keeps the claim, so the other open tabs have heard that the meeting started. */
const CLAIM_MS = 5000;

function startDue(): void {
  const note = dueMeeting(getState().notes, Date.now());
  // A recording in progress is never interrupted: the meeting starts when that is closed.
  if (!note?.plan || getUi().recordOpen) return;
  const { id, plan } = note;
  const open = () => {
    if (!getState().notes.some((n) => n.id === id && n.plan) || getUi().recordOpen) return;
    setPlan(id, null); // once only, whatever the person answers
    openRecordForMeeting({ id, mode: plan, auto: true });
    try {
      if (!document.hasFocus() && Notification.permission === 'granted') {
        const n = new Notification(note.title, { body: plan === 'mic' ? 'Recording is about to start.' : 'Time for your call. Open Deskmind to record it.', tag: id });
        n.onclick = () => {
          window.focus();
          n.close();
        };
      }
    } catch {
      // Notifications unavailable: the recorder is open in the tab.
    }
  };
  if (!navigator.locks) open();
  else
    void navigator.locks.request(`deskmind-meeting-${id}`, { ifAvailable: true }, async (lock) => {
      if (!lock) return;
      open();
      await new Promise((r) => setTimeout(r, CLAIM_MS));
    });
}

/** Opens the recorder when a planned meeting starts, while Deskmind is open in a tab. */
export function MeetingStarter() {
  const { notes } = useWorkspace();
  const waiting = notes.some((n) => n.plan !== undefined);
  useEffect(() => {
    if (!waiting) return undefined;
    // Page timers slow down in a background tab, so the last minute runs on a worker's clock.
    let stop: (() => void) | null = null;
    const check = () => {
      const now = Date.now();
      const next = nextStart(getState().notes, now);
      const close = dueMeeting(getState().notes, now) !== null || (next !== null && next - now < 2 * MINUTE);
      if (close && !stop) stop = startTicker(check);
      else if (!close && stop) {
        stop();
        stop = null;
      }
      startDue();
    };
    check();
    const timer = window.setInterval(check, MINUTE / 2);
    return () => {
      window.clearInterval(timer);
      stop?.();
    };
  }, [waiting]);
  return null;
}
