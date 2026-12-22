import { useCallback, useEffect, useRef, useState } from 'react';
import { openBridge, type CallBridge } from '../lib/call/bridge.ts';
import type { CallSnapshot } from '../lib/call/protocol.ts';
import { startTicker } from '../lib/call/ticker.ts';

type Commands = { start(streamId: string): void; stop(): void; discard(): void };

/**
 * Links the record dialog to the browser extension that opened it: runs the extension's commands
 * and shows its side panel the dialog's state five times a second, also from a background tab.
 */
export function useCallLink(code: string | null, snapshot: () => CallSnapshot, commands: Commands) {
  /** True until the extension hands over the call, or turns out not to have asked for one. */
  const [connecting, setConnecting] = useState(code !== null);
  const bridgeRef = useRef<CallBridge | null>(null);
  const latest = useRef({ snapshot, commands });
  useEffect(() => {
    latest.current = { snapshot, commands };
  });

  useEffect(() => {
    if (!code) return undefined;
    let stopTicker = () => {};
    // In the next task, so React's development double mount does not spend the one-time code.
    const open = window.setTimeout(() => {
      const bridge = openBridge(
        code,
        (m) => {
          if (m.type === 'start') {
            setConnecting(false);
            latest.current.commands.start(m.streamId);
            stopTicker = startTicker(() => bridgeRef.current?.publish(latest.current.snapshot()));
          } else latest.current.commands[m.type]();
        },
        () => setConnecting(false),
      );
      bridgeRef.current = bridge;
      if (!bridge) setConnecting(false);
    }, 0);
    return () => {
      window.clearTimeout(open);
      stopTicker();
      // Still open here means the recording was thrown away: done() has closed a finished one.
      bridgeRef.current?.close(true);
      bridgeRef.current = null;
    };
  }, [code]);

  /** The note exists: tell the panel and hang up. */
  const done = useCallback(() => {
    bridgeRef.current?.publish({ ...latest.current.snapshot(), phase: 'done', level: 0 });
    bridgeRef.current?.close();
    bridgeRef.current = null;
  }, []);

  return { connecting, done };
}
