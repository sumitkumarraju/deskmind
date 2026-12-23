import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, CalendarBlank, LinkSimple, Trash, X } from '@phosphor-icons/react';
import { Button } from '../components/ui/Button.tsx';
import { DateField } from '../components/ui/DateField.tsx';
import { Combobox } from '../components/ui/Combobox.tsx';
import { Drawer } from '../components/ui/Drawer.tsx';
import { IconButton } from '../components/ui/IconButton.tsx';
import { SaveIndicator } from '../components/ui/SaveIndicator.tsx';
import { Segmented } from '../components/ui/Segmented.tsx';
import { todayIso } from '../engine/dates.ts';
import type { Priority } from '../engine/types.ts';
import { toColumns } from '../lib/board.ts';
import { cn } from '../lib/cn.ts';
import { formatDay, formatDue } from '../lib/format.ts';
import { navigate } from '../lib/router.ts';
import {
  addBlocker,
  deleteTask,
  getState,
  removeBlocker,
  reorderColumn,
  restoreDeleted,
  updateTask,
  useSaveStatus,
  useWorkspace,
  type Note,
  type Status,
  type Task,
} from '../lib/store.ts';
import { toast } from '../lib/toast.ts';
import { useSyncStatus } from '../lib/cloud/syncRunner.ts';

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

const STATUS_LABEL: Record<Status, string> = { todo: 'To do', doing: 'Doing', done: 'Done' };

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
  const { titles: syncedTitles } = useSyncStatus();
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
  // Measured again when the textarea becomes visible: the drawer mounts the form while still hidden,
  // where scrollHeight is 0 and would collapse the title.
  useLayoutEffect(() => {
    const el = titleRef.current;
    if (!el) return;
    const fit = () => {
      el.style.height = 'auto';
      if (el.scrollHeight > 0) el.style.height = `${el.scrollHeight}px`;
    };
    fit();
    if (typeof ResizeObserver === 'undefined') return;
    let width = el.offsetWidth;
    const ro = new ResizeObserver(() => {
      if (el.offsetWidth === width) return;
      width = el.offsetWidth;
      fit();
    });
    ro.observe(el);
    return () => ro.disconnect();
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
  // A teammate's task: its note lives in their browser, so only the synced title is shown.
  const remoteSourceTitle = source ? null : (syncedTitles[task.id] ?? null);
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
          <span aria-hidden className={LABEL}>
            Due
          </span>
          <div className="flex items-center gap-2">
            <DateField
              label="Due date"
              value={view.due}
              onChange={(due) => edit({ due })}
              className={cn(INPUT, 'press flex h-9 min-w-0 flex-1 items-center gap-2 text-left hover:bg-sunken [@media(pointer:coarse)]:h-11', !view.due && 'text-muted')}
            >
              <CalendarBlank size={16} aria-hidden className="shrink-0 text-muted" />
              {view.due ? formatDue(view.due, today) : 'No date'}
            </DateField>
            {view.due && (
              <IconButton label="Clear due date" onClick={() => edit({ due: null })}>
                <X size={14} weight="bold" aria-hidden />
              </IconButton>
            )}
          </div>
        </div>

        <BlockerPicker task={task} />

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
        {remoteSourceTitle && <p className="self-start text-[14px] leading-5 text-muted">From {remoteSourceTitle}</p>}
      </div>

      <div data-toast-avoid className="sticky bottom-0 flex items-center justify-between gap-2 border-t border-line bg-surface px-6 py-3 max-md:px-4">
        <Button variant="danger-ghost" size="sm" icon={<Trash size={14} aria-hidden />} onClick={remove}>
          Delete task
        </Button>
        <SaveIndicator status={saving ? 'saving' : storeStatus} />
      </div>
    </div>
  );
}

/** Blocked by (SIG-04): list, remove and add blockers. The store rejects self, duplicate and loop links. */
function BlockerPicker({ task }: { task: Task }) {
  const { tasks } = useWorkspace();
  const [loop, setLoop] = useState<string | null>(null);
  const byId = useMemo(() => new Map(tasks.map((t) => [t.id, t])), [tasks]);
  const current = tasks.find((t) => t.id === task.id) ?? task;
  const blockers = current.blockedBy.flatMap((id) => {
    const b = byId.get(id);
    return b ? [b] : [];
  });

  // Candidate labels; duplicate titles get owner and status, then a counter if still ambiguous.
  const { labels, idByLabel } = useMemo(() => {
    const others = tasks.filter((t) => t.id !== current.id && !current.blockedBy.includes(t.id));
    const titleCount = new Map<string, number>();
    for (const t of others) titleCount.set(t.title, (titleCount.get(t.title) ?? 0) + 1);
    const detail = (t: Task) => `${t.assignee ?? 'Unassigned'}, ${STATUS_LABEL[t.status]}`;
    const detailCount = new Map<string, number>();
    for (const t of others) if ((titleCount.get(t.title) ?? 0) > 1) detailCount.set(t.title + detail(t), (detailCount.get(t.title + detail(t)) ?? 0) + 1);
    const map = new Map<string, string>();
    for (const t of others) {
      let label = t.title;
      if ((titleCount.get(t.title) ?? 0) > 1) {
        const due = (detailCount.get(t.title + detail(t)) ?? 0) > 1 && t.due ? `, due ${formatDay(t.due)}` : '';
        label = `${t.title} (${detail(t)}${due})`;
      }
      if (map.has(label)) {
        let n = 2;
        while (map.has(`${label} ${n}`)) n++;
        label = `${label} ${n}`;
      }
      map.set(label, t.id);
    }
    return { labels: [...map.keys()], idByLabel: map };
  }, [tasks, current.id, current.blockedBy]);

  function add(label: string | null) {
    const id = label ? idByLabel.get(label) : undefined;
    if (!id) return;
    if (addBlocker(current.id, id)) {
      setLoop(null);
      return;
    }
    const blocker = byId.get(id);
    if (blocker) setLoop(`That would create a loop: “${blocker.title}” already waits on this task.`);
  }

  return (
    <div data-blockers>
      <span className={LABEL}>Blocked by</span>
      {blockers.length > 0 ? (
        <ul className="mb-2 flex flex-wrap gap-2">
          {blockers.map((b) => (
            <li key={b.id} className="flex min-w-0 max-w-full items-center gap-1 rounded-lg bg-sunken pl-2 text-[12px] leading-4 text-ink">
              <LinkSimple size={12} weight="bold" aria-hidden className="shrink-0 text-muted" />
              <span className="truncate">{b.title}</span>
              {b.status === 'done' && <span className="shrink-0 text-muted">(done)</span>}
              <IconButton
                label={`Remove blocker ${b.title}`}
                onClick={(e) => {
                  // This button goes away with its row: keep keyboard users in the picker.
                  e.currentTarget.closest('[data-blockers]')?.querySelector('input')?.focus();
                  removeBlocker(current.id, b.id);
                  setLoop(null);
                }}
                tooltip={false}
              >
                <X size={12} weight="bold" aria-hidden />
              </IconButton>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mb-2 text-[12px] leading-4 text-muted">Not waiting on anything.</p>
      )}
      <Combobox kind="option" label="Add blocker" placeholder="Search tasks" value={null} options={labels} onChange={add} />
      {loop && (
        <p role="alert" className="mt-1 text-[12px] leading-4 text-danger">
          {loop}
        </p>
      )}
    </div>
  );
}
