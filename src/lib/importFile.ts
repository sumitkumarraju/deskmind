// Import validation (D-02). Callers must call checkFile before reading the file so a huge
// file is never read into memory. MIME types are unreliable for transcripts; only the
// extension is checked.

export const MAX_IMPORT_BYTES = 2 * 1024 * 1024;
export const IMPORT_EXTS = ['.txt', '.md', '.vtt', '.srt', '.ics'] as const;
export const MAX_IMPORT_FILES = 5;
/** Shown wherever transcripts are imported (Zoom cloud .vtt/.txt, Meet .txt, Teams .vtt or copied .docx text). */
export const IMPORT_LABEL = 'Import a Zoom, Meet or Teams transcript';
export const IMPORT_ACCEPT = '.txt,.md,.vtt,.srt,.ics,text/plain,text/vtt,text/calendar';

export type ImportProblem = 'type' | 'docx' | 'size' | 'empty' | 'read' | 'too-many';

function extOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot < 0 ? '' : name.toLowerCase().slice(dot);
}

export function checkFile(name: string, size: number): { ok: true } | { ok: false; problem: 'type' | 'docx' | 'size' } {
  const ext = extOf(name);
  // A Teams .docx is a zip archive; its copied text imports fine as .txt (vtt-like shape in ingest).
  if (ext === '.docx' || ext === '.doc') return { ok: false, problem: 'docx' };
  if (!(IMPORT_EXTS as readonly string[]).includes(ext)) return { ok: false, problem: 'type' };
  if (!(size <= MAX_IMPORT_BYTES)) return { ok: false, problem: 'size' };
  return { ok: true };
}

/**
 * The text of an imported file. UTF-8 first (UTF-16 by its byte order mark), then Windows-1252, which
 * older tools still export. Null for something that is not text, such as a renamed PDF or a damaged file.
 */
export function decodeText(bytes: Uint8Array): string | null {
  const utf16 = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : null;
  let text: string;
  try {
    text = new TextDecoder(utf16 ?? 'utf-8', { fatal: true }).decode(bytes);
  } catch {
    text = new TextDecoder(utf16 ?? 'windows-1252').decode(bytes);
  }
  // Text has no control characters besides tabs and line breaks; one in a hundred is already binary.
  let control = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c < 32 && c !== 9 && c !== 10 && c !== 12 && c !== 13) control++;
  }
  return control > text.length / 100 ? null : text;
}

export function prepareBody(text: string): { ok: true; body: string } | { ok: false; problem: 'empty' } {
  const body = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  if (body.trim() === '') return { ok: false, problem: 'empty' };
  return { ok: true, body };
}

/** Calendar exports (.ics) become meeting note shells instead of one transcript note. */
export function isCalendarFile(name: string): boolean {
  return extOf(name) === '.ics';
}

export function titleFromFile(name: string): string {
  const dot = name.lastIndexOf('.');
  const base = dot < 0 ? name : name.slice(0, dot);
  const t = base.replace(/[-_]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t) return 'Untitled note';
  return (t.charAt(0).toUpperCase() + t.slice(1)).slice(0, 120);
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export function importMessage(problem: ImportProblem, name: string, size?: number): string {
  switch (problem) {
    case 'type':
      return `Can't import “${name}”. Use a .txt, .md, .vtt, .srt or calendar .ics file.`;
    case 'docx':
      return `“${name}” is a Word file. Open it, copy all the text and paste it into a new note, or save it as .txt.`;
    case 'size':
      return `“${name}” is ${formatBytes(size ?? 0)}. The limit is 2 MB.`;
    case 'empty':
      return `“${name}” is empty. Nothing to import.`;
    case 'read':
      return `Couldn't read “${name}”. Save it as plain text and try again.`;
    case 'too-many':
      return `Imported the first ${MAX_IMPORT_FILES} files. Drop the rest separately.`;
  }
}
