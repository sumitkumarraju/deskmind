import type { ReactNode } from 'react';
import { Check, Play } from '@phosphor-icons/react';
import { Button } from '../components/ui/Button.tsx';
import { cn } from '../lib/cn.ts';
import { IMPORT_LABEL } from '../lib/importFile.ts';
import { navigate } from '../lib/router.ts';
import { getSession } from '../lib/session.ts';
import { createNote, useWorkspace } from '../lib/store.ts';
import { openRecord, requestDemo, requestImport } from '../lib/ui.ts';
import { AddTaskForm } from './AddTaskForm.tsx';
import { noteHref, requestTitleFocus } from './noteNav.ts';
import { PeopleForm } from './PeopleForm.tsx';

/** A new workspace is empty. These steps say what goes in it and let people start right here. */
export function GettingStarted() {
  const { members, notes, tasks } = useWorkspace();
  // Team sync lists the account's own name, which is not a teammate yet.
  const me = getSession()?.name;

  function newNote() {
    const created = createNote('Untitled note', '');
    requestTitleFocus(created.id);
    navigate(noteHref(created.id));
  }

  return (
    <div className="mx-auto w-full max-w-[600px] px-4 pb-10 pt-6 md:px-6 md:pt-12">
      <h2 className="text-[24px] font-semibold leading-8 tracking-[-0.02em] text-ink">Set up your workspace</h2>
      <p className="mt-1 text-[14px] leading-5 text-muted">It starts empty. Do these in any order.</p>
      <ol className="mt-6 flex flex-col divide-y divide-line border-y border-line">
        <Step n={1} done={members.some((m) => m !== me)} title="Add the people you work with" hint="Deskmind matches these names when someone takes a task in a meeting.">
          <PeopleForm />
        </Step>
        <Step n={2} done={notes.length > 0} title="Add your first meeting" hint="Record it, import a Zoom, Meet or Teams transcript, or paste your notes. Tasks and decisions are found for you.">
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" onClick={openRecord} className="max-md:h-11">
              Record a meeting
            </Button>
            <Button
              onClick={() => {
                navigate('/app');
                requestImport();
              }}
              className="max-md:h-11"
            >
              {IMPORT_LABEL}
            </Button>
            <Button onClick={newNote} className="max-md:h-11">
              New note
            </Button>
          </div>
        </Step>
        <Step n={3} done={tasks.length > 0} title="Or add a task yourself" hint="It goes to To do on the board. Drag it along as work moves.">
          <AddTaskForm />
        </Step>
      </ol>
      <div className="mt-5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[14px] leading-5 text-muted">
        Want to see a finished one first?
        <Button variant="ghost" size="sm" icon={<Play size={14} weight="fill" aria-hidden />} onClick={requestDemo} className="text-ink max-md:h-11">
          Try the demo
        </Button>
      </div>
    </div>
  );
}

function Step({ n, done, title, hint, children }: { n: number; done: boolean; title: string; hint: string; children: ReactNode }) {
  return (
    <li className="flex gap-3 py-5 md:gap-4">
      <span
        aria-hidden
        className={cn('grid size-7 shrink-0 place-items-center rounded-full text-[13px] font-medium tabular-nums', done ? 'bg-accent text-accent-ink' : 'bg-sunken text-ink')}
      >
        {done ? <Check size={14} weight="bold" /> : n}
      </span>
      <div className="min-w-0 flex-1">
        <h3 className="text-[16px] font-medium leading-7 text-ink">
          {title}
          {done && <span className="sr-only"> (done)</span>}
        </h3>
        <p className="mb-3 text-[14px] leading-5 text-muted">{hint}</p>
        {children}
      </div>
    </li>
  );
}
