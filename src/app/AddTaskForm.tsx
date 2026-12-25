import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Button } from '../components/ui/Button.tsx';
import { addMember, addTasks, useWorkspace } from '../lib/store.ts';
import { toast } from '../lib/toast.ts';
import { FIELD } from './field.ts';

/** Adds one task by hand. A new owner name also joins the people list. */
export function AddTaskForm({ autoFocus, onCancel }: { autoFocus?: boolean; onCancel?(): void }) {
  const { members } = useWorkspace();
  const [title, setTitle] = useState('');
  const [owner, setOwner] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const id = useId();

  useEffect(() => {
    if (autoFocus) input.current?.focus();
  }, [autoFocus]);

  function submit(e: FormEvent) {
    e.preventDefault();
    const text = title.trim();
    if (!text) return;
    const typed = owner.trim().replace(/\s+/g, ' ');
    const known = members.find((m) => m.toLowerCase() === typed.toLowerCase());
    if (typed && !known) addMember(typed);
    addTasks([{ title: text, assignee: known ?? (typed || null), due: null, priority: 'medium', sourceNoteId: null }]);
    toast({ text: `Added “${text}” to the board` });
    setTitle('');
    setOwner('');
    input.current?.focus();
  }

  return (
    <form
      onSubmit={submit}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && onCancel) onCancel();
      }}
      className="flex flex-wrap gap-2"
    >
      <label htmlFor={id} className="sr-only">
        Task
      </label>
      <input ref={input} id={id} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} placeholder="What needs doing?" autoComplete="off" className={`${FIELD} flex-[2_1_200px]`} />
      <label htmlFor={`${id}-owner`} className="sr-only">
        Owner
      </label>
      <input
        id={`${id}-owner`}
        value={owner}
        onChange={(e) => setOwner(e.target.value)}
        maxLength={40}
        list={`${id}-people`}
        placeholder="Owner (optional)"
        autoComplete="off"
        className={`${FIELD} flex-[1_1_130px]`}
      />
      <datalist id={`${id}-people`}>
        {members.map((m) => (
          <option key={m} value={m} />
        ))}
      </datalist>
      <Button type="submit" className="max-md:h-11">
        Add task
      </Button>
      {onCancel && (
        <Button variant="ghost" onClick={onCancel} className="max-md:h-11">
          Close
        </Button>
      )}
    </form>
  );
}
