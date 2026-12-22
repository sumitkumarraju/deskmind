import { useEffect, useState } from 'react';
import { DownloadSimple } from '@phosphor-icons/react';
import { Logo } from '../components/Logo.tsx';
import { callSupported } from '../lib/call/capture.ts';
import { Glass } from './Glass.tsx';
import { SiteFooter } from './SiteFooter.tsx';
import { WorkspaceLink } from './WorkspaceLink.tsx';
import panelDark from './extension-panel-dark.webp';
import panelLight from './extension-panel-light.webp';

const ZIP = '/extension/deskmind-extension.zip';

/** Written next to the zip by scripts/build-extension.ts. */
type Build = { origin: string; version: string; bytes: number };
type Download = { state: 'checking' } | { state: 'ready'; build: Build } | { state: 'missing' };

const STEPS = [
  {
    title: 'Click the icon on the call',
    text: 'Join Google Meet, Zoom or Teams in a browser tab, then click Deskmind in the toolbar. A panel opens beside the meeting.',
  },
  {
    title: 'Tell the others and start',
    text: 'Deskmind hears the tab and your microphone. Tasks, decisions and open questions appear while people talk.',
  },
  {
    title: 'Stop and review',
    text: 'The call becomes a note in your workspace. Check owners and dates, then send the tasks to the board.',
  },
];

const ADDRESSES = [
  { browser: 'Chrome', address: 'chrome://extensions' },
  { browser: 'Edge', address: 'edge://extensions' },
  { browser: 'Brave', address: 'brave://extensions' },
];

const ACCESS = [
  { name: 'The tab you click it on', text: 'Only that tab, only after your click. It cannot read other tabs or your history.' },
  { name: 'The sound of that tab', text: 'It goes straight to the Deskmind tab in the same browser. It is turned into text there and never uploaded.' },
  { name: 'The side panel', text: 'To show the tasks next to the call. Closing the panel does not stop the recording.' },
];

function useDownload(): Download {
  const [download, setDownload] = useState<Download>({ state: 'checking' });
  useEffect(() => {
    let live = true;
    fetch('/extension/build.json')
      .then((r) => r.json() as Promise<Build>)
      // A build made for another address would open the wrong site, so it is not offered.
      .then((build) => live && setDownload(build.origin === location.origin ? { state: 'ready', build } : { state: 'missing' }))
      .catch(() => live && setDownload({ state: 'missing' }));
    return () => {
      live = false;
    };
  }, []);
  return download;
}

const primary = 'press accent-glass inline-flex h-12 items-center justify-center gap-2 whitespace-nowrap px-6 text-[15px] font-medium';
const secondary = 'press liquid inline-flex h-12 items-center justify-center whitespace-nowrap rounded-full px-6 text-[15px] font-medium text-ink';

function Actions({ supported, download }: { supported: boolean; download: Download }) {
  if (!supported || download.state === 'missing') {
    return (
      <>
        <p className="mt-8 max-w-[44ch] text-[15px] font-medium leading-6">
          {supported
            ? 'The download is not available on this address yet. You can still record a call from the workspace.'
            : 'The extension needs Chrome, Edge or Brave on a computer. In this browser, open the workspace to record with the microphone or import a transcript.'}
        </p>
        <WorkspaceLink className={`${primary} mt-5`}>Open workspace</WorkspaceLink>
      </>
    );
  }
  return (
    <>
      <div className="mt-8 flex flex-wrap gap-3">
        <a className={primary} href={ZIP} download>
          <DownloadSimple size={18} weight="bold" aria-hidden />
          Download the extension
        </a>
        <WorkspaceLink className={secondary}>Open workspace</WorkspaceLink>
      </div>
      <p className="mt-4 min-h-5 text-[14px] leading-5 text-muted">
        {download.state === 'ready' && `Version ${download.build.version}, ${Math.round(download.build.bytes / 1024)} KB. `}
        Not in the Chrome Web Store: you load it yourself, in about a minute.
      </p>
    </>
  );
}

