// Extractive summary (P-02): our own algorithm, no AI API. Each candidate sentence is scored by
// BM25 centrality (how strongly the rest of the note matches its terms), boosted for decisions and
// actions plus a mild lead bias. The top K, minus near duplicates, come back in document order.
import { createIndex } from './search/index.ts';
import { tokenize } from './search/tokenize.ts';
import type { NoteSentence } from './ask.ts';

export type SummaryLine = { text: string; start: number; end: number };

const MAX_CANDIDATES = 400;
const MIN_TOKENS = 5;
const DUP_JACCARD = 0.6;

function jaccard(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  let inter = 0;
  for (const t of a) if (b.has(t)) inter++;
  const union = a.size + b.size - inter;
  return union ? inter / union : 0;
}

export function summarize(sentences: readonly NoteSentence[], opts?: { max?: number }): SummaryLine[] {
  type Cand = { s: NoteSentence; terms: string[]; set: Set<string> };
  const cands: Cand[] = [];
  for (const s of sentences) {
    if (cands.length >= MAX_CANDIDATES) break;
    const text = s.text.trim();
    if (s.kind === 'question' || text.endsWith('?')) continue;
    const terms = tokenize(text).map((t) => t.term);
    if (terms.length < MIN_TOKENS) continue;
    cands.push({ s, terms, set: new Set(terms) });
  }
  const n = cands.length;
  if (!n) return [];
  const line = (c: Cand): SummaryLine => ({ text: c.s.text, start: c.s.start, end: c.s.end });
  if (n === 1) return [line(cands[0])];

  const ix = createIndex();
  cands.forEach((c, i) => ix.upsert({ id: String(i), type: 'note', title: '', body: c.s.text }));
  const scored = cands.map((c, i) => {
    // Trailing space: every term is exact, none is treated as a typed prefix.
    const hits = ix.search(`${[...c.set].join(' ')} `, 50).note;
    let central = 0;
    for (const h of hits) if (h.id !== String(i)) central += h.score;
    central /= Math.sqrt(c.terms.length);
    const kindBoost = c.s.kind === 'decision' ? 1.4 : c.s.kind === 'action' ? 1.2 : 1;
    const lead = 1 + 0.3 * (1 - i / n);
    return { c, i, score: central * kindBoost * lead };
  });
  scored.sort((a, b) => b.score - a.score || a.i - b.i);

  const max = Math.max(1, opts?.max ?? 5);
  const k = Math.min(n, Math.max(Math.min(2, max), Math.min(max, Math.round(n * 0.15))));
  const chosen: Cand[] = [];
  for (const x of scored) {
    if (chosen.length >= k) break;
    if (chosen.some((c) => jaccard(c.set, x.c.set) > DUP_JACCARD)) continue;
    chosen.push(x.c);
  }
  return chosen.map(line).sort((a, b) => a.start - b.start);
}

export function recapText(x: {
  title: string;
  summary: readonly SummaryLine[];
  decisions: readonly string[];
  actions: readonly { title: string; owner: string | null; due: string | null }[];
}): string {
  const parts: string[] = [x.title.trim() || 'Meeting recap'];
  if (x.summary.length) parts.push(['Summary', ...x.summary.map((s) => `- ${s.text}`)].join('\n'));
  if (x.decisions.length) parts.push(['Decisions', ...x.decisions.map((d) => `- ${d}`)].join('\n'));
  if (x.actions.length) {
    const rows = x.actions.map((a) => {
      const meta = [a.owner, a.due ? `due ${a.due}` : null].filter(Boolean).join(', ');
      return `- ${a.title}${meta ? ` (${meta})` : ''}`;
    });
    parts.push(['Action items', ...rows].join('\n'));
  }
  return parts.join('\n\n');
}
