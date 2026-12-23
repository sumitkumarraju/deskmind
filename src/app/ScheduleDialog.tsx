// Plan a meeting or a task. A meeting is saved as an upcoming note, and MeetingStarter opens the
// recorder on time. A task goes on the board, due on its day.
import { useState, type FormEvent } from 'react';
import { CalendarBlank } from '@phosphor-icons/react';
import { Button } from '../components/ui/Button.tsx';
import { Combobox } from '../components/ui/Combobox.tsx';
import { DateField } from '../components/ui/DateField.tsx';
import { Dialog } from '../components/ui/Dialog.tsx';
import { Segmented } from '../components/ui/Segmented.tsx';
import { todayIso } from '../engine/dates.ts';
import { formatUpcoming } from '../lib/calendarNotes.ts';
import { formatDay } from '../lib/format.ts';
import type { MeetingPlan } from '../lib/persist.ts';
import { defaultStart, planMeeting } from '../lib/schedule.ts';
import { addTasks, createNotes, useWorkspace } from '../lib/store.ts';
import { toast } from '../lib/toast.ts';

const TITLE_ID = 'schedule-title';
type Kind = MeetingPlan | 'task';
const KINDS: { value: Kind; label: string }[] = [
  { value: 'mic', label: 'In person' },
  { value: 'call', label: 'Online call' },
  { value: 'task', label: 'Task' },
];
const FIELD = 'h-10 w-full rounded-full border border-line-strong bg-surface px-4 text-[14px] leading-5 text-ink placeholder:text-muted max-md:h-11 max-md:text-[16px]';
const LABEL = 'mb-1 block text-[12px] font-medium leading-4 text-muted';

/** Asked now, while the person is here, so nothing waits for an answer when the meeting starts. */
async function askPermissions(kind: MeetingPlan) {
  try {
    if (kind === 'mic') (await navigator.mediaDevices.getUserMedia({ audio: true })).getTracks().forEach((t) => t.stop());
  } catch {
    toast({ text: 'The microphone is blocked. Allow it in your browser, or the recording cannot start.', tone: 'error' });
  }
  try {
    if (Notification.permission === 'default') await Notification.requestPermission();
  } catch {
    // No notifications in this browser: the recorder still opens in the tab.
  }
}

export default function ScheduleDialog({ onClose }: { onClose(): void }) {
  const [open, setOpen] = useState(true);
  const [first] = useState(() => defaultStart(new Date()));
  const [date, setDate] = useState(first.date);
  const [kind, setKind] = useState<Kind>('mic');
  const [owner, setOwner] = useState<string | null>(null);
  const { members } = useWorkspace();
  const [auto, setAuto] = useState(true);
  const [error, setError] = useState<string | null>(null);

  function close() {
    setOpen(false);
    window.setTimeout(onClose, 150);
  }

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const text = (k: string) => String(f.get(k) ?? '');
    if (kind === 'task') {
      const title = text('title').trim();
      if (!title) return setError('Give the task a name.');
      if (date < todayIso()) return setError('That day has passed. Choose a later one.');
      addTasks([{ title, assignee: owner, due: date, priority: 'medium', sourceNoteId: null }]);
      toast({ text: `“${title}” is on the board, due ${formatDay(date)}.` });
      return close();
    }
    const r = planMeeting({ title: text('title'), date, time: text('time'), people: text('people'), link: kind === 'call' ? text('link') : '', kind, auto }, Date.now());
    if ('error' in r) {
      setError(r.error);
      return;
    }
    const [note] = createNotes([r]);
    toast({ text: `“${note.title}” is planned for ${formatUpcoming(note)}.` });
    if (auto) void askPermissions(kind);
    close();
  }

  return (
    <Dialog open={open} onClose={close} labelledBy={TITLE_ID}>
      <form onSubmit={submit} noValidate>
        <h2 id={TITLE_ID} className="text-[20px] font-medium leading-6 tracking-[-0.01em] text-ink">
          Schedule
        </h2>
        <div className="mt-5 flex flex-col gap-4">
          <Segmented<Kind>
            label="What to schedule"
            layoutId="schedule-kind"
            value={kind}
            options={KINDS}
            onChange={(k) => {
              setKind(k);
              setError(null);
            }}
            className="flex w-full"
          />
          <label>
            <span className={LABEL}>Name</span>
            <input name="title" autoFocus maxLength={200} placeholder={kind === 'task' ? 'Send the budget' : 'Weekly planning'} className={FIELD} />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <span className={LABEL}>Day</span>
              <DateField label="Day" value={date} onChange={(v) => setDate(v ?? todayIso())} className={`${FIELD} press flex items-center gap-2`}>
                <CalendarBlank size={16} aria-hidden className="shrink-0 text-muted" />
                {formatDay(date)}
              </DateField>
            </div>
            {kind === 'task' ? (
              <Combobox label="Owner (optional)" value={owner} options={members} onChange={setOwner} />
            ) : (
              <label>
                <span className={LABEL}>Time</span>
                {/* The browser's own time popup can open past the screen edge, so it is hidden: type or use the arrows. */}
                <input name="time" type="time" defaultValue={first.time} className={`${FIELD} [&::-webkit-calendar-picker-indicator]:hidden`} />
              </label>
            )}
          </div>
          {kind !== 'task' && (
            <>
              <label>
                <span className={LABEL}>People (optional)</span>
                <input name="people" maxLength={400} placeholder="Priya, Marco" className={FIELD} />
              </label>
              {kind === 'call' && (
                <label>
                  <span className={LABEL}>Call link (optional)</span>
                  <input name="link" type="url" inputMode="url" maxLength={500} placeholder="https://meet.google.com/…" className={FIELD} />
                </label>
              )}
              <label className="flex cursor-pointer items-start gap-3 text-[14px] leading-5 text-ink">
                <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-[var(--accent)]" />
                <span>
                  {kind === 'mic' ? 'Start recording by itself' : 'Open the recorder on time'}
                  <span className="mt-0.5 block text-[12px] leading-4 text-muted">
                    {kind === 'mic'
                      ? 'A 10 second countdown lets you stop it. Keep Deskmind open in a tab.'
                      : 'You pick the call’s tab, because browsers do not allow that to happen by itself. Keep Deskmind open in a tab.'}
                  </span>
                </span>
              </label>
            </>
          )}
        </div>
        {error && (
          <p role="alert" className="mt-4 text-[13px] leading-5 text-danger">
            {error}
          </p>
        )}
        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="ghost" size="lg" onClick={close}>
            Cancel
          </Button>
          <Button variant="accent" size="lg" type="submit">
            Schedule
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
