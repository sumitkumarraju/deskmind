// Profile: who is signed in, and every meeting they have recorded here or with the browser extension,
// with its transcript and report to download again. Everything is read from this browser.
import { Suspense, lazy, useMemo, useState, type MouseEvent, type ReactNode } from 'react';
import { CalendarBlank, CheckCircle, ClockCounterClockwise, DownloadSimple, FilePdf, MagnifyingGlass, Microphone, NotePencil, PuzzlePiece, UploadSimple, VideoCamera, type Icon } from '@phosphor-icons/react';
import { Avatar } from '../components/TaskCard.tsx';
import { Button } from '../components/ui/Button.tsx';
import { EmptyState } from '../components/ui/EmptyState.tsx';
import { Segmented } from '../components/ui/Segmented.tsx';
import { hasBackend } from '../lib/cloud/backend.ts';
import { cn } from '../lib/cn.ts';
import { formatDue, formatListDate, isOverdue, plural } from '../lib/format.ts';
import { KIND_LABEL, buildHistory, byMonth, inFilter, kindSummary, searchHistory, transcriptFileName, transcriptText, type HistoryFilter, type HistoryItem, type HistoryKind } from '../lib/history.ts';
import { buildReport, type Report } from '../lib/report.ts';
import { getTranscriptView } from '../lib/transcriptView.ts';
import { navigate } from '../lib/router.ts';
import { formatRoute } from '../lib/routes.ts';
import { getSession } from '../lib/session.ts';
import { deleteNote, restoreDeleted, useWorkspace, type Note, type Task } from '../lib/store.ts';
import { toast } from '../lib/toast.ts';
import { openRecord, openRecordForMeeting, openSchedule } from '../lib/ui.ts';
import { formatUpcoming, upcomingNotes } from '../lib/calendarNotes.ts';
import { dueTasks, meetingLink } from '../lib/schedule.ts';
import { addDays, formatIso, parseIsoDate, todayIso } from '../engine/dates.ts';
import { readMeeting } from './readMeeting.ts';

const ReportView = lazy(() => import('./ReportView.tsx'));

const KIND_ICON: Record<HistoryKind, Icon> = {
  recording: Microphone,
  call: VideoCamera,
  extension: PuzzlePiece,
  import: UploadSimple,
  calendar: CalendarBlank,
  note: NotePencil,
};

const FILTERS: { value: HistoryFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'recorded', label: 'Recorded' },
  { value: 'extension', label: 'Extension' },
  { value: 'other', label: 'Notes' },
];

const EMPTY: Record<HistoryFilter, string> = {
  all: 'Record a meeting, or import a transcript, and it is kept here.',
  recorded: 'Meetings you record in the workspace show up here.',
  extension: 'Calls you record with the browser extension show up here. It works with or without an account.',
  other: 'Notes you write and transcripts you import show up here.',
};

function follow(e: MouseEvent<HTMLAnchorElement>, href: string) {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  navigate(href);
}

