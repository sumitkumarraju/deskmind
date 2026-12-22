// Ask (P-03): local question answering over one note with our own BM25 index. Each sentence is a
// tiny document; the best matching sentences come back with highlight parts. No LLM, no network,
// no RegExp built from user input (T-3.2-02).
import { splitSentences } from '../engine/segment.ts';
import { createIndex, highlight } from './search/index.ts';

export type NoteSentence = {
  text: string;
  start: number;
  end: number;
  kind?: 'action' | 'decision' | 'question' | 'info';
  speaker?: string | null;
};

export type AskHit = { text: string; start: number; end: number; score: number; parts: { text: string; mark: boolean }[] };

const MAX_SENTENCES = 2000;
const MAX_QUESTION = 200;
/** Words that say nothing about the topic: a sentence sharing only these with the question is no answer. */
const SMALL_WORDS = new Set(
  'a an the of to in on at by for from with and or is are was were be do does did has have had will would can could should who whom whose what when where why how which that this these those it its we i you he she they our my your'.split(' '),
);

/** The question without its small words, or as typed when nothing else is left. */
function topic(q: string): string {
  return q.split(/\s+/).filter((w) => !SMALL_WORDS.has(w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''))).join(' ') || q;
}

/** Engine sentences when given (raw offsets already), else our splitter over the body. */
export function noteSentences(body: string, sentences?: readonly NoteSentence[]): NoteSentence[] {
  const src: readonly NoteSentence[] = sentences ?? splitSentences(body);
  const out: NoteSentence[] = [];
  for (const s of src) {
    if (out.length >= MAX_SENTENCES) break;
    const text = s.text.trim();
    if (!text) continue;
    const lead = s.text.indexOf(text);
    const start = s.start + Math.max(0, lead);
    const item: NoteSentence = { text, start, end: start + text.length };
    if (s.kind) item.kind = s.kind;
    if (s.speaker !== undefined) item.speaker = s.speaker;
    out.push(item);
  }
  return out;
}

export function ask(sentences: readonly NoteSentence[], question: string, limit = 3): AskHit[] {
  const q = question.trim().slice(0, MAX_QUESTION);
  if (!q || !sentences.length) return [];
  const ix = createIndex();
  const n = Math.min(sentences.length, MAX_SENTENCES);
  for (let i = 0; i < n; i++) ix.upsert({ id: String(i), type: 'note', title: '', body: sentences[i].text });
  const results = ix.search(topic(q), limit);
  const out: AskHit[] = [];
  for (const hit of results.note) {
    if (!(hit.score > 0)) continue;
    const s = sentences[Number(hit.id)];
    if (!s) continue;
    out.push({ text: s.text, start: s.start, end: s.end, score: hit.score, parts: highlight(s.text, results.matchTerms) });
  }
  return out;
}
