// Deskmind dataset builder.
//
// Reads the hand-written rows in data/hand/*.jsonl, adds rows produced by the
// templates below, and writes a leakage-proof train/dev split to
// data/train.jsonl and data/dev.jsonl. Deterministic: fixed seed, sorted inputs,
// so `npm run gen-data` (node scripts/gen-data.ts) is byte-for-byte repeatable.
//
// Split rules (D-22, data/LABELING.md section 7):
// - hand rows are split by whole scenario group; dev gets at least half of them
// - generated rows are split by whole template; 6 templates (all 4 labels) are
//   held out for dev and capped so hand rows stay >= 60% of dev
// - rows are deduped on normalized text (hand rows win), and any row whose
//   normalized text equals a sentence of an eval transcript (data/eval/) is dropped
//
// Node built-ins only, erasable TypeScript only.

import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export type Label = 'action' | 'decision' | 'question' | 'info';
export type Row = {
  text: string;
  label: Label;
  speaker?: string;
  owner?: string | null;
  due?: string;
  prev?: string;
  source: string;
  group: string;
};

export const SEED = 42;
export const LABELS: readonly Label[] = ['action', 'decision', 'question', 'info'];
const ROOT = join(import.meta.dirname, '..');
const HAND_DIR = join(ROOT, 'data/hand');
const EVAL_DIR = join(ROOT, 'data/eval');
const HELD_OUT_TEMPLATES = 6;
const MIN_DEV_HAND = 300;

// ---------------------------------------------------------------------------
// Seeded randomness

export function mulberry32(seed: number): () => number {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Rng = () => number;

export function shuffle<T>(arr: readonly T[], rng: Rng): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = a[i];
    a[i] = a[j];
    a[j] = tmp;
  }
  return a;
}

const pick = <T>(r: Rng, arr: readonly T[]): T => arr[Math.floor(r() * arr.length)];
const chance = (r: Rng, p: number): boolean => r() < p;

// ---------------------------------------------------------------------------
// Slot lists

export const NAMES: readonly string[] = [
  'Priya', 'Tomas', 'Marco', 'Aisha', 'Kenji', 'Olu', 'Fatima', 'Sven', 'Lucía', 'Wei',
  'Dmitri', 'Hana', 'Rahul', 'Chloé', 'José', 'Zoë', 'Ahmed', 'Ingrid', 'Kwame', 'Mei',
  'Nadia', 'Diego', 'Siobhan', 'Arjun', 'Yuki', 'Ben', 'Alex', 'Liz', 'Mike', 'Leila',
  'Omar', 'Rosa', 'Tariq', 'Ewa', 'Matteo', 'Amara', 'Jonas', 'Camille', 'Sanjay', 'Bea',
  'Femi', 'Noor', 'Lena', 'Ines', 'Paulo', 'Gavin', 'Petra', 'Sofia', 'Mateus', 'Anika',
  'Rohan', 'Emeka', 'Astrid', 'Hiroshi', 'Ngozi', 'Bjorn', 'Carmen', 'Farah', 'Luca', 'Thandiwe',
  'Oskar', 'Mariam', 'Javier', 'Ayesha', 'Kofi', 'Elif', 'Dev', 'Sakura', 'Ravi', 'Hamid',
  'Will', 'May', 'Mark', 'Grace',
];
// English-word names are rare in speech, so draw them rarely.
const COMMON_NAMES = NAMES.filter((n) => !['Will', 'May', 'Mark', 'Grace'].includes(n));
const name = (r: Rng): string => (chance(r, 0.04) ? pick(r, ['Will', 'May', 'Mark', 'Grace']) : pick(r, COMMON_NAMES));
const otherName = (r: Rng, not: string): string => {
  let n = name(r);
  while (n === not) n = name(r);
  return n;
};

