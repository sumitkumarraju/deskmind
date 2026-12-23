// Folder tags on a note (P-01: folders are simple note tags). Input is capped and normalized
// (T-3.2-06); tags render as React text only.
import { useId, useMemo, useState } from 'react';
import { X } from '@phosphor-icons/react';
import { cn } from '../lib/cn.ts';
import { setNoteTags, useWorkspace, type Note } from '../lib/store.ts';
import { folderCounts, MAX_TAG_LEN, MAX_TAGS, normalizeTag, tagColor } from '../lib/tags.ts';

// Literal class names so Tailwind generates them.
const TAG_BG: Record<number, string> = { 1: 'bg-tag-1', 2: 'bg-tag-2', 3: 'bg-tag-3', 4: 'bg-tag-4', 5: 'bg-tag-5' };

function tagDotClass(tag: string): string {
  return TAG_BG[tagColor(tag)] ?? 'bg-tag-1';
}

export function TagDot({ tag, className }: { tag: string; className?: string }) {
  return <span aria-hidden className={cn('size-2 shrink-0 rounded-full', tagDotClass(tag), className)} />;
}

/** A note's folders. Adding one starts from the note's ⋯ menu; `onDone` puts focus back there. */
export function NoteTags({ note, adding, onDone }: { note: Note; adding: boolean; onDone(refocus: boolean): void }) {
  const { notes } = useWorkspace();
  const [draft, setDraft] = useState('');
  const listId = useId();
  const known = useMemo(() => folderCounts(notes).map((f) => f.tag).filter((t) => !note.tags.includes(t)), [notes, note.tags]);

  // `refocus` only when a key ended it: a click elsewhere keeps the focus it just chose.
  function finish(save: boolean, refocus: boolean) {
    const tag = save ? normalizeTag(draft) : '';
    if (tag && !note.tags.includes(tag) && note.tags.length < MAX_TAGS) setNoteTags(note.id, [...note.tags, tag]);
    setDraft('');
    onDone(refocus);
  }

  if (note.tags.length === 0 && !adding) return null;

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1" aria-label="Folders" role="group">
      {note.tags.map((tag) => (
        <span key={tag} className="group/tag inline-flex h-6 items-center gap-1.5 text-[13px] leading-5 text-muted">
          <TagDot tag={tag} />
          <span className="max-w-[16ch] truncate first-letter:uppercase">{tag}</span>
          <button
            type="button"
            aria-label={`Remove folder ${tag}`}
            onClick={() => setNoteTags(note.id, note.tags.filter((t) => t !== tag))}
            className="press relative grid size-5 place-items-center rounded-full text-muted hover:bg-sunken hover:text-ink [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:focus-visible:opacity-100 [@media(hover:hover)]:group-hover/tag:opacity-100 [@media(pointer:coarse)]:after:absolute [@media(pointer:coarse)]:after:-inset-3"
          >
            <X size={10} weight="bold" aria-hidden />
          </button>
        </span>
      ))}
      {adding ? (
        <>
          <input
            autoFocus
            aria-label="Folder name"
            list={listId}
            value={draft}
            maxLength={MAX_TAG_LEN}
            placeholder="Folder name"
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => finish(true, false)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                finish(true, true);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                finish(false, true);
              }
            }}
            className="h-6 w-36 rounded-full border border-line-strong bg-surface px-2 text-[16px] leading-4 text-ink outline-none placeholder:text-muted md:text-[12px]"
          />
          <datalist id={listId}>
            {known.map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>
        </>
      ) : null}
    </div>
  );
}
