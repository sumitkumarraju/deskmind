import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { ArrowUpRight, Trash, X } from '@phosphor-icons/react';
import { Button } from '../components/ui/Button.tsx';
import { Combobox } from '../components/ui/Combobox.tsx';
import { Drawer } from '../components/ui/Drawer.tsx';
import { IconButton } from '../components/ui/IconButton.tsx';
import { SaveIndicator } from '../components/ui/SaveIndicator.tsx';
import { Segmented } from '../components/ui/Segmented.tsx';
import { todayIso } from '../engine/dates.ts';
import type { Priority } from '../engine/types.ts';
import { toColumns } from '../lib/board.ts';
import { cn } from '../lib/cn.ts';
import { formatDue } from '../lib/format.ts';
import { navigate } from '../lib/router.ts';
import { deleteTask, getState, reorderColumn, restoreDeleted, updateTask, useSaveStatus, type Note, type Status, type Task } from '../lib/store.ts';
import { toast } from '../lib/toast.ts';

type Props = { task: Task | null; members: string[]; notes: Note[]; onClose(): void };

type Patch = Partial<Pick<Task, 'title' | 'assignee' | 'due' | 'priority' | 'notes'>>;

const SAVE_DEBOUNCE_MS = 400;
const MAX_NOTES = 20_000;

const STATUS_OPTIONS = [
  { value: 'todo', label: 'To do' },
  { value: 'doing', label: 'Doing' },
  { value: 'done', label: 'Done' },
] as const;
const PRIORITY_OPTIONS = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
] as const;

const LABEL = 'mb-1 block text-[12px] font-medium leading-4 text-muted';
const INPUT = 'w-full rounded-lg border border-line-strong bg-surface px-3 text-[14px] leading-5 text-ink placeholder:text-muted max-md:text-[16px]';

/** Task detail (D-07): right drawer on desktop, bottom sheet below 768px. Every edit autosaves. */
export function TaskDrawer({ task, members, notes, onClose }: Props) {
  // Keep the last task so the drawer can play its exit animation after the route clears.
  const [last, setLast] = useState<Task | null>(task);
  if (task && task !== last) setLast(task);
  const shown = task ?? last;

  return (
    <Drawer open={task !== null} onClose={onClose} labelledBy="task-drawer-title">
      {shown && <TaskForm key={shown.id} task={shown} members={members} notes={notes} onClose={onClose} />}
    </Drawer>
  );
}

