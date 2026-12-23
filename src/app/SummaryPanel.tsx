// Summary tab (P-02): on-device extractive summary, decisions, this note's action items and a
// copyable recap, with the Key moments / Talk time rail. Our own BM25 centrality, no AI service.
import { useMemo } from 'react';
import { CopySimple, FileText, Sparkle } from '@phosphor-icons/react';
import { Avatar } from '../components/TaskCard.tsx';
import { Button } from '../components/ui/Button.tsx';
import { Checkbox } from '../components/ui/Checkbox.tsx';
import { EmptyState } from '../components/ui/EmptyState.tsx';
import { todayIso } from '../engine/dates.ts';
import type { MeetingResult } from '../engine/types.ts';
import { noteSentences } from '../lib/ask.ts';
import { cn } from '../lib/cn.ts';
import { formatDue, isOverdue, plural } from '../lib/format.ts';
import { updateTask, type Note, type Task } from '../lib/store.ts';
import { recapText, summarize } from '../lib/summary.ts';
import { toast } from '../lib/toast.ts';
import { NoteRail } from './NoteRail.tsx';

type Props = {
  note: Note;
  result: MeetingResult | null;
  tasks: readonly Task[];
  onJump(start: number, end: number): void;
  onOpenReview(): void;
  onReport(): void;
};

function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

function buildSummary(body: string, result: MeetingResult) {
  const t0 = now();
  const lines = summarize(noteSentences(body, result.sentences));
  return { lines, ms: Math.max(0, Math.round(result.stats.ms + (now() - t0))) };
}

export function SummaryPanel({ note, result, tasks, onJump, onOpenReview, onReport }: Props) {
  const summary = useMemo(() => (result ? buildSummary(note.body, result) : null), [note.body, result]);
  const items = useMemo(
    () => tasks.filter((t) => t.sourceNoteId === note.id).sort((a, b) => a.position - b.position),
    [tasks, note.id],
  );

  if (!result || !summary) {
    return (
      <EmptyState
        compact
        icon={Sparkle}
        heading="Extract tasks to see a summary"
        body="The summary, key moments and talk time are built on this device."
      />
    );
  }

  const today = todayIso();
  const more = result.actions.length - items.length;

  function copyRecap() {
    if (!result || !summary) return;
    const actions =
      items.length > 0
        ? items.map((t) => ({ title: t.title, owner: t.assignee, due: t.due }))
        : result.actions.map((a) => ({ title: a.title, owner: a.owner, due: a.due }));
    const text = recapText({
      title: note.title,
      summary: summary.lines,
      decisions: result.decisions.map((d) => d.text),
      actions,
    });
    navigator.clipboard.writeText(text).then(
      () => toast({ text: 'Recap copied' }),
      () => toast({ text: 'Could not copy. Select the text instead.', tone: 'error' }),
    );
  }

  return (
    <div className="grid gap-6 @min-[480px]:grid-cols-[minmax(0,1fr)_200px]">
      <article aria-label="Summary" className="flex min-w-0 flex-col gap-6">
        <div>
          <p className="text-[12px] leading-4 text-muted">
            Summary built on this device in <span className="font-mono tabular-nums">{summary.ms}</span> ms
          </p>
          {summary.lines.length === 0 ? (
            <p className="mt-2 text-[14px] leading-5 text-muted">This note is too short to summarize. Add a few full sentences.</p>
          ) : (
            <p className="mt-2 text-[15px] leading-6 text-ink">{summary.lines.map((l) => l.text).join(' ')}</p>
          )}
        </div>

        <section aria-label="Decisions">
          <h3 className="text-[12px] font-medium leading-4 text-muted">Decisions</h3>
          {result.decisions.length === 0 ? (
            <p className="mt-2 text-[14px] leading-5 text-muted">No decisions in this note.</p>
          ) : (
            <ul className="mt-2 flex flex-col gap-1">
              {result.decisions.map((d) => (
                <li key={`${d.start}:${d.end}`}>
                  <button
                    type="button"
                    onClick={() => onJump(d.start, d.end)}
                    className="press flex w-full items-start gap-2 rounded-lg px-1.5 py-1 text-left text-[14px] leading-5 text-ink hover:bg-sunken"
                  >
                    <span aria-hidden className="mt-[7px] size-1.5 shrink-0 rounded-full bg-accent" />
                    <span className="min-w-0">{d.text}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-label="Action items">
          <h3 className="text-[12px] font-medium leading-4 text-muted">Action items</h3>
          {items.length === 0 ? (
            <p className="mt-2 text-[14px] leading-5 text-muted">
              {result.actions.length > 0 ? 'Add the extracted tasks in Review to track them here.' : 'No action items in this note.'}
            </p>
          ) : (
            <ul className="mt-2 flex flex-col divide-y divide-line rounded-xl border border-line bg-surface">
              {items.map((t) => {
                const done = t.status === 'done';
                const late = isOverdue(t.due, today, done);
                return (
                  <li key={t.id} className="flex min-h-11 items-center gap-2 px-3 py-2">
                    <Checkbox
                      checked={done}
                      label={done ? `Mark “${t.title}” as not done` : `Mark “${t.title}” as done`}
                      onChange={(c) => updateTask(t.id, { status: c ? 'done' : 'todo' })}
                    />
                    <span className={cn('min-w-0 flex-1 text-[14px] leading-5', done ? 'text-muted line-through' : 'text-ink')}>{t.title}</span>
                    {t.assignee && (
                      <span className="flex shrink-0 items-center" title={t.assignee}>
                        <Avatar name={t.assignee} />
                        <span className="sr-only">{t.assignee}</span>
                      </span>
                    )}
                    {t.due && (
                      <span className={cn('shrink-0 whitespace-nowrap text-[12px] leading-4 tabular-nums', late ? 'text-danger' : 'text-muted')}>
                        {formatDue(t.due, today)}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {more > 0 && items.length > 0 && (
            <button type="button" onClick={onOpenReview} className="press mt-2 rounded-md text-[13px] font-medium leading-5 text-accent-text hover:underline">
              {plural(more, 'more in Review', 'more in Review')}
            </button>
          )}
          {more > 0 && items.length === 0 && (
            <Button variant="secondary" size="sm" className="mt-2" onClick={onOpenReview}>
              {`Review ${plural(result.actions.length, 'task', 'tasks')}`}
            </Button>
          )}
        </section>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface p-3">
          <p className="text-[14px] leading-5 text-ink">Ready to share</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" icon={<CopySimple size={14} aria-hidden />} onClick={copyRecap}>
              Copy recap
            </Button>
            <Button variant="accent" size="sm" icon={<FileText size={14} aria-hidden />} onClick={onReport}>
              Download report
            </Button>
          </div>
        </div>
      </article>

      <NoteRail body={note.body} result={result} onJump={onJump} />
    </div>
  );
}
