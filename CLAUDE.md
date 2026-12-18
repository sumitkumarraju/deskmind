<!-- GSD:project-start source:PROJECT.md -->
## Project

**Deskmind**

Deskmind is a team workspace that turns meeting notes, transcripts and recordings into assigned tasks with owners, due dates and priorities, and keeps decisions on record. Every AI step runs inside the user's browser on an engine we built and trained ourselves, so meeting content is never sent to an AI provider. It is built for small teams who cannot paste internal meetings into third-party AI tools, and it is our entry for the AWS "Amplify Your Ideas" hackathon (Workplace efficiency category).

**Core Value:** Paste or record a meeting and get a correct, ready-to-assign task list in under a second, with nothing leaving the device. If everything else fails, the extraction engine must be accurate and fast.

### Constraints

- **Privacy**: No meeting content to any AI provider. Network tab during extraction must show zero AI-provider requests.
- **Cost**: AWS free tier only, no paid AI APIs, no paid generation credits.
- **Performance**: Extraction under 200 ms for a 2,000-word transcript on a mid-range laptop. Landing page LCP under 2.5 s, 60 fps animations, no main-thread jank while the engine runs (Web Worker).
- **Timeline**: Submit by January 14, 2027.
- **Accessibility**: prefers-reduced-motion honored everywhere, keyboard-operable board, WCAG AA contrast in light and dark.
- **Licensing**: Training data must be permissively licensed or written by us. Repo MIT.
<!-- GSD:project-end -->

<!-- GSD:stack-start source:STACK.md -->
## Technology Stack

Technology stack not yet documented. Will populate after codebase mapping or first phase.
<!-- GSD:stack-end -->

<!-- GSD:conventions-start source:CONVENTIONS.md -->
## Conventions

Conventions not yet established. Will populate as patterns emerge during development.
<!-- GSD:conventions-end -->

<!-- GSD:architecture-start source:ARCHITECTURE.md -->
## Architecture

Architecture not yet mapped. Follow existing patterns found in the codebase.
<!-- GSD:architecture-end -->

<!-- GSD:skills-start source:skills/ -->
## Project Skills

No project skills found. Add skills to any of: `.claude/skills/`, `.agents/skills/`, `.cursor/skills/`, or `.github/skills/` with a `SKILL.md` index file.
<!-- GSD:skills-end -->

<!-- GSD:workflow-start source:GSD defaults -->
## GSD Workflow Enforcement

Before using Edit, Write, or other file-changing tools, start work through a GSD command so planning artifacts and execution context stay in sync.

Use these entry points:
- `/gsd-quick` for small fixes, doc updates, and ad-hoc tasks
- `/gsd-debug` for investigation and bug fixing
- `/gsd-execute-phase` for planned phase work

Do not make direct repo edits outside a GSD workflow unless the user explicitly asks to bypass it.
<!-- GSD:workflow-end -->



<!-- GSD:profile-start -->
## Developer Profile

> Profile not yet configured. Run `/gsd-profile-user` to generate your developer profile.
> This section is managed by `generate-claude-profile` -- do not edit manually.
<!-- GSD:profile-end -->
