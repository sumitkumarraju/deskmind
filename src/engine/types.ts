// Shared engine contracts. String unions only (no enums) so Node can strip the types natively.

export type SentenceKind = 'action' | 'decision' | 'question' | 'info';
export const SENTENCE_KINDS = ['action', 'decision', 'question', 'info'] as const;

export type Priority = 'low' | 'medium' | 'high';
export type OwnerSource = 'explicit' | 'pronoun' | 'mention' | null;
export type Locale = 'en-US' | 'en-GB';

export type TranscriptFormat =
  | 'vtt'
  | 'srt'
  | 'vtt-like'
  | 'timestamp-name'
  | 'name-timestamp'
  | 'zoom-live'
  | 'meet'
  | 'name-colon'
  | 'plain';

/** Maps `length` chars of turn.text starting at `textStart` to the raw input starting at `rawStart`. */
export type OffsetRun = { textStart: number; rawStart: number; length: number };

export type Turn = {
  speaker: string | null;
  text: string;
  startSec: number | null;
  /** Raw index of the first text character. */
  offset: number;
  runs: OffsetRun[];
};

/** `meetingDate` is always a 'YYYY-MM-DD' string, never a Date. */
export type ExtractOptions = { meetingDate?: string; roster?: readonly string[]; locale?: Locale };

export type Sentence = {
  text: string;
  kind: SentenceKind;
  confidence: number;
  probs: Record<SentenceKind, number>;
  turnIndex: number;
  speaker: string | null;
  start: number;
  end: number;
};

export type Action = {
  title: string;
  text: string;
  owner: string | null;
  ownerSource: OwnerSource;
  due: string | null;
  duePhrase: string | null;
  dueConfidence: number | null;
  priority: Priority;
  confidence: number;
  start: number;
  end: number;
  turnIndex: number;
};

export type Decision = { text: string; confidence: number; start: number; end: number; turnIndex: number };

export type Question = {
  text: string;
  confidence: number;
  start: number;
  end: number;
  turnIndex: number;
  speaker: string | null;
};

export type MeetingStats = { ms: number; words: number; chars: number; truncated: boolean };

export type MeetingResult = {
  format: TranscriptFormat;
  turns: Turn[];
  sentences: Sentence[];
  actions: Action[];
  decisions: Decision[];
  questions: Question[];
  stats: MeetingStats;
};

export const MAX_INPUT_CHARS = 1_000_000;