// [base, past]
const VERBS: readonly (readonly [string, string])[] = [
  ['send over', 'sent over'], ['put together', 'put together'], ['follow up on', 'followed up on'],
  ['sign off on', 'signed off on'], ['review', 'reviewed'], ['update', 'updated'], ['finish', 'finished'],
  ['share', 'shared'], ['draft', 'drafted'], ['clean up', 'cleaned up'], ['double-check', 'double-checked'],
  ['look into', 'looked into'], ['fix', 'fixed'], ['rewrite', 'rewrote'], ['test', 'tested'],
  ['publish', 'published'], ['file', 'filed'], ['refresh', 'refreshed'], ['proofread', 'proofread'],
  ['merge', 'merged'], ['deploy', 'deployed'], ['archive', 'archived'], ['close out', 'closed out'],
  ['write up', 'wrote up'], ['circulate', 'circulated'], ['finalize', 'finalized'], ['check', 'checked'],
  ['approve', 'approved'], ['audit', 'audited'], ['migrate', 'migrated'], ['rebuild', 'rebuilt'],
  ['simplify', 'simplified'], ['translate', 'translated'], ['polish', 'polished'], ['revise', 'revised'],
  ['summarize', 'summarized'], ['prepare', 'prepared'], ['set up', 'set up'], ['chase', 'chased'],
  ['triage', 'triaged'], ['reconcile', 'reconciled'], ['document', 'documented'], ['benchmark', 'benchmarked'],
  ['rerun', 'reran'], ['back up', 'backed up'], ['roll out', 'rolled out'], ['roll back', 'rolled back'],
  ['sanity-check', 'sanity-checked'], ['tidy up', 'tidied up'], ['sort out', 'sorted out'],
  ['go through', 'went through'], ['hand off', 'handed off'], ['pick up', 'picked up'], ['wrap up', 'wrapped up'],
  ['type up', 'typed up'], ['upload', 'uploaded'], ['export', 'exported'], ['forward', 'forwarded'],
  ['price out', 'priced out'], ['scope', 'scoped'], ['estimate', 'estimated'], ['annotate', 'annotated'],
  ['restructure', 'restructured'], ['send', 'sent'], ['present', 'presented'],
];

const OBJECTS: readonly string[] = [
  'pricing deck', 'board deck', 'quarterly report', 'onboarding email', 'release notes', 'vendor contract',
  'renewal quote', 'support macros', 'sales dashboard', 'churn dashboard', 'incident runbook', 'on-call runbook',
  'API docs', 'migration plan', 'hiring plan', 'offsite agenda', 'budget sheet', 'expense report',
  'security questionnaire', 'SOC 2 evidence', 'customer survey', 'NPS results', 'roadmap one-pager',
  'launch checklist', 'press release', 'blog draft', 'landing page copy', 'pricing page', 'feature flag config',
  'staging environment', 'CI pipeline', 'test suite', 'login bug ticket', 'checkout PR', 'search PR',
  'design spec', 'wireframes', 'icon set', 'style guide', 'brand guidelines', 'demo script', 'demo environment',
  'training slides', 'FAQ page', 'help article', 'status page', 'postmortem doc', 'retention policy',
  'privacy notice', 'DPA', 'MSA', 'SOW', 'purchase order', 'vendor invoice', 'payroll export', 'headcount plan',
  'interview rubric', 'job description', 'offer letter', 'onboarding checklist', 'team calendar',
  'action items list', 'OKR draft', 'capacity plan', 'backlog', 'sprint board', 'bug bash list', 'QA plan',
  'load test results', 'cost report', 'AWS bill', 'Slack integration', 'webhook handler', 'billing migration',
  'data export', 'CSV import', 'partner agreement', 'case study', 'webinar slides', 'newsletter',
  'renewal list', 'forecast', 'pipeline report', 'win-loss notes', 'competitive analysis', 'accessibility audit',
  'translation files', 'mobile build', 'app store listing', 'crash report', 'analytics events', 'tracking plan',
];

