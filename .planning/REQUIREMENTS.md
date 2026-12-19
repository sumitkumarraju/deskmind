# Requirements: Deskmind

**Defined:** 2026-12-18
**Core Value:** Paste or record a meeting and get a correct, ready-to-assign task list in under a second, with nothing leaving the device.

## v1 Requirements

### Engine (built and trained from scratch)

- [ ] **ENG-01**: User can paste a raw transcript from Zoom, Google Meet, Teams (.vtt/.srt/plain "Name: text" with or without timestamps) and the engine splits it into speaker turns and sentences correctly
- [ ] **ENG-02**: When a speaker says "I'll / I will / let me", the action is assigned to that speaker; "you" is assigned to the person addressed by name in the same or previous turn
- [ ] **ENG-03**: Due phrases (today, tonight, tomorrow, weekdays, next week, end of week/month, "in 3 days", "by the 5th", "Jan 5", "5/1") resolve to correct ISO dates relative to the meeting date
- [ ] **ENG-04**: Owner names resolve to team roster members, including case, possessives, @mentions and near-miss spellings
- [ ] **ENG-05**: Each sentence is classified as action, decision, question or info by our own trained model, with a confidence score shown in the UI
- [ ] **ENG-06**: A single command trains the model from our dataset using our own code (no ML libraries) and writes a versioned weights file the app loads
- [ ] **ENG-07**: The repo includes a labelled dataset of at least 2,000 sentences that we wrote or that is permissively licensed, with its license documented
- [ ] **ENG-08**: An evaluation command reports precision, recall and F1 per class on a held-out set; action F1 is at least 0.85
- [ ] **ENG-09**: Extraction runs in a Web Worker; a 2,000-word transcript is processed in under 200 ms and the UI never freezes
- [ ] **ENG-10**: One sentence containing two actions yields two tasks, and near-duplicate actions in one meeting are merged

### Workspace

- [x] **WS-01**: User can sign up and sign in with email (Cognito) and stays signed in across reloads
- [x] **WS-02**: User can create a team, share a join code, and a teammate can join with it
- [x] **WS-03**: User can create, edit and delete notes; edits autosave
- [x] **WS-04**: User can import a transcript file (.txt, .vtt, .srt) into a new note
- [x] **WS-05**: User can review extracted actions and edit title, owner, due date and priority before adding them to the board
- [x] **WS-06**: User can move tasks between columns by drag and drop or keyboard, open a task to edit details, and filter the board by assignee
- [x] **WS-07**: Task and note changes by one teammate appear for other teammates without reloading
- [x] **WS-08**: User can search notes and tasks with ranked results from our own search index
- [x] **WS-09**: User can record a meeting in the browser and get an on-device transcript in a new note
- [x] **WS-10**: Each note shows its decisions log, and the workspace has a decisions view across notes
- [x] **WS-11**: A visitor can try the full workspace without signing up, stored only in their browser, and can later sign up and keep their data

### Interface

- [x] **UI-01**: Landing hero has a live WebGL gradient background that reacts to the pointer, theme aware, static under reduced motion
- [x] **UI-02**: Landing demo types a transcript in, then types out the extracted tasks with owners and dates (typing effect, not static highlights)
- [x] **UI-03**: Landing has a GSAP-pinned scroll story showing capture, extract and board
- [x] **UI-04**: UI uses Aceternity-derived components restyled to one design system; nothing reads as a stock template
- [x] **SIG-01**: While recording, tasks and decisions appear live from on-device transcription (incremental engine with stable ids, final pass reconciles)
- [x] **SIG-02**: Commitment memory links the same promise across meetings and flags repeated, slipped and done, shown in review, board and decisions view
- [x] **SIG-03**: Live gap coach prompts for missing owners, due dates, vague wording, low confidence and unclear decisions while recording, clears prompts resolved by later speech, and lists copyable Open questions in review
- [x] **SIG-04**: Blocker chains detect task dependencies from note language, show blocked/locked cards, overdue blockers and a critical path, and allow cycle-safe manual edits
- [x] **SIG-05**: Decision drift flags newer decisions that reverse or conflict with older ones on the same topic, with Then/Now in the decisions view and a chip in review
- [x] **WSP-01**: Restyled workspace shell: desktop window frame, denser sidebar with counts and Folders (note tags), and an Up next card of soonest-due open tasks and blockers
- [x] **WSP-02**: Note Summary tab with an on-device extractive summary, Decisions and Action items checklist, plus a right rail with Key moments (timestamps or line numbers) and Talk time per speaker
- [x] **WSP-03**: Ask answers questions over the current note with local BM25, returning the best matching sentences with highlighted terms (no LLM, no network)
- [x] **BR-01**: Original Deskmind brand mark used as logo, app mark and favicon
- [x] **UI-05**: Light and dark themes pass WCAG AA; animations hold 60 fps; Lighthouse performance score at least 90 on the landing page
- [x] **UI-06**: Every view has designed empty, loading and error states