function TaskForm({ task, members, notes, onClose }: { task: Task; members: string[]; notes: Note[]; onClose(): void }) {
  const uid = useId();
  const { status: storeStatus } = useSaveStatus();
  const [draft, setDraft] = useState<Patch>({});
  const [titleText, setTitleText] = useState(task.title);
  const [titleError, setTitleError] = useState(false);
  const pending = useRef<Patch>({});
  const timer = useRef(0);
  const titleRef = useRef<HTMLTextAreaElement>(null);
  const today = todayIso();

  const view = { ...task, ...draft };
  const saving = Object.keys(draft).length > 0;

  function flush() {
    window.clearTimeout(timer.current);
    timer.current = 0;
    const patch = pending.current;
    pending.current = {};
    if (Object.keys(patch).length && getState().tasks.some((t) => t.id === task.id)) updateTask(task.id, patch);
    setDraft({});
  }

  function edit(patch: Patch) {
    pending.current = { ...pending.current, ...patch };
    setDraft((d) => ({ ...d, ...patch }));
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(flush, SAVE_DEBOUNCE_MS);
  }

  // Flush on unmount (drawer closed, task switched, route left).
  const flushRef = useRef(flush);
  useLayoutEffect(() => {
    flushRef.current = flush;
  });
  useEffect(() => () => flushRef.current(), []);

  // Autosize the title textarea.
  useLayoutEffect(() => {
    const el = titleRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [titleText]);

  function close() {
    flush();
    onClose();
  }

  function setStatus(status: Status) {
    if (status === task.status) return;
    flush();
    // Moving to another column puts the card on top of it.
    const rest = toColumns(getState().tasks)[status].filter((id) => id !== task.id);
    reorderColumn(status, [task.id, ...rest]);
  }

  function remove() {
    flush();
    const t = deleteTask(task.id);
    onClose();
    if (t) toast({ text: 'Deleted “' + t.title + '”', action: { label: 'Undo', onClick: restoreDeleted } });
  }

  const source = task.sourceNoteId ? notes.find((n) => n.id === task.sourceNoteId) : undefined;
  const titleErrId = `${uid}-title-error`;

  return (
    <div className="flex min-h-full flex-col">
      <div className="flex flex-1 flex-col gap-6 p-6 pt-4 max-md:px-4 md:pt-6">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <label htmlFor="task-drawer-title" className={LABEL}>
              Title
            </label>
            <textarea
              id="task-drawer-title"
              ref={titleRef}
              rows={1}
              value={titleText}
              maxLength={200}
              aria-invalid={titleError || undefined}
              aria-describedby={titleError ? titleErrId : undefined}
              onChange={(e) => {
                const v = e.currentTarget.value.replace(/\n/g, ' ');
                setTitleText(v);
                setTitleError(false);
                if (v.trim()) edit({ title: v.trim() });
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  e.currentTarget.blur();
                }
              }}
              onBlur={() => {
                if (!titleText.trim()) {
                  setTitleError(true);
                  setTitleText(view.title);
                }
              }}
              className={cn(
                'block w-full resize-none overflow-hidden rounded-lg border bg-transparent px-2 py-1 text-[20px] font-medium leading-6 tracking-[-0.01em] text-ink',
                titleError ? 'border-danger' : 'border-transparent hover:border-line',
              )}
            />
            {titleError && (
              <p id={titleErrId} className="mt-1 text-[12px] leading-4 text-danger">
                A task needs a title.
              </p>
            )}
          </div>
          <IconButton label="Close" onClick={close} className="mt-4">
            <X size={16} aria-hidden />
          </IconButton>
        </div>

        <div>
          <span aria-hidden className={LABEL}>
            Status
          </span>
          <Segmented<Status> label="Status" layoutId="drawer-status" value={task.status} options={STATUS_OPTIONS} onChange={setStatus} className="flex w-full" />
        </div>

        <Combobox label="Owner" value={view.assignee} options={members} onChange={(v) => edit({ assignee: v })} />

        <div>
          <label htmlFor={`${uid}-due`} className={LABEL}>
            Due
          </label>
          <div className="flex items-center gap-2">
            <input
              id={`${uid}-due`}
              type="date"
              value={view.due ?? ''}
              onChange={(e) => edit({ due: e.currentTarget.value || null })}
              className={cn(INPUT, 'h-9 w-auto min-w-0 flex-1')}
            />
            {view.due && (
              <>
                <span className="shrink-0 text-[12px] leading-4 text-muted">{formatDue(view.due, today)}</span>
                <IconButton label="Clear due date" onClick={() => edit({ due: null })}>
                  <X size={14} weight="bold" aria-hidden />
                </IconButton>
              </>
            )}
          </div>
        </div>

        <div>
          <span aria-hidden className={LABEL}>
            Priority
          </span>
          <Segmented<Priority>
            label="Priority"
            layoutId="drawer-prio"
            value={view.priority}
            options={PRIORITY_OPTIONS}
            onChange={(v) => edit({ priority: v })}
            className="flex w-full"
          />
        </div>

        <div>
          <label htmlFor={`${uid}-notes`} className={LABEL}>
            Notes
          </label>
          <textarea
            id={`${uid}-notes`}
            rows={4}
            maxLength={MAX_NOTES}
            value={view.notes}
            onChange={(e) => edit({ notes: e.currentTarget.value })}
            className={cn(INPUT, 'block min-h-24 resize-y py-2')}
          />
        </div>

        {source && (
          <a
            href={`/app/notes/${encodeURIComponent(source.id)}`}
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
              e.preventDefault();
              flush();
              navigate(`/app/notes/${encodeURIComponent(source.id)}`);
            }}
            className="inline-flex items-center gap-1 self-start text-[14px] leading-5 text-ink underline decoration-line-strong underline-offset-4 hover:decoration-ink"
          >
            From {source.title || 'Untitled note'}
            <ArrowUpRight size={14} aria-hidden />
          </a>
        )}
      </div>

      <div className="sticky bottom-0 flex items-center justify-between gap-2 border-t border-line bg-surface px-6 py-3 max-md:px-4">
        <Button variant="danger-ghost" size="sm" icon={<Trash size={14} aria-hidden />} onClick={remove}>
          Delete task
        </Button>
        <SaveIndicator status={saving ? 'saving' : storeStatus} />
      </div>
    </div>
  );
}