function downloadTranscript(note: Note) {
  const url = URL.createObjectURL(new Blob([transcriptText(note, getTranscriptView())], { type: 'text/plain;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = transcriptFileName(note);
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const ACTION =
  'press inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] leading-5 text-muted hover:bg-sunken hover:text-ink disabled:pointer-events-none disabled:opacity-40 [@media(pointer:coarse)]:h-11';

function record(note: Note) {
  openRecordForMeeting({ id: note.id, mode: note.plan ?? (meetingLink(note.body) ? 'call' : 'mic'), auto: false });
}

function cancelMeeting(note: Note) {
  if (!deleteNote(note.id)) return;
  toast({ text: `“${note.title}” cancelled.`, action: { label: 'Undo', onClick: () => void restoreDeleted() } });
}

/** One number that opens the page behind it. */
function Stat({ value, label, href }: { value: number; label: string; href: string }) {
  return (
    <a href={href} onClick={(e) => follow(e, href)} className="press rounded-2xl bg-sunken px-4 py-3 hover:bg-ink/[0.07]">
      <span className="block text-[24px] font-semibold leading-8 tracking-[-0.02em] tabular-nums text-ink">{value}</span>
      <span className="block text-[13px] leading-5 text-muted">{label}</span>
    </a>
  );
}

const PLAN_LABEL = { mic: 'Starts by itself', call: 'Opens the recorder on time' };

function UpcomingRow({ note }: { note: Note }) {
  const href = formatRoute({ view: 'note', id: note.id, decisionStart: null, query: null });
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line py-3 last:border-0">
      <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-accent-soft text-accent-text">
        <CalendarBlank size={16} />
      </span>
      <a href={href} onClick={(e) => follow(e, href)} className="min-w-0 flex-1 rounded-lg hover:underline hover:decoration-line-strong hover:underline-offset-4">
        <span dir="auto" className="block truncate text-[14px] font-medium leading-5 text-ink">
          {note.title}
        </span>
        <span className="block text-[12px] leading-4 text-muted">{[formatUpcoming(note), note.plan && PLAN_LABEL[note.plan]].filter(Boolean).join(' · ')}</span>
      </a>
      <span className="-mr-3 flex shrink-0 max-md:w-full max-md:pl-9">
        <button type="button" onClick={() => record(note)} aria-label={`Record ${note.title} now`} className={ACTION}>
          <Microphone size={16} aria-hidden />
          Record now
        </button>
        <button type="button" onClick={() => cancelMeeting(note)} aria-label={`Cancel ${note.title}`} className={ACTION}>
          Cancel
        </button>
      </span>
    </li>
  );
}

/** How far ahead the profile lists tasks, and how many before it points to the board. */
const DUE_DAYS = 14;
const DUE_SHOWN = 5;

function TaskRow({ task, today }: { task: Task; today: string }) {
  const href = formatRoute({ view: 'board', taskId: task.id });
  const late = isOverdue(task.due, today, false);
  return (
    <li className="flex items-center gap-x-3 border-b border-line py-3 last:border-0">
      <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-sunken text-muted">
        <CheckCircle size={16} />
      </span>
      <a href={href} onClick={(e) => follow(e, href)} className="min-w-0 flex-1 rounded-lg hover:underline hover:decoration-line-strong hover:underline-offset-4">
        <span dir="auto" className="block truncate text-[14px] font-medium leading-5 text-ink">
          {task.title}
        </span>
        <span className="block text-[12px] leading-4 text-muted">
          <span className={late ? 'text-danger' : undefined}>
            {late ? 'Overdue, ' : 'Due '}
            {formatDue(task.due!, today)}
          </span>
          {task.assignee && ` · ${task.assignee}`}
        </span>
      </a>
    </li>
  );
}

function Row({ item, busy, onReport }: { item: HistoryItem; busy: boolean; onReport(note: Note): void }) {
  const { note, kind } = item;
  const KindIcon = KIND_ICON[kind];
  const [openedAt] = useState(Date.now);
  const title = note.title.trim() || 'Untitled note';
  const href = formatRoute({ view: 'note', id: note.id, decisionStart: null, query: null });
  const empty = !note.body.trim();
  const facts = [
    formatListDate(note.createdAt),
    KIND_LABEL[kind],
    item.tasks > 0 && plural(item.tasks, 'task', 'tasks'),
    item.decisions > 0 && plural(item.decisions, 'decision', 'decisions'),
    empty && 'No words were heard',
  ].filter(Boolean);
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line py-3 last:border-0">
      <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-sunken text-muted">
        <KindIcon size={16} />
      </span>
      <a href={href} onClick={(e) => follow(e, href)} className="min-w-0 flex-1 rounded-lg hover:underline hover:decoration-line-strong hover:underline-offset-4">
        <span dir="auto" className="block truncate text-[14px] font-medium leading-5 text-ink">
          {title}
        </span>
        <span className="block text-[12px] leading-4 text-muted">{facts.join(' · ')}</span>
      </a>
      <span className="-mr-3 flex shrink-0 max-md:w-full max-md:pl-9">
        {/* Planned but not recorded, and it may still be going on. */}
        {kind === 'calendar' && openedAt - Date.parse(note.createdAt) < 3 * 3_600_000 && (
          <button type="button" onClick={() => record(note)} aria-label={`Record ${title} now`} className={ACTION}>
            <Microphone size={16} aria-hidden />
            Record now
          </button>
        )}
        <button type="button" disabled={empty} onClick={() => downloadTranscript(note)} aria-label={`Download transcript of ${title}`} className={ACTION}>
          <DownloadSimple size={16} aria-hidden />
          Transcript
        </button>
        <button type="button" disabled={empty || busy} onClick={() => onReport(note)} aria-label={`Open report of ${title}`} className={ACTION}>
          <FilePdf size={16} aria-hidden />
          Report
        </button>
      </span>
    </li>
  );
}

export default function ProfileView({ onTeam }: { onTeam(): void }) {
  const { notes, tasks, members, teamName } = useWorkspace();
  const [session] = useState(getSession);
  const [filter, setFilter] = useState<HistoryFilter>('all');
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [report, setReport] = useState<{ createdAt: string; report: Report } | null>(null);

  const history = useMemo(() => buildHistory(notes, tasks), [notes, tasks]);
  const months = useMemo(() => byMonth(searchHistory(history.filter((i) => inFilter(i.kind, filter)), query)), [history, filter, query]);

  const account = session?.account ?? null;
  const name = session?.name || account?.email || 'Guest';
  const done = tasks.filter((t) => t.status === 'done').length;
  const decisions = history.reduce((n, i) => n + i.decisions, 0);
  const today = todayIso();
  const due = useMemo(() => dueTasks(tasks, formatIso(addDays(parseIsoDate(today)!, DUE_DAYS))), [tasks, today]);
  const upcoming = useMemo(() => upcomingNotes(notes), [notes]);

  async function openReport(note: Note) {
    setBusy(note.id);
    try {
      setReport({ createdAt: note.createdAt, report: buildReport(note, await readMeeting(note, members), tasks, getTranscriptView()) });
    } catch {
      toast({ text: 'Could not build the report. Try again.', tone: 'error' });
    } finally {
      setBusy(null);
    }
  }

  let list: ReactNode;
  if (months.length > 0) {
    list = months.map((m) => (
      <section key={m.label} aria-label={m.label}>
        <h3 className="text-[12px] font-medium leading-4 text-muted">{m.label}</h3>
        <ul className="mt-1">
          {m.items.map((i) => (
            <Row key={i.note.id} item={i} busy={busy === i.note.id} onReport={(n) => void openReport(n)} />
          ))}
        </ul>
      </section>
    ));
  } else if (query.trim()) {
    list = <EmptyState compact icon={MagnifyingGlass} heading={`Nothing matches “${query.trim()}”`} body="Try fewer words or a different spelling." actions={<Button onClick={() => setQuery('')}>Clear search</Button>} />;
  } else {
    list = (
      <EmptyState
        compact
        icon={ClockCounterClockwise}
        heading="Nothing here yet"
        body={EMPTY[filter]}
        actions={
          filter === 'extension' ? (
            <Button onClick={() => navigate('/extension')}>Get the extension</Button>
          ) : (
            <Button variant="accent" icon={<Microphone size={16} weight="fill" aria-hidden />} onClick={openRecord}>
              Record a meeting
            </Button>
          )
        }
      />
    );
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-[800px] flex-col gap-8 px-4 py-6 md:px-6 lg:py-8">
        <header className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <span className="grid size-14 shrink-0 place-items-center [&>*]:scale-[2.1]">
            <Avatar name={session?.name || null} />
          </span>
          <div className="min-w-0 flex-1">
            <h1 tabIndex={-1} className="truncate text-[24px] font-semibold leading-8 tracking-[-0.02em] text-ink outline-none">
              {name}
            </h1>
            <p className={cn('text-[14px] leading-5 text-muted', account && 'truncate')}>{account ? [session?.name && account.email, teamName].filter(Boolean).join(' · ') : 'No account needed'}</p>
          </div>
          {hasBackend() && (account ? <Button onClick={onTeam}>Team and join code</Button> : <Button onClick={() => navigate('/login?next=%2Fapp%2Fprofile')}>Create an account</Button>)}
        </header>

        <section aria-label="Overview">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat value={history.length} label="Meetings and notes" href="/app" />
            <Stat value={tasks.length - done} label="Open tasks" href="/app/board" />
            <Stat value={done} label="Tasks done" href="/app/board" />
            <Stat value={decisions} label="Decisions" href="/app/decisions" />
          </div>
          {history.length > 0 && <p className="mt-3 text-[13px] leading-5 text-muted">{kindSummary(history)}</p>}
        </section>

        <section aria-labelledby="upcoming-title">
          <div className="flex items-center justify-between gap-4">
            <h2 id="upcoming-title" className="text-[18px] font-semibold leading-6 tracking-[-0.01em] text-ink">
              Upcoming
            </h2>
            <Button variant="accent" icon={<CalendarBlank size={16} aria-hidden />} onClick={openSchedule}>
              Schedule
            </Button>
          </div>
          {upcoming.length > 0 ? (
            <ul className="mt-2">
              {upcoming.map((n) => (
                <UpcomingRow key={n.id} note={n} />
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-[14px] leading-5 text-muted">No meetings planned. Schedule one and the recorder opens when it starts.</p>
          )}
        </section>

        {due.length > 0 && (
          <section aria-labelledby="due-title" className="-mt-2">
            <h3 id="due-title" className="text-[12px] font-medium leading-4 text-muted">
              Tasks due in the next two weeks
            </h3>
            <ul className="mt-1">
              {due.slice(0, DUE_SHOWN).map((t) => (
                <TaskRow key={t.id} task={t} today={today} />
              ))}
            </ul>
            {due.length > DUE_SHOWN && (
              <a href="/app/board" onClick={(e) => follow(e, '/app/board')} className="mt-2 inline-block text-[13px] leading-5 text-muted underline decoration-line-strong underline-offset-4 hover:text-ink">
                See all {due.length} on the board
              </a>
            )}
          </section>
        )}

        <section aria-labelledby="history-title" className="flex flex-col gap-5">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
            <h2 id="history-title" className="text-[18px] font-semibold leading-6 tracking-[-0.01em] text-ink">
              Meeting history
            </h2>
            <label className="relative flex min-w-0 items-center max-md:w-full md:ml-auto md:w-[260px]">
              <span className="sr-only">Search your history</span>
              <MagnifyingGlass size={16} aria-hidden className="pointer-events-none absolute left-3 text-muted" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search titles and transcripts"
                className="h-9 w-full rounded-full border border-transparent bg-sunken pl-9 pr-3 text-[14px] text-ink placeholder:text-muted max-md:h-11 max-md:text-[16px]"
              />
            </label>
          </div>
          <Segmented<HistoryFilter> label="Show" layoutId="history-filter" value={filter} options={FILTERS} onChange={setFilter} className="flex w-full md:max-w-[420px]" />
          <div className={cn('flex flex-col gap-6', months.length === 0 && 'pb-4')}>{list}</div>
          <p className="text-[12px] leading-4 text-muted">
            Notes and transcripts are kept in this browser only. {account ? 'Tasks and decisions sync with your team.' : ''} Download anything you want to keep elsewhere.
          </p>
        </section>
      </div>
      {report && (
        <Suspense fallback={null}>
          <ReportView report={report.report} teamName={teamName} createdAt={report.createdAt} onClose={() => setReport(null)} />
        </Suspense>
      )}
    </div>
  );
}
