---
phase: 01-extraction-engine
plan: 02
subsystem: engine
tags: [dates, people, owner-resolution, parsing, tdd]
requires: []
provides:
  - "src/engine/dates.ts: findDue, findAllDues, parseIsoDate, formatIso, addDays, weekday, lastDayOfMonth, todayIso"
  - "src/engine/people.ts: normalizeName, jaroWinkler, damerauLevenshtein, matchRoster, matchSpeaker, findNames, resolveOwner"
affects: [01-06 orchestration]
tech-stack:
  added: []
  patterns:
    - "Civil-date math on {y,m,d} via Date.UTC/getUTC*; only todayIso reads local fields"
    - "Single linear tokenizer + token-array matching (no backtracking regex over full input)"
    - "Staged roster matching where a tie at any stage returns null"
key-files:
  created:
    - src/engine/dates.ts
    - src/engine/dates.test.ts
    - src/engine/people.ts
    - src/engine/people.test.ts
  modified: []
decisions:
  - "today/tomorrow absorb a trailing time-of-day suffix ('tomorrow EOD' is one phrase = tomorrow)"
  - "Short weekday forms that are English words (sun, sat, wed, mon) only count when capitalised"
  - "'due' in front of a cue is included in the phrase span ('due by tomorrow')"
  - "Fuzzy name matching requires both query and roster first name to be 4+ chars (prevents 'Same' -> 'Sam')"
  - "Unknown capitalised token before a modal is an explicit owner even with a non-empty roster (per plan); e.g. 'Design will review' -> 'Design'"
metrics:
  duration: "~25 min"
  completed: 2026-12-18
  tasks: 2
  files: 4
---

# Phase 1 Plan 02: Dates and People Summary

Own relative-date parser (UTC civil-date math, one rule per Date Conventions row, past/slash/time guards, cue-inclusive spans) and roster/pronoun resolver (NFKD normalisation, Jaro-Winkler + OSA Damerau-Levenshtein, nickname groups, explicit > @mention > vocative-you > first-person precedence). Both modules are self-contained with zero imports.

## Tasks

| Task | Name | Commits | Files |
|------|------|---------|-------|
| 1 | Relative date parser with UTC civil-date math | 648000d (test), c6ba88a (feat) | src/engine/dates.ts, src/engine/dates.test.ts |
| 2 | Roster matching and pronoun owner resolution | 69c5984 (test), 6c25828 (feat) | src/engine/people.ts, src/engine/people.test.ts |

## Verification

- `node --test src/engine/dates.test.ts src/engine/people.test.ts`: 104 pass, 0 fail under TZ=America/Los_Angeles, Asia/Kolkata and Pacific/Kiritimati (dates: 58, people: 46)
- 200 KB adversarial inputs ("by by by", "1/1/1/...", 50k digits, repeated "in a couple of", "end of the") each well under 500 ms
- 500-entry roster x 200 fuzzy queries under 1 s
- `npx tsc -b` exit 0; strict standalone tsc over the four files clean; `npx vite build` succeeds
- Acceptance greps: no `new Date('...')` / `new Date(y, m, d)` in dates.ts, `Date.UTC` present, zero `^import` lines in both modules, `normalize('NFKD')` in people.ts

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] "tomorrow EOD" produced two matches and findDue picked EOD (today)**
- **Found during:** Task 1 sanity probing
- **Fix:** today/tomorrow consume a trailing time-of-day suffix like weekdays do; added a test
- **Files modified:** src/engine/dates.ts, src/engine/dates.test.ts
- **Commit:** c6ba88a

**2. [Rule 2 - Robustness] Overlapping cue spans**
- **Fix:** a cue word already consumed by the previous match is not re-used as the next phrase's start, so findAllDues spans are always disjoint
- **Commit:** c6ba88a

**3. [Rule 2 - Security] Dynamic RegExp from speaker name**
- **Fix:** replaced a speaker-name-built RegExp (previous-turn name check, empty-roster case) with token comparison to avoid regex injection and empty-pattern matches
- **Commit:** 6c25828

Extra tests beyond the plan: per-row table tests (so the >= 30 test count names each phrase), Mon/Sun short-form and mid-sentence bare-weekday rejection, app first-name roster (`['Priya','Tomas','Marco','Amara']`), full-name span, "previous turn named the speaker" branch.

## Notes for Plan 06

- `resolveOwner` maps `speaker`/`previousSpeaker` through `matchSpeaker` when a roster exists, so callers can pass raw labels.
- When a request-"you" clause cannot be resolved it returns null without falling back to the speaker (prevents "can you send me the logs" -> speaker).
- Hedged first person ("I think we should...") is treated as team (null owner).
- Label-style prefixes (`Name: ...`, up to 3 capitalised words, not a stopword) are explicit even when the name is not in the roster.

## Known Stubs

None.

## Self-Check: PASSED
