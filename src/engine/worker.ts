// Web Worker entry (D-11): runs extractMeeting off the main thread. Requests cross a structured-clone
// boundary, so their shape is validated before use (T-01-18).
import { extractMeeting } from './extract.ts';
import type { ExtractOptions } from './types.ts';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

type Request = { id: number; input: string; opts?: ExtractOptions };

function validate(data: unknown): Request | null {
  if (!data || typeof data !== 'object') return null;
  const d = data as Record<string, unknown>;
  if (typeof d.id !== 'number' || !Number.isInteger(d.id)) return null;
  if (typeof d.input !== 'string') return null;
  const o = d.opts;
  if (o !== undefined && (o === null || typeof o !== 'object' || Array.isArray(o))) return null;
  const opts = (o ?? {}) as Record<string, unknown>;
  if (opts.meetingDate !== undefined && (typeof opts.meetingDate !== 'string' || !DATE_RE.test(opts.meetingDate))) return null;
  if (opts.roster !== undefined) {
    if (!Array.isArray(opts.roster) || opts.roster.length > 500) return null;
    if (!opts.roster.every((r) => typeof r === 'string' && r.length <= 100)) return null;
  }
  if (opts.locale !== undefined && opts.locale !== 'en-US' && opts.locale !== 'en-GB') return null;
  return {
    id: d.id,
    input: d.input,
    opts: {
      meetingDate: opts.meetingDate as string | undefined,
      roster: opts.roster as string[] | undefined,
      locale: opts.locale as ExtractOptions['locale'],
    },
  };
}

self.onmessage = (e: MessageEvent) => {
  const req = validate(e.data);
  if (!req) {
    const raw = e.data as { id?: unknown } | null;
    const id = raw && typeof raw.id === 'number' && Number.isInteger(raw.id) ? raw.id : -1;
    self.postMessage({ id, error: 'invalid request' });
    return;
  }
  try {
    const result = extractMeeting(req.input, req.opts);
    self.postMessage({ id: req.id, result });
  } catch (err) {
    self.postMessage({ id: req.id, error: String(err) });
  }
};
