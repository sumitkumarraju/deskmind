// Our own incremental BM25 index (WS-08, D-08). Title and body are separate fields scored
// 2.0 * bm25(title) + bm25(body). N, df and avgdl are per document type so short task
// titles are not penalised against long notes. Updates are O(terms in doc).
import { parseQuery, tokenize } from './tokenize.ts';

export type DocType = 'note' | 'task' | 'decision';
export type SearchDoc = { id: string; type: DocType; title: string; body: string };
export type Hit = { id: string; type: DocType; score: number };
export type SearchResults = { note: Hit[]; task: Hit[]; decision: Hit[]; matchTerms: Set<string> };
export type SearchIndex = {
  upsert(doc: SearchDoc): void;
  remove(id: string): void;
  has(id: string): boolean;
  size(): number;
  search(q: string, limitPerType?: number): SearchResults;
};

const K1 = 1.2;
const B = 0.75;
const TITLE_BOOST = 2.0;
const PREFIX_WEIGHT = 0.7;
const MIN_PREFIX = 2;

type Posting = { tfTitle: number; tfBody: number };
type DocInfo = { type: DocType; lenTitle: number; lenBody: number; terms: string[] };
type TypeStats = { n: number; totalLenTitle: number; totalLenBody: number };

const TYPES: readonly DocType[] = ['note', 'task', 'decision'];

function bm25(tf: number, len: number, avg: number): number {
  if (!tf) return 0;
  const norm = avg > 0 ? len / avg : 1;
  return (tf * (K1 + 1)) / (tf + K1 * (1 - B + B * norm));
}

