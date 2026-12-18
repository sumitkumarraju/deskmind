# Deskmind Labelling Guide

This file is the single source of truth for labelled sentence rows (`data/train.jsonl`, `data/dev.jsonl`, `data/hand/`), for the gold files in `data/eval/`, and for engine behaviour (`src/engine/`). If the engine and this guide disagree, the engine is wrong or this guide must be changed first, in a commit of its own.

## 1. Labels

Every sentence gets exactly one of four labels:

| Label | Meaning |
|-------|---------|
| `action` | A request or commitment for a person or the team to do a concrete future task |
| `decision` | A settled choice with no specific follow-up task |
| `question` | A genuine information-seeking question |
| `info` | Everything else |

## 2. Tie-break rules

1. A request or commitment for a person or the team to do a concrete future task → `action`, even when phrased as a question ("Could you send the logs?", "Can someone own the vendor call?") and even when embedded in a decision ("We agreed Priya will send the deck" → `action`). **Action wins over decision (D-19).** One label per sentence.
2. A settled choice with no specific follow-up task ("We're going with Postgres", "Approved", "Let's keep the current pricing") → `decision`.
3. A genuine information-seeking question ("Did anyone talk to legal?", "Should we move the launch?", "What's the status on billing?") → `question`.
4. Everything else → `info`: past-tense status ("I sent the deck yesterday"), opinions, hypotheticals ("we could maybe look at caching at some point"), generic statements with modals ("you should always back up"), greetings, filler, agenda headings.
5. "Let's" + concrete task → `action` (owner null). "Let's" + choice → `decision`.
6. Bare acknowledgements that accept a task ("Sure, I'll take it", "On it", "Leave it with me") → `action` (owner = speaker). Bare "Sure"/"Sounds good" with no commitment → `info`.
7. Conditional or vague intent without a task ("I might look at it if I have time", "someone should probably think about that eventually") → `info`.

## 3. Owner rules

Precedence, highest first:

1. Explicit named agent ("Priya will send the deck", "Omar's going to redo the icons")
2. @mention ("@grace can you check contrast")
3. Vocative "you" ("Marco, can you…" / "…can you, Marco?")
4. Two-party "you": in a meeting with exactly two speakers, "you" in a request is the other speaker
5. Previous-turn "you": the previous speaker asked a question or named the current speaker, and the current request says "you" → previous speaker
6. First person (I / I'll / I'm going to / let me / my) → the speaker (null when the speaker is unknown)
7. Otherwise null

Further rules:

- "we / let's / us / our team" → owner null (team).
- Generic "you" ("you never know", "if you look at the burndown") is not an owner and does not make a sentence an action.
- "Priya and Tomas will review" → first named (Priya).
- Owners are always written as the roster display name, even when the transcript uses a nickname ("Alex" → "Alexandra Chen"), a misspelling ("Lenna" → "Lena Fischer"), a lowercase ASR form ("diego"), a possessive or contraction ("Omar's going to"), or diacritics ("Chloé" → "Chloe Dubois").
- Zoom unknown-speaker labels (`1: `, `2: `) and `Speaker 1` / `Unknown Speaker` are never owners.
- A roster name that is also an English word (`Will`, `Grace`, `Jack`, `May`) is a name only when capitalised and used as a person ("Will will take the migration"); "Will you…" is a modal and "jack up the budget" is a verb.

## 4. Date Conventions

Let M be the meeting date and wd(M) its weekday. All arithmetic uses UTC year/month/day integers.

