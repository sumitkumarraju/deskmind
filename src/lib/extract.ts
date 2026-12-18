// Rule-based extractor. The trained ONNX token classifier replaces it behind this same signature.

export type Priority = 'low' | 'medium' | 'high';

export type ActionItem = {
  title: string;
  owner: string | null;
  due: string | null;
  priority: Priority;
  start: number;
  end: number;
};

export type Extraction = {
  actions: ActionItem[];
  decisions: { text: string; start: number; end: number }[];
};

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

// Modal cues mark an action anywhere in a sentence; bare verbs only count as an imperative opener.
const ACTION_CUE = /\b(will|needs? to|has to|should|must|to ?do|action item|follow up|follow-up|can you|please|let's)\b/i;
const IMPERATIVE =
  /^(send|prepare|draft|review|fix|ship|schedule|book|update|write|share|set up|check|finish|call|email|follow up|create|add|remove|test|plan|ask)\b/i;
const DECISION = /\b(decided|agreed|decision|we'll go with|going with|approved)\b/i;
const URGENT = /\b(urgent|asap|blocker|blocking|critical|today|eod)\b/i;
const OWNER_PREFIX = /^(?:@)?([A-Z][a-z]+)(?:\s+and\s+[A-Z][a-z]+)?(?:\s*:\s*|\s+(?:will|needs? to|has to|should|must|to|can)\b)/;
const OWNER_MENTION = /@([A-Za-z][\w-]*)/;
const DUE =
  /\b(?:by|before|due|on|until)\s+(today|tonight|eod|tomorrow|next week|end of (?:the )?week|(?:next\s+)?(?:mon|tues|wed|thurs|fri|sat|sun)[a-z]*|\d{1,2}(?:st|nd|rd|th)?\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{1,2}(?:st|nd|rd|th)?)\b/i;

function iso(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function resolveDue(phrase: string, now: Date): string | null {
  const p = phrase.toLowerCase().trim();
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const plus = (n: number) => iso(new Date(day.getFullYear(), day.getMonth(), day.getDate() + n));

  if (p === 'today' || p === 'tonight' || p === 'eod') return plus(0);
  if (p === 'tomorrow') return plus(1);
  if (p === 'next week') return plus(7);
  if (p.startsWith('end of')) return plus((5 - day.getDay() + 7) % 7);

  const weekday = WEEKDAYS.findIndex((w) => p.replace(/^next\s+/, '').startsWith(w.slice(0, 3)));
  if (weekday >= 0) {
    let diff = (weekday - day.getDay() + 7) % 7 || 7;
    if (p.startsWith('next ')) diff += 7;
    return plus(diff);
  }

  const dayFirst = p.match(/^(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3})/);
  const monthFirst = p.match(/^([a-z]{3})[a-z]*\s+(\d{1,2})/);
  const parts = dayFirst ? [dayFirst[2], dayFirst[1]] : monthFirst ? [monthFirst[1], monthFirst[2]] : null;
  if (parts) {
    const month = MONTHS.indexOf(parts[0]);
    if (month < 0) return null;
    let date = new Date(day.getFullYear(), month, Number(parts[1]));
    if (date < day) date = new Date(day.getFullYear() + 1, month, Number(parts[1]));
    return iso(date);
  }
  return null;
}

function cleanTitle(sentence: string, owner: string | null, duePhrase: string | null): string {
  let t = sentence.trim().replace(/^[-*•\d.)\s]+/, '');
  if (owner) {
    t = t
      .replace(new RegExp(`^@?${owner}(?:\\s+and\\s+[A-Z][a-z]+)?\\s*:\\s*`), '')
      .replace(new RegExp(`^@?${owner}(?:\\s+and\\s+[A-Z][a-z]+)?\\s+(?:will|needs? to|has to|should|must|to|can)\\s+`), '')
      .replace(new RegExp(`@${owner}\\b\\s*`), '');
  }
  t = t.replace(/^(?:action(?: item)?|todo|to do)\s*:\s*/i, '').replace(/^(?:we|i)\s+(?:will|need to|should)\s+/i, '');
  if (duePhrase) t = t.replace(duePhrase, '');
  t = t.replace(/\s{2,}/g, ' ').replace(/[\s,;.]+$/, '').trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
}

function sentences(text: string): { text: string; start: number }[] {
  const out: { text: string; start: number }[] = [];
  const re = /[^.!?\n]+[.!?]?/g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const raw = m[0];
    const lead = raw.length - raw.trimStart().length;
    const trimmed = raw.trim();
    if (trimmed.length > 3) out.push({ text: trimmed, start: m.index + lead });
  }
  return out;
}

export function extract(text: string, now: Date = new Date()): Extraction {
  const result: Extraction = { actions: [], decisions: [] };

  for (const s of sentences(text)) {
    const end = s.start + s.text.length;
    if (DECISION.test(s.text)) {
      result.decisions.push({ text: s.text.replace(/[.!?]$/, ''), start: s.start, end });
      continue;
    }

    const body = s.text.replace(/^[-*•\d.)\s]+/, '');
    const ownerMatch = body.match(OWNER_PREFIX) ?? body.match(OWNER_MENTION);
    const owner = ownerMatch && !/^(We|I|It|This|That|They|The|Please|Lets?)$/.test(ownerMatch[1]) ? ownerMatch[1] : null;
    const cued = ACTION_CUE.test(body) || IMPERATIVE.test(body.replace(/^(?:action(?: item)?|todo|to do)\s*:\s*/i, ''));
    if (!owner && (!cued || body.split(/\s+/).length < 4)) continue;

    const dueMatch = s.text.match(DUE);
    result.actions.push({
      title: cleanTitle(s.text, owner, dueMatch?.[0] ?? null),
      owner,
      due: dueMatch ? resolveDue(dueMatch[1], now) : null,
      priority: URGENT.test(s.text) ? 'high' : dueMatch ? 'medium' : 'low',
      start: s.start,
      end,
    });
  }
  return result;
}
