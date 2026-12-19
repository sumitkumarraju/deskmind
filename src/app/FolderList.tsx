import { cn } from '../lib/cn.ts';
import { folderCounts, tagColor } from '../lib/tags.ts';
import { setFolder, useUi } from '../lib/ui.ts';

// Sidebar "Folders": note tags with a colored dot and a note count (P-01, WSP-01).

const DOT: Record<number, string> = { 1: 'bg-tag-1', 2: 'bg-tag-2', 3: 'bg-tag-3', 4: 'bg-tag-4', 5: 'bg-tag-5' };
const MAX_FOLDERS = 8;

type Props = {
  notes: readonly { tags: readonly string[] }[];
  /** Called after the filter changes, so the shell can show the notes view. */
  onPick: (tag: string | null) => void;
  className?: string;
};

export function FolderList({ notes, onPick, className }: Props) {
  const { folder } = useUi();
  const folders = folderCounts(notes).slice(0, MAX_FOLDERS);
  if (!folders.length) return null;

  const pick = (tag: string | null) => {
    setFolder(tag);
    onPick(tag);
  };

  return (
    <section aria-labelledby="folders-heading" className={cn('flex flex-col gap-0.5', className)}>
      <div className="flex h-6 items-center justify-between px-3">
        <h2 id="folders-heading" className="text-[12px] font-medium leading-4 text-muted">
          Folders
        </h2>
        {folder && (
          <button
            type="button"
            onClick={() => pick(null)}
            className="press rounded text-[12px] leading-4 text-accent-text hover:underline"
          >
            Show all notes
          </button>
        )}
      </div>
      <ul className="flex flex-col gap-0.5">
        {folders.map(({ tag, count }) => {
          const on = folder === tag;
          return (
            <li key={tag}>
              <button
                type="button"
                aria-pressed={on}
                onClick={() => pick(on ? null : tag)}
                className={cn(
                  'press flex h-8 w-full items-center gap-2 rounded-lg px-3 text-left text-[14px] leading-5 transition-colors duration-[120ms]',
                  on ? 'bg-sunken text-ink' : 'text-muted hover:text-ink',
                )}
              >
                <span aria-hidden className={cn('size-2 shrink-0 rounded-full', DOT[tagColor(tag)])} />
                <span className="min-w-0 flex-1 truncate">{tag}</span>
                <span className="font-mono text-[12px] tabular-nums leading-4 text-muted">{count}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
