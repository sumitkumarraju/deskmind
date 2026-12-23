import { PageHeader } from './PageHeader.tsx';
import { WorkspaceLink } from './WorkspaceLink.tsx';

export function NotFoundPage() {
  return (
    <div className="sidebar-light flex min-h-dvh flex-col">
      <title>Page not found | Deskmind</title>
      <meta name="robots" content="noindex" />
      <PageHeader />
      <main className="mx-auto flex w-full max-w-7xl flex-1 flex-col items-start justify-center px-5 pb-20 pt-28 md:px-8">
        <h1 className="max-w-[14ch] text-balance text-[44px] font-semibold leading-[1.02] tracking-[-0.04em] md:text-[72px]">This page does not exist.</h1>
        <p className="mt-6 max-w-[46ch] text-pretty text-[17px] leading-7 text-muted">The address may be mistyped, or the page has moved. Your notes and tasks are safe in the workspace.</p>
        <div className="mt-8 flex flex-wrap gap-3">
          <WorkspaceLink className="press accent-glass inline-flex h-12 items-center justify-center whitespace-nowrap px-6 text-[15px] font-medium">Open workspace</WorkspaceLink>
          <a href="/" className="press liquid inline-flex h-12 items-center justify-center whitespace-nowrap rounded-full px-6 text-[15px] font-medium text-ink">
            Go to the home page
          </a>
        </div>
      </main>
    </div>
  );
}
