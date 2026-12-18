// Offset-preserving tokenizer for search and highlights. Each character is folded on its
// own so token offsets always point into the ORIGINAL string (whole-string NFKD would
// change its length). Linear time, no user-built RegExp.
import { foldChar, stem } from '../../engine/normalize.ts';

export type Token = { term: string; start: number; end: number };

type Run = { folded: string; start: number; end: number };

const WORD = /[\p{L}\p{N}]/u;
const MARK = /^\p{M}+$/u;
const DIGIT = /^\p{N}$/u;

function runs(text: string): Run[] {
  const out: Run[] = [];
  let folded = '';
  let start = -1;
  let i = 0;
  const flush = (end: number) => {
    if (start >= 0) {
      const ok = folded.length > 1 || DIGIT.test(folded);
      if (ok) out.push({ folded, start, end });
    }
    folded = '';
    start = -1;
  };
  for (const ch of text) {
    // Combining marks continue the current run (decomposed input like "e" + U+0301).
    if (start >= 0 && MARK.test(ch)) {
      i += ch.length;
      continue;
    }
    const f = foldChar(ch);
    if (f && WORD.test(f)) {
      if (start < 0) start = i;
      folded += f;
    } else {
      flush(i);
    }
    i += ch.length;
  }
  flush(i);
  return out;
}

export function tokenize(text: string): Token[] {
  return runs(text).map((r) => ({ term: stem(r.folded), start: r.start, end: r.end }));
}

/** All tokens but the last are terms. The last is a prefix while it is still being typed. */
export function parseQuery(q: string): { terms: string[]; prefix: string | null } {
  const rs = runs(q);
  if (!rs.length) return { terms: [], prefix: null };
  const last = rs[rs.length - 1];
  const head = rs.slice(0, -1).map((r) => stem(r.folded));
  if (last.end === q.length && last.folded.length >= 2) return { terms: head, prefix: last.folded };
  return { terms: [...head, stem(last.folded)], prefix: null };
}