// Every phrase here is covered by the Date Conventions table in data/LABELING.md.
export const DUES: readonly string[] = [
  'today', 'tonight', 'by EOD', 'by end of day', 'tomorrow', 'by tomorrow', 'by Friday', 'on Friday',
  'by Monday', 'this Thursday', 'next Tuesday', 'next week', 'by end of week', 'by end of month',
  'by end of quarter', 'in 3 days', 'in two weeks', 'within a week', 'within 10 days', 'by the 5th',
  'by the 20th', 'by Jan 12', 'by 12 Jan', 'by 1/12', 'by Q2', 'by 2027-01-15', 'before Wednesday',
  'by next Monday', 'by COB', 'this week',
];
const PAST_TIMES: readonly string[] = [
  'yesterday', 'last week', 'on Monday', 'last Friday', 'two days ago', 'this morning', 'over the weekend',
  'last sprint', 'in November', 'a couple of weeks ago', 'before the holidays', 'on Tuesday night',
  'earlier today', 'last month',
];
const FILLERS: readonly string[] = ['Um, ', 'So ', 'Okay so ', 'Yeah, ', 'I mean, ', 'Uh, ', 'Right, ', 'Alright, ', 'So, um, '];
const URGENCY: readonly string[] = ['asap', 'urgently', 'right away', 'as a priority', 'before anything else', 'first thing'];
const TEAMS: readonly string[] = [
  'the platform team', 'legal', 'finance', 'the data team', 'support', 'design', 'security', 'ops',
  'marketing', 'sales', 'procurement', 'IT',
];
const CUSTOMERS: readonly string[] = [
  'Acme', 'Globex', 'Initech', 'Umbrella', 'Hooli', 'Soylent', 'Tyrell', 'Cyberdyne', 'Vandelay', 'Wonka',
  'Northwind', 'Contoso', 'Fabrikam', 'Pied Piper', 'Stark Industries',
];
const OPTIONS: readonly string[] = [
  'Postgres', 'the annual plan', 'the cheaper vendor', 'Figma', 'weekly releases', 'two-week sprints',
  'the March launch date', 'option B', 'the existing contract', 'Stripe', 'the in-house tool',
  'the smaller venue', 'monthly billing', 'the new logo', 'the blue variant', 'a single region',
  'the managed service', 'option A', 'the current pricing', 'the shorter onboarding flow',
  'the hybrid schedule', 'usage-based pricing', 'the open source library', 'a phased rollout',
  'the Tuesday release train', 'the simpler design', 'the second candidate', 'the three-year term',
  'the original copy', 'the hosted version',
];
const FEATURES: readonly string[] = [
  'Android beta', 'dark mode', 'PDF export', 'SSO on the free tier', 'new pricing tiers', 'price increase',
  'public API', 'mobile rewrite', 'holiday promo', 'freeze exceptions', 'new integrations', 'custom domains',
  'beta program', 'second region',
];
const PERIODS: readonly string[] = ['this quarter', 'this sprint', 'this month', 'this year', 'before launch', 'until the audit is done'];
const EVENTS: readonly string[] = [
  'the launch', 'the board meeting', 'the demo', 'the release', 'the offsite', 'the audit', 'the renewal call',
  'the QBR', 'the code freeze', 'the holidays',
];
const DAYS: readonly string[] = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
const ACKS: readonly string[] = ['Sure', 'Yeah, sure', 'Okay', 'Yep', 'No problem', 'Happy to', 'Sure thing', 'Yeah, okay'];
const BLOCKING: readonly string[] = [
  "it's blocking the release", "it's a blocker for the demo", "it's urgent", 'legal is waiting on it',
  "it's holding up the launch", "the customer is waiting", "it's top priority",
];
const TIMEOFF: readonly string[] = [
  'until Monday', 'this week', 'on parental leave', 'at a conference', 'out sick today', 'on vacation until the 8th',
];
const OPINIONS: readonly string[] = [
  'looks good, honestly', 'is in decent shape', 'is a bit of a mess', 'took way longer than expected',
  'is better than the last version', 'still feels rough to me',
];

// ---------------------------------------------------------------------------
// Templates

type Gen = { text: string; owner?: string | null; due?: string; speaker?: string; prev?: string };
type Template = { id: string; label: Label; count: number; asr?: boolean; make: (r: Rng) => Gen };

