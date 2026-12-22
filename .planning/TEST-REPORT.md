# Deskmind test report

Independent test, 22 and 23 December 2026, up to commit `b6f2641`.

Setup: Apple M5, macOS, Chrome for Testing 153, temporary profiles, sound output off, speech models already cached. The microphone was a file played into Chrome's fake device. No physical microphone was used by the tester. The owner tried the voice separately, including Hinglish, and says it works well.

**Verdict:** the code is ready to push. English, Spanish and synthetic or clear Hinglish work well. Tamil, Bengali and Telugu do not work. The open issues below include two wording decisions to take before judges see the site.

## Areas

| Area | Result | Evidence |
|---|---|---|
| 1 Homepage, film, /extension | Pass | Five widths, light and dark: no sideways scroll, no console errors, no outside requests. Film starts muted, sound, captions and pause work, it pauses off screen. Reduced motion: no autoplay. The zip downloads, loads in Chrome, and the site detects it |
| 2 First use | Pass | Guest entry, walkthrough shown once, `?demo=1` (6 tasks, 2 decisions), empty state, unknown routes, missing note |
| 3 Notes | Pass after fixes | Typing survives an immediate reload. Folders, delete, undo. txt, vtt, srt, ics and UTF-16 import. Bad files get a clear message. Storage-full banner appears |
| 4 Extraction, review, board, decisions | Pass after fixes | Edit, add, re-extract without duplicates, mouse and keyboard drag, filter, critical path, loop refused, undo, drift, Ask, search |
| 5 Recording, English, Hinglish, Hindi, Spanish, Japanese, Chinese | Pass with limits | See the language table |
| 5 Recording, Tamil, Bengali, Telugu | **Fail** | Transcripts are not usable |
| 5 Recording, edge cases | Pass after fixes | Silence, 2% volume, denied microphone, offline with cached models, close, discard, record again, reload while recording, 5-minute recordings, language switches |
| 6 Call and extension | Pass | `scripts/check-extension.mjs`: 34 checks pass, run again after the speech and interface fixes. Own full calls: live tasks, discard, closed call tab, closed Deskmind tab, silent call, denied microphone, three calls in a row |
| 6 Real Google Meet, Zoom, Teams pages | **Not tested** | Only a local page that plays speech |
| 7 Accounts, teams, sync, local stack | Pass | `scripts/check-teams.mjs` passes. Sign-up keeps guest work, join by code, a move synced in 7.1 s and a delete in 4.3 s, no note body in any backend request, Keep and Remove at sign-out |
| 7 Cloud deployment, email verification, social sign-in, offline edit then sync | **Not tested** | The AWS account is not active |
| 8 Widths, themes, keyboard, accessibility, no blue | Pass after fixes | 375, 768, 1024, 1440 and 1920 px, light and dark. axe at 375 and 1440 px: only small-target notices left. Keyboard only from the homepage to the board works |
| 8 Speed | Pass | Production build: LCP 0.37 s, CLS 0.033 or less, 58 to 60 fps scroll, one 333 ms pause while scrolling on desktop |
| 9 Claims | Two to decide | See below |
| Static build without accounts (Vercel setup) | Pass after a fix, locally | Clean copy without `infra`, `video`, `.planning`. `/app`, `/login` and deep links open the workspace, one recording and one full extension call work. Tested with `vite preview`, so `vercel.json` rewrites and headers were **not** tested |

Gates: `npm test` 707 pass, 0 fail (bundle budget included). `tsc -b` clean. Build works. Lint: warnings only.

## Languages

"Human" is a recording of real speakers. "Synthetic" is a computer voice reading a short meeting text with known tasks. WER and CER are word and character error rates, lower is better. Seconds are from Stop until the tasks are shown. Human clips are the last run on the fixed build unless noted. They hold no planned tasks, so "tasks found" matters only for the synthetic rows.