| Phrase | Rule | Confidence |
|--------|------|-----------|
| today, tonight, EOD, COB, end of day, by close | M | 0.95 |
| tomorrow, tmrw | M+1 | 0.95 |
| day after tomorrow | M+2 | 0.95 |
| `<weekday>` / by `<weekday>` / on `<weekday>` | next occurrence strictly after M (spoken on a Friday, "Friday" = M+7) | 0.8, or 0.6 when it equals wd(M) |
| this `<weekday>` | occurrence in the current Mon–Sun week. If already past, the next occurrence. If equal to wd(M), M | 0.8 |
| next `<weekday>` | the weekday in next week (Mon-start). Wed M → "next Friday" = M+9; Mon M → "next Friday" = M+11 | 0.65 (genuinely ambiguous; surface low confidence in UI) |
| `<weekday>` morning/afternoon/EOD | same as weekday, time stripped | as weekday |
| end of week, EOW, end of the week, this week | Friday of current week. If M is Sat/Sun, the Friday after | 0.85 |
| end of next week | Friday of next week | 0.85 |
| next week | Monday of next week (consistent with "next `<weekday>`") | 0.7 |
| end of month, EOM | last day of M's month (M itself if M is the last day) | 0.9 |
| end of next month | last day of next month | 0.9 |
| end of quarter, EOQ | last day of current calendar quarter | 0.85 |
| Q1..Q4 (optionally with year) | last day of that quarter, next occurrence not before M's quarter | 0.7 |
| in N days / in N weeks / in a week / in a couple of days / in a few days | M+N, M+7N, M+7, M+2, M+3 (word numbers one..twelve) | 0.9 / 0.9 / 0.9 / 0.7 / 0.5 |
| within N days/weeks | same as "in N" | 0.85 |
| by the 5th / on the 21st | day D of M's month if D >= day(M), else next month. If the month lacks day D (31st in a 30-day month), use the last day of that month | 0.8 |
| Jan 5 / 5 Jan / January 5th / the 5th of January / Jan. 5 / Sept 5 | that date in M's year. If more than 7 days before M, next year | 0.9 |
| with explicit year (Jan 5, 2027 / 5 Jan 2027) | exact | 0.95 |
| 1/5, 5/1 (no year) | en-US: M/D. en-GB/day-first locale: D/M. If one part > 12, it disambiguates regardless of locale. Same roll-forward rule as month names | 0.75 (0.9 when a part > 12) |
| 1/5/27, 1/5/2027 | two-digit year → 20YY | 0.85 |
| 2027-01-05 (ISO) | exact | 0.99 |
| Feb 29 in a non-leap year | invalid → null | - |

**Guards (sources of false positives):**
- Only accept a due phrase when it follows a due cue (`by|before|due|until|on|for|no later than|ahead of|this|next`) or stands alone as a sentence-final temporal adjunct. Reject in past contexts: `last <weekday>`, `yesterday`, `ago`, `since`, `was|were|did|shipped|went ... on Monday`.
- Slashes: reject `n/a`, `24/7`, `50/50`, `1/2 of`, `and/or`, fractions followed by a unit, and version strings (`v1/2`). Require month in 1..12 and day in 1..31.
- Times are not dates: `10:30`, `3.30pm`, `3:30` (also guarded in the segmenter). Numbers followed by `%`, `k`, `ms`, `px` are not days.
- Ordinals: `1st 2nd 3rd 4th..31st`, `first..thirty-first` (optional; the eval only needs digits).
- `phraseStart`/`phraseEnd` must include the cue word ("by Friday") so the title stripper removes "by Friday", not just "Friday".

Gold `due` is filled only for phrases covered by this table; any other temporal phrase (e.g. 'after the holidays', 'end of the sprint', 'soon') gets `due: null`.

A due phrase applies only to the clause that contains it; it is not inherited by other clauses of the same sentence.

Gold `duePhrase` is the phrase as written in the transcript, including the cue word when one is present ("by Friday", "before 12/15").

## 5. Clause split convention

(Research Pattern 8, D-26.)

- One sentence with two actions where each side has its own agent or its own verb ("Priya will send the deck and Tomas will fix the crash"; "I'll draft it and also book the room") → two gold actions with disjoint `text` spans that exclude the conjunction.
- Coordinated objects or agents ("send the deck and the notes"; "Priya and Tomas will review") → one action.
- A right clause with no agent inherits the left clause's owner.
- Split points: `, and` / ` and ` / ` and then ` / ` and also ` / `; ` / ` then ` / ` plus `, only when the right side starts (after optional `also/then`) with a name or pronoun + modal, or with an action verb and the left side already has a verb.

