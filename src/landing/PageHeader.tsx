import { Logo } from '../components/Logo.tsx';
import { ThemeToggle } from '../components/ThemeToggle.tsx';
import { Glass } from './Glass.tsx';
import { WorkspaceLink } from './WorkspaceLink.tsx';

/** The floating glass bar of the pages outside the landing (extension, privacy, not found). */
export function PageHeader() {
  return (
    <Glass as="header" className="glass-bar fixed inset-x-3 top-3 z-50 rounded-full md:inset-x-auto md:left-1/2 md:w-[min(1216px,calc(100vw-64px))] md:-translate-x-1/2">
      <div className="flex h-14 items-center justify-between pl-5 pr-1.5">
        <Logo className="min-h-11 max-[359px]:gap-0 max-[359px]:text-[0px]" />
        <ThemeToggle tooltip={false} className="ml-auto mr-1 size-11 rounded-full text-ink hover:bg-ink/5" />
        <WorkspaceLink className="press liquid inline-flex h-11 items-center whitespace-nowrap rounded-full px-5 text-[14px] font-medium">
          Open workspace
        </WorkspaceLink>
      </div>
    </Glass>
  );
}
