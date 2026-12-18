# Deskmind

## What This Is

Deskmind is a team workspace that turns meeting notes, transcripts and recordings into assigned tasks with owners, due dates and priorities, and keeps decisions on record. Every AI step runs inside the user's browser on an engine we built and trained ourselves, so meeting content is never sent to an AI provider. It is built for small teams who cannot paste internal meetings into third-party AI tools, and it is our entry for the AWS "Amplify Your Ideas" hackathon (Workplace efficiency category).

## Core Value

Paste or record a meeting and get a correct, ready-to-assign task list in under a second, with nothing leaving the device. If everything else fails, the extraction engine must be accurate and fast.

## Requirements

### Validated

- ✓ Rule-based extractor with owner, due date, priority and decision detection (src/lib/extract.ts, 5 tests) — existing, to be replaced by the trained engine
- ✓ Local workspace: notes editor, extraction panel, drag-and-drop board (src/app) — existing, to be rebuilt to production quality
- ✓ Amplify Gen 2 backend definition: Cognito email auth, Team/Note/Task models with per-member access, joinTeam Lambda (amplify/) — written, not deployed

### Active

- [ ] From-scratch NLP engine: sentence segmentation, speaker detection, pronoun-to-speaker resolution, date/time parser, owner resolution against the team roster
- [ ] Own trained model: our labelled dataset, our training code (no ML libraries), action/decision/info sentence classifier plus owner and due-date span tagger, weights shipped as a small JSON/binary loaded in a Web Worker
- [ ] Engine evaluation harness with held-out test set and published precision/recall/F1
- [ ] Production workspace: auth, teams, invite by join code, notes, extraction review, live board, task editing, search
- [ ] Meeting recording with on-device speech-to-text
- [ ] Landing page at Awwwards level: WebGL gradient hero, GSAP scroll story, typing-effect extraction demo, Aceternity-derived components restyled to our system
- [ ] Deployed on AWS Amplify free tier with a public URL
- [ ] Hackathon deliverables: README, demo video under 3 minutes, 500+ word article, proof of Amplify Agent Toolkit skill use

### Out of Scope

- Third-party AI APIs (OpenAI, Anthropic, Bedrock, Gemini) — core promise is that no AI provider sees meeting data
- Training a large language model from scratch — not feasible in the timeline; our trained model is task-specific
- Generated background video — replaced by a live WebGL gradient for smoothness and zero download
- Native mobile apps — responsive web covers phones
- Integrations with Jira/Slack/Calendar — post-hackathon

## Context

- Repo: ~/Documents/Codex/deskmind. React 19, TypeScript, Vite 8, Tailwind v4, Motion, Phosphor icons, Geist font, Amplify Gen 2.
- Hackathon: AWS "Amplify Your Ideas". Due January 15, 2027, 11:59 PM PST. Target submission January 14. Judging: technical innovation, craft, usefulness, storytelling at 25% each. Must use Amplify free tier, have a live URL, GitHub repo with README, video under 3 minutes, 500+ word article, and proof the Amplify skill from the AWS Agent Toolkit was used.
- The user previously built ClipperCreek ("long videos in, Shorts out") from scratch and wants the same ownership of the core algorithm here.
- User feedback on v0 UI: lacked emotion and strong animation; wants typing effects instead of static highlights, GSAP, Aceternity UI, Awwwards-level polish, must not look AI-generated, must be smooth and lag free, good gradient and font.
- No AWS account yet. No AWS CLI installed. Real-time subscription behaviour with ownersDefinedIn auth is undocumented and must be tested after deploy.
- 21st.dev MCP currently fails to connect (API key missing). Use only if the user fixes the key. superdesign.dev has no connector; use as inspiration only.

## Constraints

- **Privacy**: No meeting content to any AI provider. Network tab during extraction must show zero AI-provider requests.
- **Cost**: AWS free tier only, no paid AI APIs, no paid generation credits.
- **Performance**: Extraction under 200 ms for a 2,000-word transcript on a mid-range laptop. Landing page LCP under 2.5 s, 60 fps animations, no main-thread jank while the engine runs (Web Worker).
- **Timeline**: Submit by January 14, 2027.
- **Accessibility**: prefers-reduced-motion honored everywhere, keyboard-operable board, WCAG AA contrast in light and dark.
- **Licensing**: Training data must be permissively licensed or written by us. Repo MIT.

## Key Decisions

| Decision | Rationale | Outcome |
|----------|-----------|---------|
| Engine is our own NLP pipeline plus a model trained with our own code, no ML libraries | User wants a from-scratch core like ClipperCreek; strongest technical-innovation story; tiny and instant | — Pending |
| No local LLM in v1 | Keeps first load small and fast; engine quality is the focus | — Pending |
| Live WebGL gradient instead of generated video | Smooth, no download, theme aware, zero cost | — Pending |
| Aceternity UI patterns plus GSAP, restyled to one design system | User request; avoid stock look | — Pending |
| Workplace efficiency category | One tag per entry; matches the product | — Pending |
| Local git only, no GitHub push until the user approves | User said "not yet" to the public repo | — Pending |

## Evolution

This document evolves at phase transitions and milestone boundaries.

**After each phase transition** (via `/gsd-transition`):
1. Requirements invalidated? → Move to Out of Scope with reason
2. Requirements validated? → Move to Validated with phase reference
3. New requirements emerged? → Add to Active
4. Decisions to log? → Add to Key Decisions
5. "What This Is" still accurate? → Update if drifted

**After each milestone** (via `/gsd-complete-milestone`):
1. Full review of all sections
2. Core Value check — still the right priority?
3. Audit Out of Scope — reasons still valid?
4. Update Context with current state

---
*Last updated: 2026-12-18 after initialization*