## 6. Dedupe convention

(D-09.) The same task restated later in the meeting is ONE gold action located at its first occurrence; later restatements go in `alsoAt`. Owner and due are the union of what is said across occurrences.

Gold `duePhrase` must appear in the first-occurrence `text`. Eval transcripts are written so that whenever a repeated action has a due date, the date is said at the first occurrence (a restatement may repeat it, e.g. "for Friday").

## 7. Sentence data schema

(D-13.) One JSON object per line in `data/train.jsonl` and `data/dev.jsonl`:

```json
{ "text": "Can you send the logs by Friday?", "label": "action", "speaker": "Priya", "owner": "Marco", "due": "by Friday", "prev": "Marco, are you free this week?", "source": "hand:standup-01", "group": "hand:standup-01" }
```

- `text` (required): the sentence.
- `label` (required): `action | decision | question | info`.
- `speaker` (optional): speaker of the sentence.
- `owner` (optional): owner per section 3.
- `due` (optional): the due phrase as written, not a date.
- `prev` (optional): the previous utterance when the label depends on it.
- `source` (required): `hand:<id>` for hand-written rows, `gen:<templateId>` for generated rows.
- `group` (required): the split unit (template id or hand scenario id). A group never appears in both train and dev.

## 8. Gold file schema

One `data/eval/<id>.gold.json` per eval transcript:

```json
{
  "id": "01-zoom-standup",
  "file": "01-zoom-standup.transcript.vtt",
  "format": "vtt",
  "asr": false,
  "meetingDate": "2026-12-16",
  "locale": "en-US",
  "roster": ["Priya Patel", "Tomas Silva", "Marco Rossi", "Amara Okafor"],
  "actions": [
    { "text": "exact unique substring of the transcript covering this action clause",
      "title": "Send the revised pricing deck to Acorn",
      "owner": "Priya Patel",
      "due": "2026-12-18",
      "duePhrase": "by Friday",
      "alsoAt": ["exact unique substring of a later repeat of the same action"] }
  ],
  "decisions": [ { "text": "exact unique substring" } ],
  "questions": [ { "text": "exact unique substring" } ]
}
```

- `format` is one of: `vtt | srt | vtt-like | timestamp-name | name-timestamp | zoom-live | meet | name-colon | plain` (same union as `TranscriptFormat` in src/engine/types.ts).
- `owner` is a roster entry exactly, or null. `due` is `YYYY-MM-DD` or null; `duePhrase` is null iff `due` is null, and when non-null it appears (case-insensitive) inside `text`.
- `alsoAt` is optional; omit when the action is not repeated.
- Gold `title` is built only from the words of `text` itself: strip owner prefix, modal, filler ("I think", "maybe", "so", "okay", "um", "yeah"), the due phrase, a trailing comma clause that only explains why (", it is blocking two customers", ", because legal asked", ", so that support can reply") and trailing punctuation, capitalize, imperative verb first (D-08). Never paraphrase from other turns.
- Every `text` and `alsoAt` entry occurs exactly once in the transcript, and no two spans in one file overlap.
- `scripts/gold.test.ts` enforces all of the above.

## 9. Eval matching rule

A predicted action matches a gold action when their raw character spans overlap (gold span = `indexOf(text)` in the transcript; also try each `alsoAt` span) AND title token-F1 >= 0.5 after lowercasing, stripping punctuation and removing stopwords; greedy one-to-one matching by highest token-F1. Owner accuracy and due accuracy are computed over matched pairs only (null equals null). Decisions and questions match by span overlap.

Unmatched predictions (false positives) and unmatched gold actions (false negatives) are listed with their text in `data/eval/REPORT.md` so errors can be inspected.

## 10. Integrity

Eval transcripts and gold files are frozen once committed. They are never used for training, never copied into data/hand or templates, and never edited to match engine output. A gold change is allowed only to fix a violation of this guide, and must be listed in data/eval/REPORT.md.
