# Quick task: sign-in page, text effects, cloud sky (user request 2026-12-19)

The user pasted four Aceternity UI components and asked for them to be "arranged according to best fit". Use the exact sources: fetch the registry JSON from ui.aceternity.com:
- registry/cloud-shader.json
- registry/text-generate-effect.json
- registry/typewriter-effect.json
- registry/signup-form.json (with input + label)

Rules for every component:
- Copy verbatim, changing only the `cn` import to the existing `src/lib/utils.ts`.
- Credit each one in THIRD_PARTY_NOTICES.md.
- Allowed new deps: `@radix-ui/react-label` (already have motion, @tabler/icons-react, clsx, tailwind-merge).

## Placement (locked)
1. Text Generate Effect: the landing intro subtitle under the big "Deskmind" word ("Meetings become tasks while you talk. On your device.") uses TextGenerateEffect instead of the current fade. Keep reduced-motion: show the text immediately.
2. New route `/login`, lazy-loaded from src/main.tsx. Every "Open workspace" / "Open the workspace" CTA on the landing links to `/login`; /app stays directly reachable.
   - Backdrop: CloudShader, full-screen behind the form. Light theme uses the source defaults. Dark theme uses a warm dusk: skyTopColor #1a1420, skyBottomColor #6b3a24, cloudColor #f2d9c4. Under reduced motion the source's static frame is fine.
   - Heading: TypewriterEffect (the "demo 2" smooth variant), words "Start with Deskmind." with "Deskmind" in the accent.
   - Form: the Signup Form source with these changes:
     - Copy is Deskmind's.
     - Fields are first name, last name, email, password.
     - REMOVE the "Your twitter password" field (asking for a third-party password is a phishing pattern).
     - REMOVE the OnlyFans button.
     - Keep the Google and GitHub buttons.
   - Auth does not exist until Phase 4 (AWS Cognito + Google). Until then:
     - Google and GitHub buttons are disabled with a small "Coming soon" note.
     - Email submit does not pretend to create an account. It stores only the display name (first + last) in localStorage `deskmind:profile` and goes to /app.
     - A secondary "Continue without an account" link goes straight to /app.
     - No password is ever stored or sent anywhere. The password field stays in the UI for the Phase 4 flow but its value is discarded on submit; say so in a short helper line ("Accounts arrive soon. For now your workspace stays in this browser.").
   - Use the profile name in the workspace team row if present.
3. Keep the UI-SPEC copy rules (no em-dashes, no emoji), WCAG AA in both themes, 375 px responsive, and the /app bundle budget. CloudShader and the login code stay out of the landing initial chunk and out of /app.
4. Run the full checks (npm test, tsc -b, vite build, lint, bundle budget). Commit locally only, never push. Don't touch data/eval/REPORT.md. Reuse the :5180 dev server and never kill it.

## Additions (user request relayed by the coordinator, same day)

1. Route guard ("middleware"): pure module `src/lib/session.ts` with node tests.
   - Exports `getSession()`, `saveSession({ name, remember })`, `clearSession()`, `isSignedIn()`.
   - Storage: localStorage when remember is true, sessionStorage otherwise. Key `deskmind:session`, holding only `{ name, createdAt, remember }`. Never a password. (This replaces the earlier `deskmind:profile` key.)
   - Every "Open workspace" CTA: signed in goes to /app with history.pushState (URL changes, no sign-in shown); signed out goes to /login?next=/app.
   - Visiting /login while signed in replaces the URL with `next` or /app.
   - Visiting /app while signed out redirects to /login?next=<path>. "Continue without an account" sets a remembered guest session so the device is never asked again. The URL reflects each redirect.
2. "Remember me on this device" checkbox on the form, checked by default. Once signed in on a device, Open workspace never asks again until sign-out. A "Sign out" item in the workspace sidebar, tablet rail and mobile menu clears the session and goes to /.
3. Real accounts, database and Google OAuth stay in Phase 4. No backend.
