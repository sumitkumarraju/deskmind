// Folder tags on a note (P-01: folders are simple note tags). Input is capped and normalized
// (T-3.2-06); tags render as React text only.
import { useId, useMemo, useRef, useState } from 'react';
import { Plus, X } from '@phosphor-icons/react';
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

export function NoteTags({ note }: { note: Note }) {
  const { notes } = useWorkspace();
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const listId = useId();
  const known = useMemo(() => folderCounts(notes).map((f) => f.tag).filter((t) => !note.tags.includes(t)), [notes, note.tags]);
  const full = note.tags.length >= MAX_TAGS;

  function commit() {
    const tag = normalizeTag(draft);
    if (tag && !note.tags.includes(tag)) setNoteTags(note.id, [...note.tags, tag]);
    setDraft('');
    setAdding(false);
    requestAnimationFrame(() => addButton.current?.focus());
  }

  function cancel() {
    setDraft('');
    setAdding(false);
    requestAnimationFrame(() => addButton.current?.focus());
  }

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1" aria-label="Folders" role="group">
      {note.tags.map((tag) => (
        <span key={tag} className="group/tag inline-flex h-6 items-center gap-1.5 text-[13px] leading-5 text-muted">
          <TagDot tag={tag} />
          <span className="max-w-[16ch] truncate">{tag}</span>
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
            ref={input}
            autoFocus
            aria-label="Folder name"
            list={listId}
            value={draft}
            maxLength={MAX_TAG_LEN}
            placeholder="Folder name"
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => (draft.trim() ? commit() : cancel())}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commit();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                cancel();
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
      ) : (
        !full && (
          <button
            ref={addButton}
            type="button"
            onClick={() => setAdding(true)}
            className="press inline-flex h-6 items-center -ml-1 gap-1 rounded-full px-2 text-[13px] leading-5 text-muted hover:bg-sunken hover:text-ink [@media(pointer:coarse)]:h-8"
          >
            <Plus size={12} aria-hidden />
            Add folder
          </button>
        )
      )}
    </div>
  );
}
