<!-- generated-by: gsd-doc-writer -->
# Deskmind

Turn meeting notes, transcripts and recordings into assigned tasks, without sending the meeting anywhere.

Deskmind is a team workspace. You paste, import or record a meeting, and a few milliseconds later you get actions with an owner, a due date and a priority, plus the meeting's decisions and open questions. Every AI step runs in your browser on an extraction engine and classifier we wrote and trained ourselves, so meeting content is never sent to an AI provider.

**Live app:** https://deskmind.amplify.app (AWS Amplify Gen 3: hosting, sign-in and Postgres)

**Demo video (91 s):** https://youtu.be/6aPMeYciY0s

**Hackathon:** AWS "Amplify Your Ideas", category #workplace-efficiency.

---

## Contents

- [Who it is for](#who-it-is-for)
- [Features](#features)
- [Privacy model](#privacy-model)
- [Architecture](#architecture)
- [Run locally](#run-locally)
- [Browser extension](#browser-extension)
- [Deploy to AWS Amplify Gen 3](#deploy-to-aws-amplify-gen-3)
- [Engine evaluation](#engine-evaluation)
- [Cost to run](#cost-to-run)
- [Built with the AWS Agent Toolkit](#built-with-the-aws-agent-toolkit)
- [Credits and licenses](#credits-and-licenses)

## Who it is for

The person who runs the weekly standup or planning call for a small team, takes the notes, and then has to turn them into a "who does what by when" list before the next meeting.

The problem: AI meeting assistants do this well, but they work by sending the recording or transcript to a model provider. Many small teams cannot do that, because their meetings cover customers, pricing and people. Deskmind gives them the same list while the meeting stays on their own machine.

## Features

**On-device extraction engine and our own classifier.** A TypeScript pipeline with no ML or NLP libraries. It reads 9 transcript formats (WebVTT, SRT, Zoom, Teams, Meet, Otter, name-colon, plain notes), splits sentences and clauses, resolves "I'll" to the speaker and "you" to the person addressed, matches names against the roster (typos, nicknames, @mentions), and parses relative dates such as "end of month", "in 3 days" or "by the 5th". Each sentence is labelled action, decision, question or info by our own hashed-feature softmax classifier, trained by `npm run train` on 2,243 sentences we wrote, quantized to int8 and temperature-calibrated. The weights file (`src/engine/weights/classifier.v1.json`) is about 86 KB. It runs in a Web Worker; a 2,000-word transcript takes a median of about 6.5 ms.

**On-device recording that writes as you talk, in English, Hindi and Hinglish.** Record a meeting in the browser and the tasks are there when you press Stop. Speech-to-text runs Whisper models through transformers.js in its own Web Worker: the encoder on WebGPU where the browser has it, on WebAssembly otherwise. The recording is cut at pauses and every piece is transcribed while people are still talking, so only the last piece is left after Stop and the wait does not grow with the length of the meeting. Tasks and decisions appear in the dialog as they are said.

Languages switch by themselves, piece by piece. English goes to Whisper tiny.en. Hindi and Hinglish go to an open Whisper fine-tune that writes them in Latin letters ("WhatsApp install karo"), and our own rules (`src/speech/hinglish.ts`, no model) turn the requests, plans and decisions into the English the engine reads ("Install WhatsApp"). When it is unclear whether a piece is English or Hinglish, it is checked with the Hinglish model and the words decide. Any other language goes to Whisper small, which translates it to English for the tasks first and adds the transcript to the note afterwards. The note keeps both. A switch on the note shows the transcript in the language that was spoken, in English, or both; the same choice is in the recording dialog, is remembered, and is used for reports. Tasks are always in English. "I also speak Hindi or Hinglish" is on by default for browsers set to Hindi or an Indian locale or time zone; it loads that model up front and tips unclear pieces towards a check. The picker can force a language.

Downloads happen once and are cached: about 100 MB for English and language detection (87 MB without WebGPU), 125 MB more for Hindi and Hinglish, and up to 252 MB more the first time another language is heard. English speakers need only the first.

<a id="speech-accuracy"></a>**Speech accuracy, measured on human recordings.** Word error rate (character error rate for Japanese and Chinese), lower is better. Hindi and Hinglish are scored by sound, because the same word can be spelled in two scripts. The sets are small (12 to 35 clips each), so read them as a guide, not a benchmark.

| Speech | Before | Now | Good enough to rely on |
|--------|--------|-----|------------------------|
| English, native speakers (FLEURS) | 11.7% | 9.5% | Yes |
| English, Hindi speakers, spontaneous (HiACC) | 18.4% | 19.3% | Yes, check names |
| Hinglish, spontaneous (HiACC) | over 100% | 25.2% | Yes for tasks, check details |
| Hindi, spontaneous (HiACC) | 49.1% | 22.3% | Yes for the transcript; tasks from everyday phrases |
| Spanish (FLEURS) | 5.2% | 5.2% | Yes |
| Japanese (FLEURS) | 13.4% | 13.8% | Yes, check the translated wording |
| Chinese (FLEURS) | 21.8% | 19.9% | Usable, check the translated wording |
| Tamil (FLEURS) | 69.9% | 70.4% | No |
| Bengali (FLEURS) | over 100% | over 100% | No |
| Telugu (FLEURS) | over 100% | over 100% | No |

Whisper knows 99 languages and the app will try any of them, but we have only measured the ones above. Better Tamil, Bengali and Telugu models exist; the ones we found with a usable licence and format are 600 MB or more, too large for a browser download.

From Stop to tasks on screen, in Chrome on an Apple M5 with the models cached: English 0.3 s and Hinglish 0.5 s, the same for a 1-minute and a 5-minute recording. Without WebGPU, English takes about 1 s and Hinglish about 3 s.

**Record a call, both sides.** Two ways, one engine. In the workspace, "Record a call" uses the browser's own tab picker and mixes that tab's sound with your microphone. The browser extension (`extension/`, Chrome, Edge and Brave) starts from a click on the meeting tab and shows live tasks and open questions in a side panel beside the call. The extension holds no audio and makes no network request: the browser hands the tab's sound to the Deskmind tab, which plays it back to you and transcribes it on the device. See [Browser extension](#browser-extension).

**Review with the below-60% flag.** Extracted tasks arrive in a review step where you can edit title, owner, due date and priority before adding them to the board. Any task whose model confidence is below 60% is flagged so you check it first. Tasks already on the board are skipped.

**Board with keyboard and drag.** Every card moves without a mouse: focus it, Space to pick up, arrow keys to move, Space or Enter to drop, Esc to cancel, with each step announced to screen readers. Mouse drag and touch long-press work too. Filter by assignee and open any card in a task drawer that autosaves.

**Cmd+K search.** Cmd+K (Ctrl+K on Windows and Linux) searches notes, tasks and decisions with our own BM25 index built in the browser.

**Decisions and drift.** The Decisions view lists every decision across your notes with a link back to its sentence. When a decision reverses or conflicts with an earlier one, it gets a Drift badge with a Then / Now comparison.

**Commitment memory.** The same owner's similar tasks are linked across meetings and flagged as repeated, slipped or done, in review, on board cards and in the Commitments panel.

**Blocker chains.** Dependencies stated in a meeting ("once the CSV fix ships...") become blocker links. The board shows blocked cards, a "Blocker overdue" warning and a Critical path toggle. Links are editable in the task drawer, and a link that would create a loop is refused.

**Gap coach.** While recording, "Before you hang up" asks the follow-up questions a meeting missed: no owner, no date, vague wording, an unclear decision. Prompts clear when later speech answers them. After extraction the same list appears as copyable Open questions.

**Summary and Ask.** Each note has an extractive on-device Summary (decisions and an action item checklist), a Key moments and Talk time rail, and Ask, which returns the best matching sentences from the note with highlighted terms. Both use BM25 over the note's sentences. There is no LLM and no network call.

**Printable meeting report.** "Download report" lays a note out as an A4 or Letter document: summary, decisions, tasks with owner and due date, open questions and the full transcript. The browser's print dialog saves it as a PDF, so nothing is uploaded.
**Profile and meeting history.** `/app/profile` lists every meeting recorded in the workspace or with the browser extension, with or without an account. Search the transcripts, download any of them as text, or open the report again. History is kept in the browser that recorded it.
**Scheduling.** Plan a meeting or a task from the profile. An in-person meeting starts recording by itself after a 10 second countdown, and its transcript goes into the planned meeting. An online call opens the recorder with the call link, because browsers require a person to pick the tab. Deskmind must be open in a tab. Tasks go on the board with their day and owner.

**Light and dark.** A switch on the home page and in the workspace, remembered on the device.

**A new workspace starts empty.** Three first steps ask who you work with, for a first meeting, and for a first task. The sample team appears only in "Try the demo", and signing in removes it.

**Teams and sync.** Sign up with email and password, create a team, share its join code and see teammates' task and decision changes in about 10 to 12 seconds without reloading. "Open workspace" asks for an account; you can still continue as a guest (stored only in your browser), then sign up and keep your tasks and decisions. Sign-up requires a verified email on the deployed site: the emailed link opens a "verified" screen that leads on to sign in. The confirmation can be sent again, and a forgotten password is reset by an emailed link. Google and GitHub sign-in buttons appear only if those providers are configured on the backend.

## Privacy model

| Data | Where it lives |
|---|---|
| Meeting audio | In memory in your tab only, until the transcript exists. Never uploaded, never saved. |
| Transcripts and note bodies | Your browser's local storage. Never uploaded, even when signed in. The public version of this table is the site's `/privacy` page. |
| Extraction, classification, search, Summary, Ask | Run in your browser. No network calls. |
| Teams, members, tasks, decisions | Synced to the Amplify Gen 3 Postgres database when you are signed in and in a team. |

What syncs is limited to structured outcomes: team name and members; task title, status, assignee, due date, priority, board position, blockers and source note title; decision text, date and source note title. The database schema (`migrations/`) has no column for a note body, transcript or audio, and the sync module only sends a whitelisted set of fields (`src/lib/cloud/merge.ts`, covered by tests). Every table has row-level security: you can read and write only your own teams' rows, and deletes are tombstones.

**Zero AI-provider requests.** There is no OpenAI, Anthropic, Bedrock, Gemini or other AI API anywhere in the app. You can check this in the browser network tab while extracting. The speech models (sizes above) download once from this site and the browser caches them; they are fetched at build time from pinned revisions and verified by sha256, so recording makes no request to huggingface.co or any other third party. The WebAssembly runtime is served from Deskmind's own origin. Chrome's Web Speech API is not used, because it sends audio to Google.

## Architecture

```
 Browser (everything above the line runs on the device)

  Landing (/)      Login (/login)      Workspace (/app)
                                          |
          +-------------------------------+-------------------------+
          |                               |                         |
   Engine Web Worker              Whisper Web Worker         Local storage
   ingest > segment >             (transformers.js,          (notes, tasks,
   classify > refine >            4 speech models)           decisions)
   owner/date/title                                                |
                                                          sync loop (10 s,
                                                          tasks + decisions only)
 ------------------------------------------------------------------|---
 AWS Amplify Gen 3:  hosting (static SPA)  |  auth (email+password)
                     Postgres with RLS: teams, team_members, tasks, decisions
```

### Tech stack

| Layer | Choice |
|---|---|
| Frontend | React 19, TypeScript, Vite 8, Tailwind CSS v4, Motion |
| UI | Hand-built components plus Aceternity UI components, Phosphor icons, Geist font, three.js (landing only) |
| Extraction engine | Our own TypeScript NLP pipeline and softmax classifier, in a Web Worker |
| Speech-to-text | Whisper tiny.en for English, tiny for language detection, Whisper-Hindi2Hinglish-Swift for Hindi and Hinglish, small for other languages (ONNX; encoder on WebGPU or WebAssembly, q8 decoder on WebAssembly) via `@huggingface/transformers` 4.3.2, in a Web Worker |
| Search, Summary, Ask | Our own BM25 index |
| Local data | Browser local storage, schema v4 with migrations |
| Backend | AWS Amplify Gen 3: hosting, email+password auth, managed Postgres with row-level security |
| Backend client | `@aws-amplifygen3/backend-client-js` (loaded lazily, only in `src/lib/cloud/backend.ts`) |
| Tests and lint | `node --test`, `tsc -b`, oxlint |

### Repo layout

```
src/
  engine/      extraction engine: ingest, segment, features, model, dates, people, extract, worker, weights/
  speech/      Whisper worker, recorder client, audio resampling
  lib/         workspace logic: persistence, board, search/, summary, ask, drift, dependencies,
               commitments, session, cloud/ (backend client, teams, sync)
  app/         workspace views: notes, review, board, decisions, record dialog, Ask, Summary, teams
  landing/     landing page and the live extraction demo
  login/       sign-up and sign-in page
  components/  shared UI components
migrations/    Postgres schema: teams and join_team, tasks, decisions, with RLS policies
scripts/       gen-data, train, eval, bench, and check-teams.mjs (backend policy check)
data/          labelled training and dev sentences, labelling guide, eval transcripts and REPORT.md
docs/          article and proof/ (Agent Toolkit log)
amplify.jsonc  Amplify Gen 3 app: build settings, SPA fallback, auth config
```

## Run locally

### Prerequisites

- Node.js 22.12 or later, and npm
- Docker (or Finch), only for the local backend
- AWS CLI v2, latest version (`aws amplifygen3` is part of it), only for the local backend and deploy

### Install

```bash
git clone https://github.com/sumitkumarraju/deskmind.git
cd deskmind
npm install
npm run fetch-whisper
```

`npm run fetch-whisper` downloads all four speech models (about 586 MB, with both the WebGPU and the WebAssembly encoders) once into `public/models/` from the pinned revisions in `scripts/whisper-manifest.json` and checks each file's sha256. The folder is gitignored; the Amplify build runs the same script before `npm run build`. Everything except recording works without it.

### Frontend only

```bash
npm run dev
```

Open the URL Vite prints (default http://localhost:5173). Choose "Continue without an account" to use the full workspace as a guest: notes, recording, extraction, review, board, search, decisions and all on-device features work without any backend. Sign-in and teams need the backend.

### Full stack (frontend plus local backend)

```bash
aws amplifygen3 local run
```

This starts the local Amplify backend in Docker (auth, Postgres, the Data API and a Mailpit inbox), applies the migrations in `migrations/`, then runs `npm run dev` in the foreground. Use the app at the URL it prints. Run `npm install` first; `local run` does not install dependencies. The backend trusts the dev server `local run` starts. If you start Vite yourself instead, use port 5180 (`npx vite --port 5180`), which is listed in `trustedOrigins` in `amplify.jsonc`.

To check the row-level security rules against the local stack (signs up two throwaway users, see the header of the script):

```bash
AMPLIFY_BACKEND_URL=$(jq -r .local.endpoint amplify.local.json) \
AMPLIFY_BACKEND_PUBLISHABLE_KEY=hpk_v1.local \
CHECK_LOGIN_PASSWORD="$(openssl rand -base64 18)" node scripts/check-teams.mjs
```

Delete each printed `test user:` afterwards with `aws amplifygen3 local backend user delete --email <email> --yes`.

### Tests and checks

```bash
npm test          # all unit tests (node --test)
npx tsc -b        # type check
npm run lint      # oxlint
npm run eval      # engine evaluation; rewrites data/eval/REPORT.md
```

Other engine scripts: `npm run train` retrains the classifier and writes `src/engine/weights/classifier.v1.json`; `npm run gen-data` regenerates the train/dev split; `npm run bench` runs the speed benchmark; `npm run test:tz` runs the tests in two time zones.

## Browser extension

```bash
npm run build:extension
```

This writes `extension/dist` (load it unpacked in development) and `public/extension/deskmind-extension.zip`, the download on `/extension`. `npm run build` runs it too. Neither output is committed.

**One setting: `DESKMIND_ORIGIN`**, the address of the Deskmind site the extension opens and trusts. It defaults to `http://localhost:5180`. For a release, set it in the build environment to the live address, for example `DESKMIND_ORIGIN=https://deskmind.example npm run build`. Only the origin, no path. If it does not match the address the site is served from, `/extension` hides the download instead of offering one that opens the wrong site.

### What it does

Click the Deskmind icon on a tab with a call. The panel opens beside it; **Start recording** opens Deskmind in a background tab, which hears the call and your microphone, and tasks, decisions and open questions appear in the panel. **Stop** turns the call into a note.

No account is needed. A new user gets a guest workspace in that browser, and the panel lists its latest meetings. The panel, the site and any other Deskmind tab show the same workspace. Signing in is optional and happens only on the site ("Sign in" in the panel opens it); the panel then shows who is signed in, and meetings recorded before stay where they are.

### Install it

It is not in the Chrome Web Store, so it is loaded by hand:

1. Download the zip from `/extension` on the site and unzip it, or run `npm run build:extension` and use `extension/dist`.
2. Open `chrome://extensions` (`edge://extensions`, `brave://extensions`).
3. Turn on Developer mode.
4. Choose Load unpacked and pick the folder. Pin Deskmind from the puzzle icon.

### Permissions

| Permission | Why |
|---|---|
| `activeTab` | Access to the one tab you click the icon on, until it goes to another site |
| `tabCapture` | The sound of that tab |
| `sidePanel` | The panel beside the call |
| `storage` | Titles, dates and task counts of the last 20 meetings and the signed-in name, for the panel's list. No transcript, password or token |

There are no host permissions, content scripts, remote code or analytics. Only pages on `DESKMIND_ORIGIN` can talk to the extension, no page can ask it to start a capture, and a page can report on a call only with the one-time code the extension gave it (`src/lib/call/protocol.ts`). The extension's id is fixed by the public `key` in `extension/manifest.json`; a Chrome Web Store upload would get a new id, which goes in `EXTENSION_ID` in the same file.

The workspace is the only source of that list. Every open workspace tab reports changes to the extension as they happen (a new, renamed or deleted meeting), and signing out empties the list at once, also with the panel closed. After "Keep on this device" the notes stay in the workspace, but the panel lists them again only when the same account signs in. Clicking a meeting shows it in an open Deskmind tab that is not recording, and opens a new tab only when there is none.

`scripts/check-extension.mjs` checks this in a real Chromium; its header says how to run it.

### Limits

- Chrome 116 or later, or an Edge or Brave of the same age, on a computer. Safari, Firefox and phones cannot hand over a tab's sound.
- Calls in a browser tab only. The Zoom and Teams desktop apps are out of reach.
- The Deskmind tab has to stay open during the call; it can stay in the background. A call can be up to 2 hours long.
- When two people talk at the same moment, their words can run together, and there are no speaker names.
- It does not update by itself: download it again and replace the folder.

## Deploy to AWS Amplify Gen 3

1. **Credentials.** Configure AWS credentials for the AWS CLI (for example `aws login`), then check them:

   ```bash
   aws amplifygen3 app list
   ```

2. **Deploy to preview.** `amplify.jsonc` already names the app (`deskmind`) and holds the build settings (`npm ci`, `node scripts/fetch-whisper.mjs && npm run build`, output `dist`) and the SPA fallback, so deep links such as `/app/board` work on refresh.

   ```bash
   aws amplifygen3 deploy
   ```

   The first deploy creates the app, uploads the source, builds it on the build service, applies the migrations and prints the preview URL. Deploy to production only once preview works: `aws amplifygen3 deploy -e production`. The build gets `AMPLIFY_BACKEND_URL` and `AMPLIFY_BACKEND_PUBLISHABLE_KEY` from the deployment; `vite.config.ts` inlines them for the browser client.

3. **Enable Google or GitHub sign-in (optional).** Add a `socialProviders` block under `backend.auth` in `amplify.jsonc`, in both the root block and `env.production`:

   ```jsonc
   "socialProviders": {
     "google": {
       "clientId": "<your Google OAuth client id>",
       "clientSecret": "${env:GOOGLE_CLIENT_SECRET}"
     }
   }
   ```

   GitHub uses the same two keys with `GITHUB_CLIENT_SECRET`. Register the redirect URI `<AMPLIFY_BACKEND_URL>/auth/callback/<provider>` with the provider. Store the secret on the backend only, then deploy again:

   ```bash
   printf %s "$GOOGLE_CLIENT_SECRET" | aws amplifygen3 var set GOOGLE_CLIENT_SECRET --secret --scope BACKEND --env preview
   aws amplifygen3 deploy
   ```

   For the local stack, put the secret in `.secrets/client_secrets.env`. The login button appears by itself once the backend serves the provider.

4. **Extension address.** The build reads `DESKMIND_ORIGIN`, the address the browser extension opens and trusts. Set it once per environment, for example `aws amplifygen3 var set DESKMIND_ORIGIN https://deskmind.amplify.app --env production`.

5. **Trusted origins.** A deployed backend already trusts the domains Amplify hosts for the app. List in `trustedOrigins` only origins Amplify does not host, such as a dev server you start yourself (`http://localhost:5180` here). The `env.production` auth block repeats the settings without the localhost origin. Never use `"*"`. To read back what an environment runs: `aws amplifygen3 env get --env preview`.

## Engine evaluation

From `data/eval/REPORT.md` (generated by `npm run eval`). The full pipeline runs on 8 held-out transcripts we wrote (4,416 words, 7 formats, 2 of them ASR-style lowercase), with 77 gold actions, 23 decisions and 34 questions.

| Metric | Result | Target |
|---|---|---|
| End-to-end action F1 | 0.8916 (P 0.8315, R 0.9610) | >= 0.80 |
| Owner accuracy (matched actions) | 0.9324 | >= 0.85 |
| Due-date accuracy (matched actions) | 1.0000 | >= 0.85 |
| End-to-end decision F1 | 0.8085 | |
| End-to-end question F1 | 0.8889 | |
| Dev sentence classifier, action F1 | 0.9209 | >= 0.85 |
| Dev classifier macro-F1 / accuracy / ECE | 0.9154 / 0.9067 / 0.0092 | |
| 2,000-word transcript, median time | about 6.5 ms | < 200 ms |

Datasets: 2,243 training sentences and 890 dev sentences, written by us and released under MIT (`data/LICENSE.md`, labelling rules in `data/LABELING.md`).

**Read these numbers with care.**

- The eval set is no longer blind. The first end-to-end run scored action F1 0.7035. We then read the error lists and added general post-classifier rules (acknowledgement and heading filters, past, hedge and recap handling, and others). No gold file was edited, nothing from `data/eval` went into training, and no rule matches eval-specific names or phrases, but because the rules were chosen while looking at these errors, 0.8916 is optimistic. A fresh held-out set is the honest next measurement.
- The dev set drove early stopping and temperature fitting, so it is not fully held out either.
- The transcripts are cleaner and more task-dense than real recorded meetings, and use our own labelling scheme. Published action-item results on real corpora (ICSI, AMI) are around 0.3 to 0.45 F1 and are not comparable. Treat our numbers as a regression benchmark for our conventions.

Per-transcript results and the full error list are in `data/eval/REPORT.md`.

## Cost to run

**$0 per month** on the [Amplify Basic plan](https://aws.amazon.com/amplify/pricing/), which is never billed: a resource that uses up its monthly allowance pauses until the next month. The app uses no paid AI API; all extraction and speech-to-text run in the user's browser, so AWS serves only static hosting, sign-in and a small database of structured rows.

What the plan allows (December 2026): 2 backends, 100 hours of database compute units and 1 GB of storage per backend, 100 GB of transfer and 1M requests a month. The heaviest thing Deskmind serves is the one-time speech model download, about 100 MB for a new visitor who records in English, so transfer is the first limit to watch: roughly 1,000 new recording visitors a month.

## Built with the AWS Agent Toolkit

The backend and hosting were built with the `aws-amplify` skill from the AWS Agent Toolkit and the Amplify Gen 3 CLI (`aws amplifygen3`). The skill shaped the auth config, the migrations, and the team membership policies: it flagged that a policy on `team_members` reading `team_members` recurses, and pointed to the fix used in `migrations/20261219092110_create_teams.sql` (a security-definer `private.my_team_ids()` function). `scripts/check-teams.mjs` is modelled on the skill's check script.

`docs/proof/agent-toolkit-log.md` records every skill reference read and every `aws amplifygen3` command run, with trimmed output and secrets redacted.

## Credits and licenses

Deskmind is released under the MIT license. The training and eval data are MIT as well (`data/LICENSE.md`).

- **Aceternity UI**: MacBook Scroll, Background Cubes Grid, Cloud Shader, Text Generate Effect, Typewriter Effect and Signup Form components, plus patterns re-authored in `src/components/ui/`. https://ui.aceternity.com
- **Whisper tiny.en, tiny and small**: `onnx-community/whisper-tiny.en`, `onnx-community/whisper-tiny`, `onnx-community/whisper-small`, Apache-2.0 ONNX exports of OpenAI Whisper (original MIT). Used only for speech-to-text, language detection and speech translation; extraction is our own engine.
- **Whisper-Hindi2Hinglish-Swift** by Oriserve: Apache-2.0 fine-tune of Whisper base for Hindi and Hinglish, from community ONNX exports whose weights we compared with the original.
- **Test recordings** (not included in this repository): HiACC by Shruti Singh (CC BY 4.0), FLEURS by Google (CC BY 4.0), MUCS Hindi-English (CC BY 4.0) and CMU ARCTIC.
- **transformers.js** (`@huggingface/transformers`): Apache-2.0. Runs Whisper in the browser.
- **ONNX Runtime Web**: MIT. WebAssembly inference backend, served from our own origin.
- **three.js**: MIT. Landing intro only.

Full list with versions and changes: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