export function ExtensionPage() {
  const [supported] = useState(callSupported);
  const download = useDownload();

  useEffect(() => {
    const before = document.title;
    document.title = 'Deskmind for calls';
    return () => {
      document.title = before;
    };
  }, []);

  return (
    <div id="top" className="overflow-x-clip">
      <Glass as="header" className="glass-bar fixed inset-x-3 top-3 z-50 rounded-full md:inset-x-auto md:left-1/2 md:w-[min(1216px,calc(100vw-64px))] md:-translate-x-1/2">
        <div className="flex h-14 items-center justify-between pl-5 pr-1.5">
          <Logo className="min-h-11" />
          <WorkspaceLink className="press liquid inline-flex h-11 items-center whitespace-nowrap rounded-full px-5 text-[14px] font-medium">
            Open workspace
          </WorkspaceLink>
        </div>
      </Glass>

      <main>
        <section className="sidebar-light">
          <div className="mx-auto grid max-w-7xl items-center gap-12 px-5 pb-16 pt-28 md:px-8 lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-20 lg:pb-24 lg:pt-32">
            <div>
              <h1 className="max-w-[13ch] text-balance text-[44px] font-semibold leading-[1.02] tracking-[-0.04em] md:text-[72px]">
                Tasks appear beside the call.
              </h1>
              <p className="mt-6 max-w-[46ch] text-pretty text-[17px] leading-7 text-muted md:text-[19px] md:leading-8">
                Deskmind for calls records the meeting in your browser tab, both sides of it, and writes down who promised what. The audio stays on your computer.
              </p>
              <Actions supported={supported} download={download} />
            </div>
            <picture className="mx-auto w-full max-w-[360px] lg:max-w-none">
              <source srcSet={panelDark} media="(prefers-color-scheme: dark)" />
              <img
                src={panelLight}
                width={800}
                height={1440}
                alt="The Deskmind side panel during a call: a running timer, a level meter, the tasks heard so far with owners and dates, and questions to ask before hanging up."
                className="h-auto w-full rounded-[20px] shadow-popover outline outline-1 outline-line"
              />
            </picture>
          </div>
        </section>

        <section aria-labelledby="ext-how" className="mx-auto max-w-7xl px-5 py-20 md:px-8 md:py-28">
          <h2 id="ext-how" className="text-[30px] font-semibold leading-tight tracking-[-0.03em] md:text-[40px]">
            How a call goes
          </h2>
          <ol className="mt-10 grid gap-10 md:grid-cols-3 md:gap-12">
            {STEPS.map((s, i) => (
              <li key={s.title} className="border-t border-line-strong pt-5">
                <span className="font-mono text-[14px] leading-5 text-accent-text">{i + 1}</span>
                <h3 className="mt-3 text-[19px] font-medium leading-6 tracking-[-0.015em]">{s.title}</h3>
                <p className="mt-2 max-w-[38ch] text-[15px] leading-6 text-muted">{s.text}</p>
              </li>
            ))}
          </ol>
        </section>

        <section aria-labelledby="ext-install" className="bg-sunken">
          <div className="mx-auto grid max-w-7xl gap-10 px-5 py-20 md:px-8 md:py-28 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:gap-20">
            <div>
              <h2 id="ext-install" className="text-[30px] font-semibold leading-tight tracking-[-0.03em] md:text-[40px]">
                Install it by hand
              </h2>
              <p className="mt-4 max-w-[40ch] text-[15px] leading-6 text-muted">
                Because it does not come from a store, the browser asks you to turn on Developer mode, and it will not update by itself. To update, download it again and replace the folder.
              </p>
            </div>
            <ol className="flex flex-col divide-y divide-line text-[16px] leading-6">
              <Install n={1} title="Unzip the download">
                Keep the folder somewhere permanent. The browser runs the extension from it.
              </Install>
              <Install n={2} title="Open the extensions page">
                Type the address for your browser:
                <span className="mt-3 grid grid-cols-[max-content_1fr] gap-x-6 gap-y-1.5">
                  {ADDRESSES.map((a) => (
                    <span key={a.browser} className="contents">
                      <span className="text-ink">{a.browser}</span>
                      <code className="select-all font-mono text-[14px] text-ink">{a.address}</code>
                    </span>
                  ))}
                </span>
              </Install>
              <Install n={3} title="Turn on Developer mode">
                The switch is at the top right in Chrome and Brave, and in the left-hand menu in Edge.
              </Install>
              <Install n={4} title="Choose Load unpacked">
                Pick the <code className="font-mono text-[14px] text-ink">deskmind-extension</code> folder. Then pin Deskmind from the puzzle icon, so it is one click away in a call.
              </Install>
            </ol>
          </div>
        </section>

        <section aria-labelledby="ext-access" className="mx-auto grid max-w-7xl gap-10 px-5 py-20 md:px-8 md:py-28 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:gap-20">
          <div>
            <h2 id="ext-access" className="text-[30px] font-semibold leading-tight tracking-[-0.03em] md:text-[40px]">
              What it can use
            </h2>
            <p className="mt-4 max-w-[40ch] text-[15px] leading-6 text-muted">
              A call in the Zoom or Teams desktop app is out of its reach. Join from the browser instead. Always tell people before you record them.
            </p>
          </div>
          <dl className="flex flex-col divide-y divide-line">
            {ACCESS.map((a) => (
              <div key={a.name} className="py-5 first:pt-0">
                <dt className="text-[17px] font-medium leading-6 tracking-[-0.01em]">{a.name}</dt>
                <dd className="mt-1 max-w-[56ch] text-[15px] leading-6 text-muted">{a.text}</dd>
              </div>
            ))}
          </dl>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}

function Install({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <li className="grid grid-cols-[28px_1fr] py-5 first:pt-0">
      <span className="font-mono text-[14px] leading-6 text-accent-text">{n}</span>
      <div>
        <h3 className="font-medium tracking-[-0.01em]">{title}</h3>
        <div className="mt-1 max-w-[56ch] text-[15px] text-muted">{children}</div>
      </div>
    </li>
  );
}
