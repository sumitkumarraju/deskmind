import { Skeleton } from '../components/ui/Skeleton.tsx';

// Shown while the lazy Workspace chunk loads (UI-06, D-09). Route-aware so the layout does not jump.

function skeletonKind(pathname: string): 'board' | 'decisions' | 'notes' {
  if (pathname.startsWith('/app/board')) return 'board';
  if (pathname.startsWith('/app/decisions')) return 'decisions';
  return 'notes';
}

function CardSkeleton() {
  return (
    <div className="flex flex-col gap-3 rounded-xl bg-surface p-3">
      <Skeleton className="h-[14px] w-[80%]" />
      <div className="flex items-center gap-2">
        <Skeleton className="size-6 rounded-full" />
        <Skeleton className="h-3 w-16" />
        <Skeleton className="h-3 w-12" />
      </div>
    </div>
  );
}

function BoardSkeleton() {
  return (
    <div className="grid flex-1 grid-cols-1 gap-4 p-4 md:grid-cols-3 md:p-6">
      {[2, 1, 1].map((cards, c) => (
        <div key={c} className="flex flex-col gap-2 rounded-2xl bg-sunken p-3 max-md:[&:not(:first-child)]:hidden">
          <Skeleton className="h-4 w-20 bg-bg" />
          {Array.from({ length: cards }, (_, i) => (
            <CardSkeleton key={i} />
          ))}
        </div>
      ))}
    </div>
  );
}

function DecisionsSkeleton() {
  return (
    <div className="mx-auto flex w-full max-w-[800px] flex-col gap-8 px-4 py-6 md:px-6">
      <Skeleton className="h-5 w-32" />
      {[0, 1].map((g) => (
        <div key={g} className="flex flex-col gap-2">
          <Skeleton className="h-4 w-[40%]" />
          <Skeleton className="h-11 w-full" />
          <Skeleton className="h-11 w-[90%]" />
          <Skeleton className="h-11 w-[95%]" />
        </div>
      ))}
    </div>
  );
}

const WIDTHS: Record<number, string> = { 92: 'w-[92%]', 86: 'w-[86%]', 95: 'w-[95%]', 60: 'w-[60%]', 80: 'w-[80%]' };

function EditorLines() {
  return (
    <>
      {[92, 86, 95, 60, 80].map((w) => (
        <Skeleton key={w} className={`h-3 ${WIDTHS[w]}`} />
      ))}
    </>
  );
}

export function WorkspaceSkeleton() {
  const kind = skeletonKind(typeof location === 'undefined' ? '/app' : location.pathname);
  return (
    <div aria-busy="true" className="flex h-[100dvh] flex-col overflow-hidden lg:sidebar-light">
      <span className="sr-only">Loading workspace</span>
      {/* Mirrors the desktop sidebar and content sheet in Workspace.tsx so first paint does not jump. */}
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          <div className="hidden w-[248px] shrink-0 flex-col gap-2 p-3 lg:flex xl:w-[264px]">
            <Skeleton className="my-2.5 ml-2 h-4 w-32" />
            <Skeleton className="h-9 w-full" />
            <Skeleton className="mt-2 h-8 w-full" />
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
            <Skeleton className="mt-6 h-3 w-16" />
            <Skeleton className="mt-1 h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="mt-auto h-9 w-full" />
          </div>
          <div className="hidden w-16 shrink-0 flex-col items-center gap-3 border-r border-line py-3 md:flex lg:hidden">
            <Skeleton className="size-8" />
            <Skeleton className="size-8" />
            <Skeleton className="size-8" />
            <Skeleton className="size-8" />
          </div>
          <div className="h-14 shrink-0 md:hidden" />
          <div className="flex min-h-0 min-w-0 flex-1 flex-col lg:my-2 lg:mr-2 lg:rounded-2xl lg:border lg:border-line lg:bg-bg">
            {kind === 'board' ? <BoardSkeleton /> : kind === 'decisions' ? <DecisionsSkeleton /> : <NotesSkeletonWithLines />}
          </div>
        </div>
      </div>
    </div>
  );
}

function NotesSkeletonWithLines() {
  return (
    <div className="flex flex-1">
      <div className="flex w-full flex-col gap-1 p-2 md:w-[240px] md:border-r md:border-line lg:hidden">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="flex flex-col gap-2 p-3">
            <Skeleton className="h-3 w-[60%]" />
            <Skeleton className="h-2 w-[30%]" />
          </div>
        ))}
      </div>
      <div className="mx-auto hidden w-full max-w-[652px] flex-1 flex-col gap-4 p-4 md:flex lg:pt-22">
        <Skeleton className="h-7 w-[40%]" />
        <EditorLines />
      </div>
    </div>
  );
}