const due = (r: Rng, p = 0.55): string | undefined => (chance(r, p) ? pick(r, DUES) : undefined);
const sp = (d: string | undefined): string => (d ? ' ' + d : '');
const obj = (r: Rng): string => pick(r, OBJECTS);
const verb = (r: Rng): readonly [string, string] => pick(r, VERBS);
const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

const TEMPLATES: readonly Template[] = [
  // ---- action ----
  { id: 't01', label: 'action', count: 40, make: (r) => { const n = name(r), d = due(r); return { text: `${n} will ${verb(r)[0]} the ${obj(r)}${sp(d)}.`, owner: n, due: d }; } },
  { id: 't02', label: 'action', count: 40, make: (r) => { const n = name(r), d = due(r, 0.45); return { text: `${n}, can you ${verb(r)[0]} the ${obj(r)}${sp(d)}?`, owner: n, due: d }; } },
  { id: 't03', label: 'action', count: 40, make: (r) => { const s = name(r), d = due(r, 0.6); return { text: `I'll ${verb(r)[0]} the ${obj(r)}${sp(d)}.`, speaker: s, owner: s, due: d }; } },
  { id: 't04', label: 'action', count: 30, make: (r) => { const s = name(r), n2 = otherName(r, s); return { text: `I'll ${verb(r)[0]} the ${obj(r)} and ${n2} can ${verb(r)[0]} the ${obj(r)}.`, speaker: s, owner: s }; } },
  { id: 't05', label: 'action', count: 30, make: (r) => { const n = name(r), d = due(r, 0.4); return { text: `@${n.toLowerCase()} ${verb(r)[0]} the ${obj(r)}${sp(d)}`, owner: n, due: d }; } },
  { id: 't06', label: 'action', count: 32, make: (r) => { const n = name(r), d = due(r, 0.7); return { text: `Action: ${n} to ${verb(r)[0]} the ${obj(r)}${sp(d)}`, owner: n, due: d }; } },
  { id: 't07', label: 'action', count: 30, make: (r) => { const d = due(r); return { text: `Let's ${verb(r)[0]} the ${obj(r)}${sp(d)}.`, owner: null, due: d, speaker: name(r) }; } },
  { id: 't08', label: 'action', count: 30, make: (r) => { const d = due(r, 0.4); return { text: `Can someone ${verb(r)[0]} the ${obj(r)}${sp(d)}?`, owner: null, due: d, speaker: name(r) }; } },
  { id: 't09', label: 'action', count: 30, make: (r) => { const d = due(r, 0.6); return { text: `Please ${verb(r)[0]} the ${obj(r)}${sp(d)}.`, owner: null, due: d }; } },
  { id: 't10', label: 'action', count: 30, make: (r) => { const d = due(r); return { text: `${cap(verb(r)[0])} the ${obj(r)} for ${pick(r, CUSTOMERS)}${sp(d)}.`, owner: null, due: d }; } },
  { id: 't11', label: 'action', count: 30, make: (r) => { if (chance(r, 0.5)) { const n = name(r); return { text: `TODO ${n}: ${verb(r)[0]} the ${obj(r)}`, owner: n }; } return { text: `TODO: ${verb(r)[0]} the ${obj(r)}`, owner: null }; } },
  { id: 't12', label: 'action', count: 30, make: (r) => { const n = name(r), d = due(r, 0.5); return { text: `Could you ${verb(r)[0]} the ${obj(r)}${sp(d)}, ${n}?`, owner: n, due: d }; } },
  { id: 't13', label: 'action', count: 30, make: (r) => { const s = name(r), v = verb(r)[0], o = obj(r), d = due(r, 0.5); return { text: `${pick(r, ACKS)}, I'll ${v} the ${o}${sp(d)}.`, speaker: s, owner: s, due: d, prev: `${s}, can you ${v} the ${o}?` }; } },
  { id: 't14', label: 'action', count: 30, make: (r) => { const n = name(r), d = due(r); return { text: `${n} is going to ${verb(r)[0]} the ${obj(r)}${sp(d)}.`, owner: n, due: d }; } },
  { id: 't15', label: 'action', count: 30, asr: true, make: (r) => { const n = name(r), d = due(r, 0.5); return { text: `${n} can you ${verb(r)[0]} the ${obj(r)}${sp(d)}`, owner: n, due: d, speaker: otherName(r, n) }; } },
  { id: 't16', label: 'action', count: 30, make: (r) => { const n = name(r), d = due(r); return { text: `We agreed ${n} will ${verb(r)[0]} the ${obj(r)}${sp(d)}.`, owner: n, due: d }; } },
  { id: 't17', label: 'action', count: 26, make: (r) => { const d = due(r, 0.5); return { text: `I think we should ${verb(r)[0]} the ${obj(r)}${sp(d)}.`, owner: null, due: d, speaker: name(r) }; } },
  { id: 't18', label: 'action', count: 28, make: (r) => { const s = name(r); return { text: `Let me ${verb(r)[0]} the ${obj(r)} ${pick(r, URGENCY)}.`, speaker: s, owner: s }; } },
  { id: 't19', label: 'action', count: 28, make: (r) => { const n = name(r), d = due(r, 0.5); return { text: `${n} needs to ${verb(r)[0]} the ${obj(r)}${sp(d)}, ${pick(r, BLOCKING)}.`, owner: n, due: d }; } },
  { id: 't20', label: 'action', count: 28, make: (r) => { const n = name(r), d = due(r, 0.6); return { text: `I need you to ${verb(r)[0]} the ${obj(r)}${sp(d)}, ${n}.`, owner: n, due: d }; } },
  { id: 't21', label: 'action', count: 28, make: (r) => { const n = name(r); return { text: `${n}, ${verb(r)[0]} the ${obj(r)} ${pick(r, URGENCY)}, please.`, owner: n }; } },
  { id: 't22', label: 'action', count: 26, make: (r) => { const d = due(r, 0.4); return { text: `Next step is for ${pick(r, TEAMS)} to ${verb(r)[0]} the ${obj(r)}${sp(d)}.`, owner: null, due: d }; } },
  { id: 't23', label: 'action', count: 26, make: (r) => { const s = name(r), d = due(r, 0.7); return { text: `I'm going to ${verb(r)[0]} the ${obj(r)} and loop in ${pick(r, TEAMS)}${sp(d)}.`, speaker: s, owner: s, due: d }; } },

  // ---- decision ----
  { id: 't30', label: 'decision', count: 46, make: (r) => ({ text: `We're going with ${pick(r, OPTIONS)}.` , speaker: name(r) }) },
  { id: 't31', label: 'decision', count: 46, make: (r) => ({ text: `Decided: ${pick(r, OPTIONS)} for the ${obj(r)}.` }) },
  { id: 't32', label: 'decision', count: 46, make: (r) => ({ text: `Okay, final call, we'll stick with ${pick(r, OPTIONS)} for the ${obj(r)}.`, speaker: name(r) }) },
  { id: 't33', label: 'decision', count: 40, make: (r) => ({ text: `Let's keep ${pick(r, OPTIONS)} for the ${obj(r)} for now.`, speaker: name(r) }) },
  { id: 't34', label: 'decision', count: 30, make: (r) => ({ text: `Approved, ${pick(r, OPTIONS)} it is for ${pick(r, CUSTOMERS)}.`, speaker: name(r) }) },
  { id: 't35', label: 'decision', count: 40, make: (r) => ({ text: `Agreed, no ${pick(r, FEATURES)} ${pick(r, PERIODS)}.` }) },
  { id: 't36', label: 'decision', count: 40, make: (r) => ({ text: `We're not doing the ${pick(r, FEATURES)} for ${pick(r, CUSTOMERS)} ${pick(r, PERIODS)}, that's final.` }) },
  { id: 't37', label: 'decision', count: 40, asr: true, make: (r) => ({ text: `ok we decided to go with ${pick(r, OPTIONS)} for the ${obj(r)}`, speaker: name(r) }) },

  // ---- question ----
  { id: 't40', label: 'question', count: 36, make: (r) => ({ text: `Did ${name(r)} ${verb(r)[0]} the ${obj(r)} yet?` }) },
  { id: 't41', label: 'question', count: 36, make: (r) => ({ text: `What's the status on the ${obj(r)} for ${pick(r, CUSTOMERS)}?` }) },
  { id: 't42', label: 'question', count: 36, make: (r) => ({ text: `Is the ${obj(r)} still on track for ${pick(r, DAYS)}?` }) },
  { id: 't43', label: 'question', count: 36, make: (r) => ({ text: `Should we ${verb(r)[0]} the ${obj(r)} before ${pick(r, EVENTS)}?` }) },
  { id: 't44', label: 'question', count: 36, make: (r) => ({ text: `Who's handling the ${obj(r)} for ${pick(r, CUSTOMERS)}?` }) },
  { id: 't45', label: 'question', count: 36, make: (r) => ({ text: `Has anyone heard back from ${pick(r, TEAMS)} about the ${obj(r)}?` }) },
  { id: 't46', label: 'question', count: 36, make: (r) => ({ text: `What's blocking the ${obj(r)}, is it ${pick(r, TEAMS)} again?` }) },
  { id: 't47', label: 'question', count: 30, asr: true, make: (r) => ({ text: `do we know when the ${obj(r)} is going out to ${pick(r, CUSTOMERS)}` }) },

  // ---- info (hard negatives) ----
  { id: 't50', label: 'info', count: 50, make: (r) => ({ text: `${name(r)} ${verb(r)[1]} the ${obj(r)} ${pick(r, PAST_TIMES)}.` }) },
  { id: 't51', label: 'info', count: 40, make: (r) => ({ text: `We could maybe ${verb(r)[0]} the ${obj(r)} at some point.` }) },
  { id: 't52', label: 'info', count: 40, make: (r) => ({ text: `If you look at the ${obj(r)}, ${pick(r, ['the trend is pretty clear', 'the numbers are fine', 'the gap is obvious', 'nothing looks off'])}.` }) },
  { id: 't53', label: 'info', count: 40, make: (r) => { const s = name(r); return { text: `I ${verb(r)[1]} the ${obj(r)} ${pick(r, PAST_TIMES)}, so that's done.`, speaker: s }; } },
  { id: 't54', label: 'info', count: 40, make: (r) => ({ text: `You should always ${verb(r)[0]} the ${obj(r)} before ${pick(r, EVENTS)}.` }) },
  { id: 't55', label: 'info', count: 40, make: (r) => ({ text: `The ${obj(r)} is about ${pick(r, ['ten', 'twenty', 'forty', 'sixty', 'seventy', 'eighty', 'ninety'])} percent done.` }) },
  { id: 't56', label: 'info', count: 40, make: (r) => ({ text: `If ${pick(r, TEAMS)} pushes back, we might have to ${verb(r)[0]} the ${obj(r)}.` }) },
  { id: 't57', label: 'info', count: 40, make: (r) => { const s = name(r); return { text: `I might ${verb(r)[0]} the ${obj(r)} if I get time.`, speaker: s }; } },
  { id: 't58', label: 'info', count: 40, make: (r) => ({ text: `${name(r)}'s ${obj(r)} ${pick(r, OPINIONS)}.` }) },
  { id: 't59', label: 'info', count: 40, asr: true, make: (r) => ({ text: `the ${obj(r)} went out ${pick(r, PAST_TIMES)} without any issues` }) },
  { id: 't60', label: 'info', count: 40, make: (r) => { const n = name(r); return { text: `${n} is ${pick(r, TIMEOFF)}, so ${otherName(r, n)} is covering the ${obj(r)}.` }; } },
  { id: 't61', label: 'info', count: 40, make: (r) => ({ text: `${pick(r, CUSTOMERS)} ${pick(r, ['renewed', 'signed', 'churned', 'upgraded', 'paused'])} ${pick(r, PAST_TIMES)}, according to ${pick(r, TEAMS)}.` }) },
  { id: 't62', label: 'info', count: 36, make: (r) => ({ text: `Thanks ${name(r)}, the ${obj(r)} walkthrough was really helpful.` }) },
];

