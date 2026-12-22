import { afterEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { extensionInstalled, listenToExtension } from './site.ts';

type Fake = { sent: unknown[]; say(m: unknown): void; drop(): void };
const g = globalThis as unknown as { chrome?: unknown; document?: unknown };

function install() {
  const ports: Fake[] = [];
  let visible = () => {};
  g.document = { visibilityState: 'visible', addEventListener: (_: string, l: () => void) => (visible = l), removeEventListener: () => {} };
  g.chrome = {
    runtime: {
      connect: () => {
        let onMessage = (_m: unknown) => {};
        let onDrop = () => {};
        const f: Fake = { sent: [], say: (m) => onMessage(m), drop: () => onDrop() };
        ports.push(f);
        return {
          postMessage: (m: unknown) => f.sent.push(m),
          disconnect: () => {},
          onMessage: { addListener: (l: (m: unknown) => void) => (onMessage = l) },
          onDisconnect: { addListener: (l: () => void) => (onDrop = l) },
        };
      },
    },
  };
  return { ports, show: () => visible() };
}

afterEach(() => {
  delete g.chrome;
  delete g.document;
  mock.timers.reset();
});

test('a page without the extension: not installed, and nothing to listen to', async () => {
  g.document = { visibilityState: 'visible', addEventListener: () => {}, removeEventListener: () => {} };
  assert.equal(await extensionInstalled(), false);
  listenToExtension({ report: () => assert.fail(), show: () => 'ok' })();
});

test('requests are checked and answered on the same port', () => {
  const { ports } = install();
  const asked: (string | null)[] = [];
  let reports = 0;
  listenToExtension({ report: () => reports++, show: (id) => (asked.push(id), id === 'n1' ? 'ok' : 'gone') });
  ports[0].say({ type: 'report' });
  ports[0].say({ type: 'show', ask: 1, id: 'n1' });
  ports[0].say({ type: 'show', ask: 2, id: 'n2' });
  ports[0].say({ type: 'show', ask: 3, id: '../login' });
  ports[0].say({ type: 'start', streamId: 'x' });
  assert.equal(reports, 1);
  assert.deepEqual(asked, ['n1', 'n2']);
  assert.deepEqual(ports[0].sent, [
    { type: 'shown', ask: 1, result: 'ok' },
    { type: 'shown', ask: 2, result: 'gone' },
  ]);
});

test('the port reopens after the worker went idle, but a refused one is not tried in a loop', () => {
  mock.timers.enable({ apis: ['Date'] });
  const { ports, show } = install();
  const stop = listenToExtension({ report: () => {}, show: () => 'ok' });
  mock.timers.tick(30_000);
  ports[0].drop();
  assert.equal(ports.length, 2);
  ports[1].drop(); // closed at once: refused
  assert.equal(ports.length, 2);
  show(); // the user comes back to the tab
  assert.equal(ports.length, 3);
  stop();
  mock.timers.tick(30_000);
  ports[2].drop();
  assert.equal(ports.length, 3);
});