export function createIndex(): SearchIndex {
  const postings = new Map<string, Map<string, Posting>>();
  const docs = new Map<string, DocInfo>();
  const stats: Record<DocType, TypeStats> = {
    note: { n: 0, totalLenTitle: 0, totalLenBody: 0 },
    task: { n: 0, totalLenTitle: 0, totalLenBody: 0 },
    decision: { n: 0, totalLenTitle: 0, totalLenBody: 0 },
  };

  function remove(id: string): void {
    const info = docs.get(id);
    if (!info) return;
    for (const term of info.terms) {
      const p = postings.get(term);
      if (!p) continue;
      p.delete(id);
      if (!p.size) postings.delete(term);
    }
    const s = stats[info.type];
    s.n--;
    s.totalLenTitle -= info.lenTitle;
    s.totalLenBody -= info.lenBody;
    docs.delete(id);
  }

  function upsert(doc: SearchDoc): void {
    remove(doc.id);
    const tf = new Map<string, Posting>();
    const title = tokenize(doc.title);
    const body = tokenize(doc.body);
    for (const t of title) {
      const p = tf.get(t.term) ?? { tfTitle: 0, tfBody: 0 };
      p.tfTitle++;
      tf.set(t.term, p);
    }
    for (const t of body) {
      const p = tf.get(t.term) ?? { tfTitle: 0, tfBody: 0 };
      p.tfBody++;
      tf.set(t.term, p);
    }
    for (const [term, p] of tf) {
      let m = postings.get(term);
      if (!m) postings.set(term, (m = new Map()));
      m.set(doc.id, p);
    }
    docs.set(doc.id, { type: doc.type, lenTitle: title.length, lenBody: body.length, terms: [...tf.keys()] });
    const s = stats[doc.type];
    s.n++;
    s.totalLenTitle += title.length;
    s.totalLenBody += body.length;
  }

  function search(q: string, limitPerType = 5): SearchResults {
    const { terms, prefix } = parseQuery(q);
    // term -> weight (max of exact 1.0 and prefix 0.7)
    const weights = new Map<string, number>();
    const add = (t: string, w: number) => {
      if (postings.has(t) && (weights.get(t) ?? 0) < w) weights.set(t, w);
    };
    for (const t of terms) add(t, 1);
    if (prefix && prefix.length >= MIN_PREFIX) {
      for (const t of tokenize(prefix)) add(t.term, 1);
      for (const key of postings.keys()) if (key.startsWith(prefix)) add(key, PREFIX_WEIGHT);
    }

    const avg = {} as Record<DocType, { title: number; body: number }>;
    for (const type of TYPES) {
      const s = stats[type];
      avg[type] = { title: s.n ? s.totalLenTitle / s.n : 0, body: s.n ? s.totalLenBody / s.n : 0 };
    }

    const scores = new Map<string, number>();
    for (const [term, w] of weights) {
      const p = postings.get(term)!;
      const df: Record<DocType, number> = { note: 0, task: 0, decision: 0 };
      for (const id of p.keys()) df[docs.get(id)!.type]++;
      for (const [id, post] of p) {
        const info = docs.get(id)!;
        const n = stats[info.type].n;
        const d = df[info.type];
        const idf = Math.log(1 + (n - d + 0.5) / (d + 0.5));
        const a = avg[info.type];
        const s = TITLE_BOOST * bm25(post.tfTitle, info.lenTitle, a.title) + bm25(post.tfBody, info.lenBody, a.body);
        scores.set(id, (scores.get(id) ?? 0) + w * idf * s);
      }
    }

    const out: SearchResults = { note: [], task: [], decision: [], matchTerms: new Set(weights.keys()) };
    for (const [id, score] of scores) out[docs.get(id)!.type].push({ id, type: docs.get(id)!.type, score });
    for (const type of TYPES) {
      out[type].sort((x, y) => y.score - x.score || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
      out[type] = out[type].slice(0, Math.max(0, limitPerType));
    }
    return out;
  }

  return { upsert, remove, search, has: (id) => docs.has(id), size: () => docs.size };
}

/** Plain-data segments for rendering with <mark> React nodes (never HTML strings). */
export function highlight(text: string, matchTerms: ReadonlySet<string>): { text: string; mark: boolean }[] {
  const out: { text: string; mark: boolean }[] = [];
  let pos = 0;
  const push = (s: string, mark: boolean) => {
    if (!s) return;
    const last = out[out.length - 1];
    if (last && last.mark === mark && !mark) last.text += s;
    else out.push({ text: s, mark });
  };
  if (matchTerms.size) {
    for (const t of tokenize(text)) {
      if (!matchTerms.has(t.term)) continue;
      push(text.slice(pos, t.start), false);
      push(text.slice(t.start, t.end), true);
      pos = t.end;
    }
  }
  push(text.slice(pos), false);
  return out;
}

/** Window of about `width` chars with the most hits (first on a tie). */
export function snippet(
  text: string,
  matchTerms: ReadonlySet<string>,
  width = 160,
): { text: string; offset: number; cutStart: boolean; cutEnd: boolean } {
  if (text.length <= width) return { text, offset: 0, cutStart: false, cutEnd: false };
  const hits = matchTerms.size ? tokenize(text).filter((t) => matchTerms.has(t.term)) : [];
  let start = 0;
  let lastEnd = 0;
  if (hits.length) {
    let best = 0;
    let bestCount = 0;
    let bestLast = 0;
    let j = 0;
    for (let i = 0; i < hits.length; i++) {
      if (j < i) j = i;
      while (j + 1 < hits.length && hits[j + 1].end - hits[i].start <= width) j++;
      const count = j - i + 1;
      if (count > bestCount) {
        bestCount = count;
        best = i;
        bestLast = j;
      }
    }
    const first = hits[best].start;
    lastEnd = hits[bestLast].end;
    const slack = Math.max(0, width - (lastEnd - first));
    start = Math.max(0, first - Math.min(30, Math.floor(slack / 2)));
    if (start > 0) {
      // Start on a word boundary without cutting the first hit.
      const ws = text.slice(start, first).search(/\s/);
      if (ws >= 0) start += ws + 1;
    }
  }
  start = Math.min(start, Math.max(0, text.length - width));
  let end = Math.min(text.length, start + width);
  if (end < text.length) {
    const cut = text.slice(Math.max(start, lastEnd), end).search(/\s\S*$/);
    if (cut >= 0) end = Math.max(start, lastEnd) + cut;
  }
  return { text: text.slice(start, end), offset: start, cutStart: start > 0, cutEnd: end < text.length };
}
