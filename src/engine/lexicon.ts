// Shared word lists for the engine. Every entry is lowercase and trimmed; abbreviations carry no trailing dot.

export const ABBREVIATIONS: ReadonlySet<string> = new Set([
  'mr', 'mrs', 'ms', 'dr', 'prof', 'sr', 'jr', 'st', 'vs', 'etc', 'e.g', 'i.e', 'approx', 'no', 'inc', 'ltd',
  'co', 'corp', 'dept', 'est', 'fig', 'jan', 'feb', 'mar', 'apr', 'jun', 'jul', 'aug', 'sep', 'sept', 'oct',
  'nov', 'dec', 'mon', 'tue', 'tues', 'wed', 'thu', 'thur', 'thurs', 'fri', 'sat', 'sun', 'u.s', 'u.k', 'a.m',
  'p.m', 'eg', 'ie', 'cf', 'al', 'nos', 'vol', 'ext', 'tel', 'mt', 'ave', 'blvd', 'rd', 'apt', 'gen', 'gov',
  'sgt', 'capt', 'col', 'lt', 'hon', 'rev', 'min', 'max', 'misc', 'ref', 'p.s', 'n.b', 'q1', 'q2', 'q3', 'q4',
]);

export const MODALS: readonly string[] = [
  'will', "'ll", 'shall', 'should', 'must', 'can', 'could', 'would', 'might', 'may', 'need', 'needs', 'have',
  'has', 'going', 'gonna', 'got',
];

export const COMMIT_CUES: readonly string[] = [
  "i'll", 'i will', 'i can', "i'm going to", 'let me', "i'll take", "i'll own", "i'll handle", 'will do', 'on it',
  "i've got it", 'leave it with me',
];

export const REQUEST_CUES: readonly string[] = [
  'can you', 'could you', 'would you', 'will you', 'please', "you'll", 'you should', 'you need to', 'can someone',
  'could someone', 'someone needs to', 'make sure',
];

export const DECISION_CUES: readonly string[] = [
  'decided', 'agreed', 'decision', "we'll go with", 'going with', 'approved', 'settled on', 'final call',
  "let's go with", "we're keeping", "we'll keep", 'signed off', 'consensus', 'the plan is',
];

export const URGENCY_CUES: readonly string[] = [
  'urgent', 'asap', 'blocker', 'blocking', 'critical', 'top priority', 'today', 'eod', 'end of day', 'immediately',
  'right away', 'p0',
];

export const FILLERS: readonly string[] = [
  'i think', 'i guess', 'maybe', 'so', 'okay', 'ok', 'um', 'uh', 'like', 'basically', 'actually', 'just', 'yeah',
  'alright', 'right', 'well', 'you know', 'kind of', 'sort of',
];

