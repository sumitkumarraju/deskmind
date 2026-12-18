import { useState } from 'react';
import { ArrowCounterClockwise, Kanban, Notepad, ShieldCheck } from '@phosphor-icons/react';
import { Logo } from '../components/Logo.tsx';
import { Avatar } from '../components/TaskCard.tsx';
import { resetWorkspace, useWorkspace } from '../lib/store.ts';
import { BoardView } from './BoardView.tsx';
import { NotesView } from './NotesView.tsx';

type View = 'notes' | 'board';

const NAV: { id: View; label: string; icon: typeof Notepad }[] = [
  { id: 'notes', label: 'Notes', icon: Notepad },
  { id: 'board', label: 'Board', icon: Kanban },
];

export function Workspace() {
  const { teamName, members, tasks } = useWorkspace();
  const [view, setView] = useState<View>('notes');
  const open = tasks.filter((t) => t.status !== 'done').length;

  return (
    <div className="flex min-h-[100dvh] flex-col md:h-[100dvh] md:flex-row">
      <nav aria-label="Workspace" className="flex shrink-0 flex-col gap-1 border-b border-line bg-bg p-3 md:w-[220px] md:border-b-0 md:border-r">
        <div className="flex items-center justify-between px-2 py-1.5">
          <Logo />
        </div>
        <div className="mt-2 flex items-center gap-2 px-2 py-1.5 md:mt-4">
          <span className="truncate text-[13px] font-medium">{teamName}</span>
          <span className="ml-auto flex -space-x-1.5">
            {members.slice(0, 4).map((m) => (
              <span key={m} className="rounded-full ring-2 ring-bg" title={m}>
                <Avatar name={m} />
              </span>
            ))}
          </span>
        </div>
        <ul className="mt-1 flex gap-1 md:flex-col">
          {NAV.map(({ id, label, icon: Icon }) => (
            <li key={id} className="flex-1 md:flex-none">
              <button
                type="button"
                onClick={() => setView(id)}
                aria-current={view === id ? 'page' : undefined}
                className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-[14px] transition-colors duration-150 ${
                  view === id ? 'bg-sunken text-ink' : 'text-muted hover:text-ink'
                }`}
              >
                <Icon size={16} weight={view === id ? 'fill' : 'regular'} aria-hidden />
                {label}
                {id === 'board' && <span className="ml-auto font-mono text-[12px] text-muted">{open}</span>}
              </button>
            </li>
          ))}
        </ul>
        <div className="mt-auto hidden flex-col gap-2 md:flex">
          <p className="flex items-start gap-2 rounded-xl border border-line bg-surface p-3 text-[12px] leading-relaxed text-muted">
            <ShieldCheck size={16} weight="fill" className="mt-0.5 shrink-0 text-accent" aria-hidden />
            AI runs on this device. Notes are never sent to an AI provider.
          </p>
          <button
            type="button"
            onClick={() => {
              if (confirm('Replace this workspace with the sample team? Your notes and tasks will be removed.')) resetWorkspace();
            }}
            className="press flex items-center gap-2 rounded-lg px-2 py-1.5 text-[12px] text-muted hover:text-ink"
          >
            <ArrowCounterClockwise size={14} aria-hidden /> Reset sample workspace
          </button>
        </div>
      </nav>
      <main className="flex min-h-0 min-w-0 flex-1 flex-col">
        {view === 'notes' ? <NotesView onOpenBoard={() => setView('board')} /> : <BoardView />}
      </main>
    </div>
  );
}