// ---------------------------------------------------------------------------
// Style transforms

const ASR_RATE = 0.15;
const FILLER_RATE = 0.2;
const TAG_RATE = 0.06;

function toAsr(s: string): string {
  return s
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[.,?!:;]+(?=\s|$)/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function addFiller(r: Rng, s: string): string {
  const first = s.split(/[\s,']/)[0];
  const keep = NAMES.includes(first) || first === 'I' || /^[A-Z]{2,}/.test(first);
  return pick(r, FILLERS) + (keep ? s : s.charAt(0).toLowerCase() + s.slice(1));
}

function styled(r: Rng, t: Template, g: Gen): Gen {
  let text = g.text;
  let d = g.due;
  const lead = text.split(/[\s,:]/)[0];
  const prefixable = !text.startsWith('@') && lead !== 'Action' && lead !== 'TODO' && lead !== 'Decided';
  if (!t.asr && prefixable && chance(r, FILLER_RATE)) text = addFiller(r, text);
  if (t.label === 'action' && !t.asr && prefixable && text.endsWith('.') && chance(r, TAG_RATE)) text = text.slice(0, -1) + ', right?';
  if (t.asr || chance(r, ASR_RATE)) {
    text = toAsr(text);
    if (d) d = toAsr(d);
  }
  return { ...g, text, due: d };
}

// ---------------------------------------------------------------------------
// Normalization (leakage key)

const NAME_SET = new Set(NAMES);

export function normalize(text: string): string {
  return text
    .replace(/[A-ZÀ-Þ][\p{L}]+/gu, (w) => (NAME_SET.has(w) ? ' qqname ' : w))
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[0-9]/g, '0')
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/qqname/g, '<NAME>')
    .replace(/\s+/g, ' ')
    .trim();
}

// Sentences of the eval transcripts, normalized. Eval text must never appear in train/dev.
export function evalSentenceKeys(dir = EVAL_DIR): Set<string> {
  const keys = new Set<string>();
  if (!existsSync(dir)) return keys;
  for (const f of readdirSync(dir).sort()) {
    if (f.endsWith('.json') || f.endsWith('.md')) continue;
    const raw = readFileSync(join(dir, f), 'utf8');
    for (let line of raw.split(/\r?\n/)) {
      line = line
        .replace(/<\/?v[^>]*>/g, ' ')
        .replace(/^\s*\[?\d{1,2}:\d{2}(:\d{2})?([.,]\d+)?\]?\s*/, '')
        .replace(/^[^:]{1,40}:\s+/, '');
      if (/-->/.test(line) || /^\s*\d+\s*$/.test(line) || /^WEBVTT/.test(line)) continue;
      for (const s of line.split(/(?<=[.?!])\s+/)) {
        const k = normalize(s);
        if (k) keys.add(k);
      }
    }
  }
  return keys;
}

// ---------------------------------------------------------------------------
// IO

export function readHand(dir = HAND_DIR): Row[] {
  const rows: Row[] = [];
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.jsonl')).sort()) {
    for (const line of readFileSync(join(dir, f), 'utf8').split('\n')) {
      if (line.trim()) rows.push(JSON.parse(line) as Row);
    }
  }
  return rows;
}