export const ACTION_VERBS: readonly string[] = [
  // communication
  'send', 'email', 'call', 'ping', 'message', 'text', 'reply', 'respond', 'answer', 'tell', 'ask', 'notify',
  'inform', 'remind', 'update', 'share', 'forward', 'post', 'announce', 'contact', 'reach out', 'follow up',
  'circle back', 'loop in', 'check in', 'sync', 'meet', 'talk to', 'chat with', 'introduce', 'connect',
  'escalate', 'flag', 'raise', 'mention', 'brief', 'debrief', 'present', 'demo', 'pitch', 'invite', 'welcome',
  // writing and documents
  'draft', 'write', 'rewrite', 'edit', 'proofread', 'review', 'revise', 'summarize', 'document', 'publish',
  'outline', 'note', 'record', 'transcribe', 'translate', 'format', 'print', 'sign', 'fill out', 'fill in',
  'submit', 'file', 'log', 'jot down', 'write up', 'type up', 'annotate', 'comment',
  // planning and scheduling
  'schedule', 'reschedule', 'book', 'reserve', 'plan', 'organize', 'arrange', 'coordinate', 'set up', 'prepare',
  'prep', 'plan out', 'line up', 'block', 'block off', 'calendar', 'confirm', 'cancel', 'postpone', 'move',
  'push', 'pull in', 'prioritize', 'deprioritize', 'assign', 'reassign', 'delegate', 'own', 'handle', 'take',
  'pick up', 'take over', 'estimate', 'budget', 'scope', 'forecast', 'track', 'chase', 'nudge',
  // engineering
  'fix', 'ship', 'build', 'deploy', 'release', 'merge', 'rebase', 'commit', 'push out', 'roll out', 'rollback',
  'roll back', 'revert', 'patch', 'hotfix', 'debug', 'reproduce', 'investigate', 'look into', 'dig into',
  'diagnose', 'triage', 'test', 'retest', 'verify', 'validate', 'benchmark', 'profile', 'audit', 'monitor',
  'alert', 'migrate', 'refactor', 'implement', 'code', 'prototype', 'spike', 'configure', 'install',
  'uninstall', 'upgrade', 'downgrade', 'bump', 'tag', 'label', 'backfill', 'clean up', 'archive',
  'delete', 'remove', 'add', 'create', 'rename', 'open', 'close', 'reopen', 'resolve', 'tidy up', 'automate',
  'script', 'integrate', 'wire up', 'hook up', 'enable', 'disable', 'turn on', 'turn off', 'toggle', 'restart',
  'reset', 'rotate', 'provision', 'spin up', 'tear down', 'containerize', 'optimize', 'speed up', 'harden',
  'secure', 'encrypt', 'back up', 'restore', 'sanitize', 'lint', 'pair on', 'unblock', 'land',
  // data and analysis
  'analyze', 'research', 'compare', 'collect', 'gather', 'compile', 'measure', 'calculate', 'count', 'survey',
  'interview', 'evaluate', 'assess', 'check', 'double check', 'look at', 'look over', 'go through', 'dig up',
  'pull', 'pull together', 'export', 'import', 'upload', 'download', 'sort', 'tally', 'map', 'model', 'chart',
  'graph', 'report', 'crunch',
  // business operations
  'order', 'buy', 'purchase', 'renew', 'pay', 'invoice', 'bill', 'refund', 'quote', 'negotiate', 'approve',
  'reject', 'hire', 'onboard', 'offboard', 'train', 'coach', 'mentor', 'recruit', 'source', 'screen', 'sign up',
  'register', 'apply', 'request', 'procure', 'expense', 'reimburse', 'reconcile', 'close out', 'wrap up',
  'finalize', 'finish', 'complete', 'deliver', 'hand off', 'handover', 'launch', 'kick off', 'start',
  // design and content
  'design', 'sketch', 'mock up', 'wireframe', 'redesign', 'polish', 'tweak', 'adjust', 'change', 'improve',
  'clarify', 'simplify', 'consolidate', 'combine', 'split', 'restructure', 'reorganize', 'standardize',
  'shoot', 'film', 'photograph', 'render',
];

export const PRONOUNS_FIRST: readonly string[] = ['i', "i'll", "i'm", 'me', 'my', 'let me', "i've", "i'd"];
export const PRONOUNS_TEAM: readonly string[] = ['we', "we'll", "let's", 'us', 'our', 'our team'];
export const WH_WORDS: readonly string[] = ['who', 'what', 'when', 'where', 'why', 'how', 'which', 'whose', 'whom'];

export const SPEAKER_DENY: ReadonlySet<string> = new Set([
  'action', 'action item', 'action items', 'todo', 'to do', 'note', 'notes', 'decision', 'decisions', 'agenda',
  'q', 'a', 're', 'fyi', 'next steps', 'update', 'summary', 'owner', 'due', 'http', 'https', 'attendees', 'title',
  'date', 'time', 'subject', 'topic',
]);

// Past-tense evidence: a sentence that reports finished work is info, not an action.
export const PAST_MARKERS: readonly string[] = [
  'yesterday', 'last', 'ago', 'already', 'earlier', 'was', 'were', 'did', 'had', "didn't", "wasn't", "weren't",
];

export const IRREGULAR_PAST: readonly string[] = [
  'sent', 'wrote', 'took', 'made', 'went', 'met', 'ran', 'built', 'bought', 'gave', 'told', 'said', 'got',
  'found', 'spoke', 'began', 'chose', 'drew', 'fell', 'felt', 'kept', 'left', 'lost', 'paid', 'saw', 'sold',
  'spent', 'stood', 'thought', 'won', 'brought', 'caught', 'taught', 'heard', 'held', 'led', 'meant', 'knew',
  'grew', 'threw', 'flew', 'drove', 'rode', 'broke', 'woke', 'forgot', 'understood', 'became', 'came', 'did',
  'had', 'was', 'were', 'shipped', 'merged', 'fixed', 'done', 'gone', 'written', 'taken', 'given', 'seen',
];
