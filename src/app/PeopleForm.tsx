import { useId, useRef, useState, type FormEvent } from 'react';
import { X } from '@phosphor-icons/react';
import { Avatar } from '../components/TaskCard.tsx';
import { Button } from '../components/ui/Button.tsx';
import { addMember, removeMember, useWorkspace } from '../lib/store.ts';
import { FIELD } from './field.ts';

/** The people tasks can belong to: add by name, remove with the cross. Used in first steps and the People dialog. */
export function PeopleForm() {
  const { members } = useWorkspace();
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const id = useId();

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    if (addMember(name)) {
      setName('');
      setError(null);
    } else setError(members.length >= 50 ? 'You can add up to 50 people.' : `${name.trim()} is already on the list.`);
    input.current?.focus();
  }

  return (
    <div className="flex flex-col gap-3">
      <form onSubmit={submit} className="flex gap-2">
        <label htmlFor={id} className="sr-only">
          Name
        </label>
        <input
          ref={input}
          id={id}
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            setError(null);
          }}
          maxLength={40}
          placeholder="Name of a teammate"
          autoComplete="off"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          className={`${FIELD} flex-1`}
        />
        <Button type="submit" className="max-md:h-11">
          Add
        </Button>
      </form>
      {error && (
        <p id={`${id}-error`} role="alert" className="text-[13px] leading-5 text-danger">
          {error}
        </p>
      )}
      {members.length > 0 && (
        <ul aria-label="People" className="flex flex-wrap gap-2">
          {members.map((m) => (
            <li key={m} className="flex h-8 max-w-full items-center gap-2 rounded-full border border-line bg-surface pl-1 text-[14px] leading-5 text-ink [@media(pointer:coarse)]:h-11">
              <Avatar name={m} />
              <span className="min-w-0 truncate">{m}</span>
              <button
                type="button"
                aria-label={`Remove ${m}`}
                onClick={() => {
                  removeMember(m);
                  input.current?.focus();
                }}
                className="press grid size-8 shrink-0 place-items-center rounded-full text-muted hover:text-ink [@media(pointer:coarse)]:size-11"
              >
                <X size={12} weight="bold" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