| Language | Clip | Detected | Transcript quality | Tasks found | Seconds after Stop |
|---|---|---|---|---|---|
| English | human, 37 s | English | 4.5% WER | none in the text | 0.1 |
| English | synthetic, 11.5 s | English | 0% WER | all: 2 tasks, 1 decision | 0.5 |
| English | 5 minutes | English | right | 3 tasks and the decisions | 0.1 |
| English, no WebGPU | synthetic, 11.5 s | English | 0% WER | not scored | 1.8 and 3.2 |
| Indian English | human, 45 s | English and Hinglish, note labelled Hinglish | readable, reference text incomplete | none | 0.8 |
| Hinglish | human, 73 s | English first, then Hinglish | mostly right, reference uses another spelling | none (1 false task in an earlier run) | 1.0 |
| Hinglish | synthetic, 12 s | Hinglish | one phrase wrong ("WhatsApp" as "Bhaag se") | 2 of 3 | 0.7 |
| Hinglish, no WebGPU | synthetic, 12 s | Hinglish | 20% WER | not scored | 2.9 |
| Hinglish | 5 minutes | Hinglish | right | 8 tasks and the decision | 0.6 |
| Hindi | human, 39 s and 50 s | Hinglish | mostly right, written in Latin letters | none | 0.9 |
| Hindi | synthetic | Hinglish | one phrase wrong | 2 tasks, 1 decision | 0.8 |
| Spanish | human, 39 s | Spanish | 6.6% and 9.8% WER in two runs | 1 false decision in the last run | 0.9 |
| Spanish | synthetic | Spanish | 0% WER | 1 of 2, decision missed | 3.2 |
| Japanese | human, 45 s | Japanese | 17.3% and 19.4% CER in two runs, poor English translation | none | 2.4 |
| Japanese | synthetic | Japanese | 4.9% CER | 2 of 2, decision missed | 2.4 |
| Chinese | human, 62 s | Chinese | 13.8% CER (61.5% before the fixes), poor English translation | none | 0.1 (8.8 before) |
| Chinese | synthetic | Chinese | 2.9% CER | decision found, 1 wrong task | 4.1 |
| Tamil | human, 65 s | Hinglish (wrong) | **not usable** | 0 | 0.1 (8.0 in an earlier run) |
| Tamil | synthetic | Hinglish (wrong) | **not usable** | 0 | 0.3 |
| Bengali | human, 52 s | Bengali | **not usable**, mixed scripts | 0 | 24.0 (17.7 in an earlier run) |
| Telugu | human, 33 s | Telugu | **not usable**, Devanagari letters. The English translation is partly right but invents a sentence | 0 | 17.3 |
| Telugu | synthetic | Hinglish (wrong) | **not usable** | 0 | 0.8 |
| English, Hinglish, Spanish, English in one recording | synthetic | every switch | right | 3 tasks, 2 decisions, one task merged | 0.3 |

Synthetic rows with WebGPU, except English, were measured before the last speech fix (`444b708`).

## Fixed

| Commit | Fix |
|---|---|
| `cde99a5` | Background hiss after digital silence was transcribed |
| `1795629` | A looped sentence was repeated dozens of times |
| `444b708` | Short rustles became invented sentences |
| `7235480` | Notes over 1,000,000 characters were cut on reload. The limit is now 5,000,000. The number in the existing truncation test changed with it |
| `441c1fd` | Binary files imported as garbage. Windows-1252 text is now read |
| `ec23e4f` | The caret jumped when a transcript arrived |
| `542937d` | Numbered tasks merged, refusals became tasks, checkbox marks stayed in titles |
| `292e0b4` | Ask answered with sentences that share only small words |
| `144eace` | Wording of the decision change label |
| `0ce5e62` | Focus was lost after removing a blocker |
| `f95dcde` | Card names did not tell screen readers the owner, date and priority |
| `964970d` | The "Saved" label had too little contrast |
| `620c23c` | Blue sky and highlights on the login page |
| `b6f2641` | The extension page offered sign-in on a site without accounts |
| `3395a05`, `a28d65b` | Out-of-date speech claims in the article, third-party notice |
| `781d97b` | The search speed test failed on a busy machine. It takes the fastest of 5 runs, same limits |

Extraction scores on the evaluation set are the same before and after the engine changes.

## Still open

Decide before showing the site:

1. The homepage card says "Nothing leaves this device". That is true on the static site. It is too broad with accounts: tasks, decisions and note titles sync to the team backend.
2. `?demo=1` shows a "Hindi recording" with speaker names, Devanagari and a perfect translation. The recorder writes Hindi in Latin letters and does not name speakers.
3. The language picker offers Tamil, Bengali and Telugu without a warning. The README says they are not usable.
4. The site names Google Meet, Zoom and Teams. Try one real call on each before the demo.
5. The README gives Stop times for English and Hinglish only. Other languages took 0.1 to 24 s.
6. The Amplify build does not set `DESKMIND_ORIGIN`, so an Amplify site hides the extension download. `vercel.json` does set it.
7. The README and article still have TODOs for the live address and cost.

Smaller limits:

- A task renamed in review is offered again after a second extraction. Repeated identical decisions are listed twice.
- "(Priya, 12/30)" leaves "(Priya, )" in the title and finds no owner.
- Only the first 1,000,000 characters of a note are read for tasks.
- The search preview shows the start of the note, not the match.
- A very short text, such as "Call Ravi.", in more than 10 s of audio is reported as no speech.
- From reading the code, not run: discarding a new recording while an earlier transcript is finishing would cancel that transcript.
- Words merge when both sides of a call talk at once. The README says so.
- For Hinglish, "English translation" holds only the requests, plans and decisions that the rules understood.

## Not tested

Real meeting sites, any cloud or Vercel deployment, email verification, social sign-in, offline edits that sync later, a physical microphone, first-time model download on a slow connection, Windows, Android, iOS, Safari, Firefox, and real screen reader software.
