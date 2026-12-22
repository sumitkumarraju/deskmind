// The browser extension on the homepage: what it does, the panel beside a call, and how to install it.
import { DownloadSimple } from '@phosphor-icons/react';
import { motion } from 'motion/react';
import { ExtensionLink } from './ExtensionLink.tsx';
import { EXTENSION_ZIP, useExtensionOffer } from './extensionDownload.ts';
import { WorkspaceLink } from './WorkspaceLink.tsx';
import callDark from './extension-call-dark.webp';
import callLight from './extension-call-light.webp';

const reveal = {
  initial: { opacity: 0, transform: 'translateY(16px)' },
  whileInView: { opacity: 1, transform: 'translateY(0px)' },
  viewport: { once: true, amount: 0.2 },
  transition: { duration: 0.6, ease: [0.23, 1, 0.32, 1] as const },
};

const code = 'select-all font-mono text-[14px] text-ink';
const primary = 'press accent-glass inline-flex h-12 items-center justify-center gap-2 whitespace-nowrap px-6 text-[15px] font-medium';

const INSTALL = [
  <>Unzip the download and keep the folder.</>,
  <>
    Open <code className={code}>chrome://extensions</code>
  </>,
  <>Turn on Developer mode, at the top right.</>,
  <>Choose Load unpacked and pick the folder.</>,
];

export function ExtensionSection({ className = '' }: { className?: string }) {
  const offer = useExtensionOffer();
  return (
    <section id="extension" aria-labelledby="extension-title" className={`mx-auto max-w-7xl px-4 py-24 md:px-8 md:py-32 ${className}`}>
      <div className="grid items-center gap-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16">
        <motion.div {...reveal}>
          <h2 id="extension-title" className="max-w-[14ch] text-balance text-4xl font-semibold leading-[1.05] tracking-[-0.03em] md:text-5xl">
            Take it into your calls.
          </h2>
          <p className="mt-5 max-w-[42ch] text-[17px] leading-7 text-muted">
            The browser extension lists tasks beside Google Meet, Zoom or Teams while people talk. No account needed.
          </p>
          <div className="mt-7">
            {offer.state === 'ready' ? (
              <a className={primary} href={EXTENSION_ZIP} download>
                <DownloadSimple size={18} weight="bold" aria-hidden />
                Download the extension
              </a>
            ) : (
              <WorkspaceLink className={primary}>Open workspace</WorkspaceLink>
            )}
          </div>
          <p className="mt-4 max-w-[42ch] text-[14px] leading-5 text-muted">
            {offer.state === 'installed'
              ? 'The extension is in this browser. Click its icon on your next call.'
              : offer.state === 'unsupported'
                ? 'The extension needs Chrome, Edge or Brave on a computer. The workspace works here.'
                : offer.state === 'missing'
                  ? 'The download is not available on this address yet. The workspace can record a call too.'
                  : 'Not in the Chrome Web Store yet, so you install it by hand:'}
          </p>
          <ol className="mt-5 flex max-w-[44ch] flex-col divide-y divide-line border-y border-line text-[15px] leading-6">
            {INSTALL.map((step, i) => (
              <li key={i} className="grid grid-cols-[28px_1fr] py-2.5">
                <span className="font-mono text-[14px] text-accent-text">{i + 1}</span>
                <span>{step}</span>
              </li>
            ))}
          </ol>
          <ExtensionLink className="mt-5 inline-flex min-h-6 items-center text-[14px] font-medium leading-5 underline decoration-line-strong underline-offset-4 hover:decoration-ink">
            Edge, Brave and what it can access
          </ExtensionLink>
        </motion.div>
        <motion.div {...reveal}>
          <picture>
            <source srcSet={callDark} media="(prefers-color-scheme: dark)" />
            <img
              src={callLight}
              width={1600}
              height={1400}
              loading="lazy"
              alt="A demo call in a browser with the Deskmind panel beside it: a running timer, two questions to ask before hanging up, and the tasks heard so far."
              className="h-auto w-full rounded-2xl shadow-popover outline outline-1 outline-line"
            />
          </picture>
        </motion.div>
      </div>
    </section>
  );
}