### Ship

- [ ] **SHIP-01**: App is deployed on AWS Amplify free tier at a public URL, with SPA routing working on refresh
- [ ] **SHIP-02**: README explains the engine architecture, training, evaluation numbers and how to run everything
- [ ] **SHIP-03**: Demo video under 3 minutes and an article of 500+ words are ready to submit
- [ ] **SHIP-04**: Proof that the Amplify skill from the AWS Agent Toolkit was installed and used is captured

## v2 Requirements

- **V2-01**: Ask-your-workspace answers from a local open-weight LLM
- **V2-02**: Full offline mode (PWA)
- **V2-03**: Slack, Jira and calendar integrations
- **V2-04**: Weekly digest email

## Out of Scope

| Feature | Reason |
|---------|--------|
| Third-party AI APIs | Core promise: no AI provider sees meeting data |
| Training a general LLM | Not feasible in timeline; our model is task-specific |
| Generated background video | WebGL gradient is smoother and free |
| Native mobile apps | Responsive web covers phones |

## Traceability

| Requirement | Phase | Status |
|-------------|-------|--------|
| ENG-01 | Phase 1 | Pending |
| ENG-02 | Phase 1 | Pending |
| ENG-03 | Phase 1 | Pending |
| ENG-04 | Phase 1 | Pending |
| ENG-05 | Phase 1 | Pending |
| ENG-06 | Phase 1 | Pending |
| ENG-07 | Phase 1 | Pending |
| ENG-08 | Phase 1 | Pending |
| ENG-09 | Phase 1 | Pending |
| ENG-10 | Phase 1 | Pending |
| WS-01 | Phase 4 | Complete |
| WS-02 | Phase 4 | Complete |
| WS-03 | Phase 2 | Complete |
| WS-04 | Phase 2 | Complete |
| WS-05 | Phase 2 | Complete |
| WS-06 | Phase 2 | Complete |
| WS-07 | Phase 4 | Complete |
| WS-08 | Phase 2 | Complete |
| WS-09 | Phase 2 | Complete |
| WS-10 | Phase 2 | Complete |
| WS-11 | Phase 4 | Complete |
| UI-01 | Phase 3 | Complete |
| UI-02 | Phase 3 | Complete |
| UI-03 | Phase 3 | Complete |
| UI-04 | Phase 2 | Complete |
| UI-05 | Phase 3 | Complete |
| SIG-01 | Phase 3 | Complete |
| SIG-02 | Phase 3 | Complete |
| SIG-03 | Phase 3.1 | Complete |
| SIG-04 | Phase 3.1 | Complete |
| SIG-05 | Phase 3.1 | Complete |
| WSP-01 | Phase 3.2 | Complete |
| WSP-02 | Phase 3.2 | Complete |
| WSP-03 | Phase 3.2 | Complete |
| BR-01 | Phase 3 | Complete |
| UI-06 | Phase 2 | Complete |
| SHIP-01 | Phase 4 | Pending |
| SHIP-02 | Phase 5 | Pending |
| SHIP-03 | Phase 5 | Pending |
| SHIP-04 | Phase 4 | Pending |

**Coverage:**
- v1 requirements: 31 total
- Mapped to phases: 31
- Unmapped: 0

---
*Requirements defined: 2026-12-18*
*Last updated: 2026-12-18 after roadmap creation*