export function serialize(row: Row): string {
  const o: Record<string, unknown> = { text: row.text, label: row.label };
  if (row.speaker !== undefined) o.speaker = row.speaker;
  if (row.owner !== undefined) o.owner = row.owner;
  if (row.due !== undefined) o.due = row.due;
  if (row.prev !== undefined) o.prev = row.prev;
  o.source = row.source;
  o.group = row.group;
  return JSON.stringify(o);
}

// ---------------------------------------------------------------------------
// Build

export type Built = { train: Row[]; dev: Row[]; heldOut: string[]; dropped: number };

export function build(): Built {
  const rng = mulberry32(SEED);
  const evalKeys = evalSentenceKeys();
  const seen = new Set<string>(evalKeys);
  let dropped = 0;

  // Hand rows first: they win every dedupe.
  const hand: Row[] = [];
  for (const row of readHand()) {
    const k = normalize(row.text);
    if (seen.has(k)) { dropped++; continue; }
    seen.add(k);
    hand.push(row);
  }

  // Generated rows. Draw until each template has `count` unique rows (bounded attempts).
  const genByTemplate = new Map<string, Row[]>();
  for (const t of TEMPLATES) {
    const rows: Row[] = [];
    for (let attempt = 0; rows.length < t.count && attempt < t.count * 20; attempt++) {
      const g = styled(rng, t, t.make(rng));
      const k = normalize(g.text);
      if (seen.has(k)) { dropped++; continue; }
      seen.add(k);
      rows.push({
        text: g.text,
        label: t.label,
        speaker: g.speaker,
        owner: t.label === 'action' ? (g.owner ?? null) : undefined,
        due: g.due,
        prev: g.prev,
        source: 'gen:' + t.id,
        group: 'gen:' + t.id,
      });
    }
    genByTemplate.set(t.id, rows);
  }

  // Hand split by scenario group.
  const handGroups = new Map<string, Row[]>();
  for (const row of hand) {
    const g = handGroups.get(row.group) ?? [];
    g.push(row);
    handGroups.set(row.group, g);
  }
  const devHandTarget = Math.max(MIN_DEV_HAND, Math.ceil(hand.length / 2));
  const dev: Row[] = [];
  const train: Row[] = [];
  let devHand = 0;
  for (const gid of shuffle([...handGroups.keys()].sort(), rng)) {
    const rows = handGroups.get(gid) ?? [];
    if (devHand < devHandTarget) { dev.push(...rows); devHand += rows.length; } else train.push(...rows);
  }

  // Template split: hold out whole templates covering all four labels.
  const order = shuffle(TEMPLATES.map((t) => t.id), rng);
  const labelOf = new Map(TEMPLATES.map((t) => [t.id, t.label] as const));
  const heldOut: string[] = [];
  for (const label of LABELS) {
    const id = order.find((x) => labelOf.get(x) === label && !heldOut.includes(x));
    if (id) heldOut.push(id);
  }
  for (const id of order) if (heldOut.length < HELD_OUT_TEMPLATES && !heldOut.includes(id)) heldOut.push(id);
  heldOut.sort();
  // hand / (hand + gen) >= 0.6  <=>  gen <= hand * 2 / 3
  const capPer = Math.floor((devHand * 2) / 3 / heldOut.length);
  for (const t of TEMPLATES) {
    const rows = genByTemplate.get(t.id) ?? [];
    if (heldOut.includes(t.id)) dev.push(...rows.slice(0, capPer));
    else train.push(...rows);
  }

  // Belt and braces: no normalized text in both splits.
  const devKeys = new Set(dev.map((r) => normalize(r.text)));
  const trainClean = train.filter((r) => !devKeys.has(normalize(r.text)));
  dropped += train.length - trainClean.length;

  return { train: shuffle(trainClean, rng), dev: shuffle(dev, rng), heldOut, dropped };
}

function counts(rows: Row[]): string {
  const c: Record<string, number> = {};
  for (const l of LABELS) c[l] = 0;
  for (const r of rows) c[r.label]++;
  const hand = rows.filter((r) => r.source.startsWith('hand:')).length;
  return `${rows.length} rows (hand ${hand}, gen ${rows.length - hand}) ` + LABELS.map((l) => `${l} ${c[l]} (${((100 * c[l]) / rows.length).toFixed(1)}%)`).join(', ');
}

export const TEMPLATE_IDS: readonly string[] = TEMPLATES.map((t) => t.id);

if (import.meta.main) {
  const { train, dev, heldOut, dropped } = build();
  writeFileSync(join(ROOT, 'data/train.jsonl'), train.map(serialize).join('\n') + '\n');
  writeFileSync(join(ROOT, 'data/dev.jsonl'), dev.map(serialize).join('\n') + '\n');
  console.log(`templates: ${TEMPLATES.length}, held out for dev: ${heldOut.join(' ')}`);
  console.log(`train: ${counts(train)}`);
  console.log(`dev:   ${counts(dev)}`);
  console.log(`all:   ${counts([...train, ...dev])}`);
  console.log(`dropped as duplicates or eval overlap: ${dropped}`);
}
