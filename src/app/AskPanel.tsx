// Ask tab (P-03): local question answering over one note with our BM25 index. Hits are note
// sentences rendered as React text with <mark> parts (no innerHTML, T-3.2-06); nothing leaves the tab.
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { MagnifyingGlass } from '@phosphor-icons/react';
import { Button } from '../components/ui/Button.tsx';
import type { MeetingResult } from '../engine/types.ts';
import { ask, noteSentences, type AskHit } from '../lib/ask.ts';
import { plural } from '../lib/format.ts';

type Props = {
  body: string;
  result: MeetingResult | null;
  onJump(start: number, end: number): void;
};

const DEBOUNCE_MS = 200;
const MAX_QUERY = 200;

function suggestionsFor(result: MeetingResult | null): string[] {
  const out = ['decided'];
  const owner = result?.actions.find((a) => a.owner)?.owner;
  if (owner) out.push(owner);
  out.push('due');
  return out;
}

export function AskPanel({ body, result, onJump }: Props) {
  const [input, setInput] = useState('');
  const [query, setQuery] = useState('');
  const sentences = useMemo(() => noteSentences(body, result?.sentences), [body, result]);
  const hits: AskHit[] = useMemo(() => (query.trim() ? ask(sentences, query) : []), [sentences, query]);
  const suggestions = useMemo(() => suggestionsFor(result), [result]);

  // Typing runs the query after a short pause; Enter / Ask runs it at once.
  useEffect(() => {
    if (input === query) return undefined;
    const t = window.setTimeout(() => setQuery(input), DEBOUNCE_MS);
    return () => window.clearTimeout(t);
  }, [input, query]);

  function submit(e: FormEvent) {
    e.preventDefault();
    setQuery(input);
  }

  function run(q: string) {
    setInput(q);
    setQuery(q);
  }

  const asked = query.trim().length > 0;

  return (
    <div className="flex flex-col gap-4">
      <form role="search" onSubmit={submit} className="flex flex-col gap-2">
        <label htmlFor="ask-note" className="text-[12px] font-medium leading-4 text-muted">
          Ask this note
        </label>
        <div className="flex gap-2">
          <div className="relative min-w-0 flex-1">
            <MagnifyingGlass size={16} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <input
              id="ask-note"
              type="search"
              value={input}
              maxLength={MAX_QUERY}
              autoComplete="off"
              placeholder="Who owns the pricing page?"
              onChange={(e) => setInput(e.target.value)}
              className="h-9 w-full rounded-lg border border-line bg-surface pl-9 pr-3 text-[16px] leading-6 text-ink outline-none placeholder:text-muted focus-visible:border-line-strong md:text-[14px] md:leading-5 [@media(pointer:coarse)]:h-11"
            />
          </div>
          <Button type="submit" variant="primary" disabled={!input.trim()} className="[@media(pointer:coarse)]:h-11">
            Ask
          </Button>
        </div>
      </form>

      <p aria-live="polite" className={asked ? 'text-[12px] leading-4 text-muted' : 'sr-only'}>
        {!asked ? '' : hits.length > 0 ? `${plural(hits.length, 'answer', 'answers')} from this note` : 'No sentence in this note matches. Try other words.'}
      </p>

      {!asked && (
        <div className="flex flex-col gap-2">
          <p className="text-[13px] leading-5 text-muted">Try asking about</p>
          <div className="flex flex-wrap gap-2">
            {suggestions.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => run(s)}
                className="press h-8 rounded-full border border-line bg-surface px-3 text-[13px] leading-5 text-ink hover:bg-sunken [@media(pointer:coarse)]:h-11"
              >
                {s}
              </button>
            ))}
          </div>
        </div>
      )}

      {hits.length > 0 && (
        <ol className="flex flex-col gap-2">
          {hits.map((h) => (
            <li key={`${h.start}:${h.end}`}>
              <button
                type="button"
                onClick={() => onJump(h.start, h.end)}
                className="press w-full rounded-xl border border-line bg-surface p-3 text-left text-[14px] leading-5 text-ink hover:bg-sunken"
              >
                {h.parts.map((p, i) =>
                  p.mark ? (
                    <mark key={i} className="rounded-sm bg-accent-soft text-ink">
                      {p.text}
                    </mark>
                  ) : (
                    <span key={i}>{p.text}</span>
                  ),
                )}
              </button>
            </li>
          ))}
        </ol>
      )}

      <p className="text-[12px] leading-4 text-muted">Answers come from your note with on-device search. No AI service sees it.</p>
    </div>
  );
}
