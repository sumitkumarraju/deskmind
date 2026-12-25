import { ArrowRight, Play } from '@phosphor-icons/react';
import HalftoneWordmarkFooter from '../components/ui/halftone-wordmark-footer.tsx';
import { DemoLink } from './DemoLink.tsx';
import { ExtensionLink } from './ExtensionLink.tsx';
import { WorkspaceLink } from './WorkspaceLink.tsx';

const REPO = 'https://github.com/sumitkumarraju/deskmind';

// Always dark, in both themes, so its colors are fixed rather than theme tokens.
const anchor = (label: string, href: string) => ({
  key: label,
  node: (
    <a className="hw-a" href={href}>
      {label}
    </a>
  ),
});

const COLUMNS = [
  {
    title: 'Product',
    links: [anchor('How it works', '/#how'), anchor('Features', '/#features'), anchor('Try it', '/#try'), anchor('Launch film', '/#film')],
  },
  {
    title: 'Workspace',
    links: [
      { key: 'open', node: <WorkspaceLink className="hw-a">Open app</WorkspaceLink> },
      { key: 'extension', node: <ExtensionLink className="hw-a">Browser extension</ExtensionLink> },
      { key: 'demo', node: <DemoLink className="hw-a">Demo meeting</DemoLink> },
    ],
  },
  {
    title: 'Project',
    links: [anchor('Privacy', '/privacy'), anchor('Source code', REPO), anchor('License', `${REPO}/blob/master/LICENSE`), anchor('Credits', `${REPO}/blob/master/THIRD_PARTY_NOTICES.md`)],
  },
];

export function SiteFooter() {
  return (
    <HalftoneWordmarkFooter
      word="deskmind"
      heading="Run your next meeting through it."
      note="Create a free account, or try the demo without one. Your notes stay in this browser."
      actions={
        <>
          <WorkspaceLink className="press inline-flex min-h-11 items-center gap-2 rounded-full bg-[#eceef1] px-5 text-[15px] font-medium text-[#0a0a0b] hover:bg-white">
            Open the workspace
            <ArrowRight size={16} weight="bold" aria-hidden />
          </WorkspaceLink>
          <DemoLink className="press inline-flex min-h-11 items-center gap-2 rounded-full border border-[#6b7079] px-5 text-[15px] font-medium text-[#eceef1] hover:bg-white/10">
            <Play size={14} weight="fill" aria-hidden />
            Try the demo
          </DemoLink>
        </>
      }
      columns={COLUMNS}
      legal={
        <>
          <span>© 2026 Deskmind. Open source under MIT.</span>
          <a className="hw-a" href="#top">
            Back to top
          </a>
        </>
      }
    />
  );
}
