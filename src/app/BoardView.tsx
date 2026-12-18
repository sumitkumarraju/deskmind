import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CaretLeft, CaretRight, Trash } from '@phosphor-icons/react';
import { TaskCard } from '../components/TaskCard.tsx';
import { deleteTask, moveTask, useWorkspace, type Status, type Task } from '../lib/store.ts';

const COLUMNS: { id: Status; label: string }[] = [
  { id: 'todo', label: 'To do' },
  { id: 'doing', label: 'In progress' },
  { id: 'done', label: 'Done' },
];

function positionBefore(list: Task[], beforeId: string | null): number {
  if (!list.length) return 0;
  if (!beforeId) return list[list.length - 1].position + 1;
  const i = list.findIndex((t) => t.id === beforeId);
  if (i <= 0) return list[0].position - 1;
  return (list[i - 1].position + list[i].position) / 2;
}

export function BoardView() {
  const { tasks } = useWorkspace();
  const [dragId, setDragId] = useState<string | null>(null);
  const [over, setOver] = useState<Status | null>(null);

  const byColumn = (s: Status) => tasks.filter((t) => t.status === s).sort((a, b) => a.position - b.position);

  function drop(status: Status, beforeId: string | null) {
    if (!dragId) return;
    const list = byColumn(status).filter((t) => t.id !== dragId);
    moveTask(dragId, status, positionBefore(list, beforeId));
    setDragId(null);
    setOver(null);
  }

  function shift(task: Task, dir: -1 | 1) {
    const next = COLUMNS[COLUMNS.findIndex((c) => c.id === task.status) + dir];
    if (next) moveTask(task.id, next.id, positionBefore(byColumn(next.id), null));
  }

  return (
    <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-auto p-4 md:grid-cols-3 md:p-6">
      {COLUMNS.map((col, ci) => {
        const list = byColumn(col.id);
        return (
          <section
            key={col.id}
            aria-label={col.label}
            onDragOver={(e) => {
              e.preventDefault();
              setOver(col.id);
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null);
            }}
            onDrop={() => drop(col.id, null)}
            className={`flex min-h-48 flex-col rounded-2xl border p-3 transition-colors duration-150 ${
              over === col.id ? 'border-accent bg-accent-soft' : 'border-line bg-sunken'
            }`}
          >
            <header className="mb-3 flex items-baseline justify-between px-1">
              <h2 className="text-[13px] font-medium text-ink">{col.label}</h2>
              <span className="font-mono text-[12px] text-muted">{list.length}</span>
            </header>
            <ul className="flex flex-col gap-2">
              <AnimatePresence initial={false}>
                {list.map((task) => (
                  <motion.li
                    key={task.id}
                    layout
                    initial={{ opacity: 0, transform: 'translateY(6px)' }}
                    animate={{ opacity: dragId === task.id ? 0.4 : 1, transform: 'translateY(0px)' }}
                    exit={{ opacity: 0, transform: 'scale(0.97)', transition: { duration: 0.12 } }}
                    transition={{ duration: 0.22, ease: [0.23, 1, 0.32, 1] }}
                    draggable
                    onDragStartCapture={() => setDragId(task.id)}
                    onDragEndCapture={() => {
                      setDragId(null);
                      setOver(null);
                    }}
                    onDropCapture={(e) => {
                      e.stopPropagation();
                      drop(col.id, task.id);
                    }}
                    className="group relative cursor-grab active:cursor-grabbing"
                  >
                    <TaskCard title={task.title} assignee={task.assignee} due={task.due} priority={task.priority} muted={task.status === 'done'} />
                    <div className="absolute right-2 top-2 flex gap-0.5 rounded-lg border border-line bg-surface p-0.5 opacity-0 shadow-card transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100">
                      <IconButton label={`Move ${task.title} left`} disabled={ci === 0} onClick={() => shift(task, -1)}>
                        <CaretLeft size={14} weight="bold" />
                      </IconButton>
                      <IconButton label={`Move ${task.title} right`} disabled={ci === COLUMNS.length - 1} onClick={() => shift(task, 1)}>
                        <CaretRight size={14} weight="bold" />
                      </IconButton>
                      <IconButton label={`Delete ${task.title}`} onClick={() => deleteTask(task.id)}>
                        <Trash size={14} weight="bold" />
                      </IconButton>
                    </div>
                  </motion.li>
                ))}
              </AnimatePresence>
            </ul>
            {list.length === 0 && (
              <p className="grid flex-1 place-items-center rounded-xl border border-dashed border-line px-4 py-8 text-center text-[13px] text-muted">
                {col.id === 'todo' ? 'Extract tasks from a note to fill this column.' : 'Drag a task here.'}
              </p>
            )}
          </section>
        );
      })}
    </div>
  );
}

function IconButton({ label, children, ...rest }: { label: string; children: React.ReactNode } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className="press grid size-7 place-items-center rounded-md text-muted hover:bg-sunken hover:text-ink disabled:pointer-events-none disabled:opacity-30"
      {...rest}
    >
      {children}
    </button>
  );
}
