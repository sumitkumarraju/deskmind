---
quick: 260219
title: Sign-in page, text effects, cloud sky, device session guard
completed: 2026-12-19
key-files:
  created: [src/components/ui/cloud-shader.tsx, src/components/ui/text-generate-effect.tsx, src/components/ui/typewriter-effect.tsx, src/components/ui/input.tsx, src/components/ui/label.tsx, src/login/Login.tsx, src/lib/session.ts, src/lib/session.test.ts, src/landing/WorkspaceLink.tsx]
  modified: [src/main.tsx, src/landing/Intro.tsx, src/landing/Landing.tsx, src/app/Workspace.tsx, src/index.css, THIRD_PARTY_NOTICES.md, package.json, package-lock.json]
---

# Quick 260219: sign-in page, text effects, cloud sky and device session

The landing claim now types in with Text Generate Effect. A new lazy `/login` route shows the Cloud Shader sky (daytime in light, warm dusk in dark), the smooth Typewriter heading and the Signup Form, adapted. A small device-session guard decides where every "Open workspace" goes. Signed-in devices go straight to `/app` with `history.pushState`. Signed-out devices go to `/login?next=/app`. The URL reflects each redirect, and nothing is ever stored except a display name.

## What was built

- **Components** (from `ui.aceternity.com/registry/*.json`, used as published except for the `cn` import, which now points at `src/lib/utils.ts`): cloud-shader, text-generate-effect, typewriter-effect, input, label.
- **Landing:** Intro uses `TextGenerateEffect` for "Meetings become tasks while you talk. On your device." Under reduced motion it renders the old static `<p>`, so the text shows at once. All three "Open workspace" CTAs are `WorkspaceLink`.
- **/login** (`src/login/Login.tsx`, lazy from `src/main.tsx`):
  - A fixed full-screen `CloudShader` sits behind the form. Light uses the source defaults. Dark uses `#1a1420`, `#6b3a24` and `#f2d9c4`, following `prefers-color-scheme` live.
  - The card holds the `TypewriterEffectSmooth` heading "Start with Deskmind.", with "Deskmind." in the accent. An sr-only `<h1>` carries the same text.
  - Fields: first name, last name, email and password, plus a helper line.
  - "Remember me on this device", checked by default.
  - Continue, then GitHub and Google (disabled, "Coming soon"), then "Continue without an account".
- **Session guard** (`src/lib/session.ts`, 7 node tests):
  - API: `getSession`, `saveSession({ name, remember })`, `clearSession`, `isSignedIn`, `safeNext`, `workspaceTarget` and `guardRedirect`.
  - Storage key `deskmind:session` holds `{ name, createdAt, remember }` only. It goes to localStorage when remember is on and to sessionStorage when it is off.
  - `main.tsx` runs the guard once before the first render (`replaceState`). It then re-runs on every location change through a `Root` that subscribes to `lib/router`.
  - `/app/*` while signed out goes to `/login?next=<path>`.
  - `/login` while signed in goes to `next` (or `/app`).
  - `next` only accepts `/app` paths, so there is no open redirect.
- **Sign-in behaviour:**
  - Submit saves the display name (first + last) and replaces the URL with `next`.
  - Email has no `name` attribute and password is never read, so neither enters the form data or storage.
  - "Continue without an account" saves a remembered guest session (empty name), so this device is not asked again.
- **Workspace:** the desktop team row shows the session name with the team name under it. The mobile top bar shows the session name, and guests see the team name. "Sign out" is in the desktop sidebar, tablet rail and mobile menu: it runs `clearSession()`, then `navigate('/')`.

## Verification

- `npm test` 473/473 pass.
- `npx tsc -b` is clean.
- `npm run lint` exits 0. Four warnings are in the verbatim Aceternity sources (exhaustive-deps, refs during render), left unedited.
- `npx vite build` passes.
- Bundle budget: /app initial JS is 177.3 KB gzip of 250 KB, and passes.
  - Login chunk is 8.1 KB gzip. The shader GLSL (`u_skyTop`) appears only in `Login-*.js`.
  - Neither Landing nor Workspace imports Login or the shader (checked in the manifest).
  - The entry grew by about 1.5 KB (router + session guard).
- Headless Chrome (playwright-core with system Chrome) against :5180:
  - /login in light, dark, reduced motion, and at 375 px in light and dark.
  - Page width equals viewport width (375).
  - The canvas renders, and the Twitter password field, the OnlyFans button and en/em dashes are all absent.
  - Signed out: the header CTA goes to `/login?next=%2Fapp` with no reload.
  - `/app` goes to `/login?next=%2Fapp`.
  - "Continue without an account" goes to `/app` and stores a guest session.
  - After that, the CTA href is `/app` and it opens the workspace.
  - `/login?next=/app/board` while signed in goes to `/app/board`.
  - Deep link `/app/board` while signed out: login, then back to `/app/board`.
  - With remember off, the session lands in sessionStorage only, and nothing in storage contains the password or email. There are 0 non-GET requests.
  - The sidebar shows "Priya Shah" over "Northwind Product".
  - Sign out lands on `/` with both stores cleared, and `/app` then redirects to login.
  - With remember on (375 px), a second tab opens `/app` directly and the mobile menu has Sign out.
  - No console errors. The only messages are motion's reduced-motion notice and a headless SwiftShader "GPU stall due to ReadPixels" warning, which the fullPage screenshot triggers in one run.

## Deviations from the source and why

1. **Registry name `signup-form.json` returns 401.** The published entry is `signup-form-demo.json`, and its input and label match `input.json` and `label.json` byte for byte. The form source came from there.
2. **Typewriter "demo 2".** The registry's `typewriter-effect-demo-2` uses the non-smooth `TypewriterEffect`, and `typewriter-effect-smooth-demo.json` returns 401. The spec asks for the smooth variant, so `TypewriterEffectSmooth` is used from the same `typewriter-effect.tsx` file. Changes made through props only:
   - Word classes `text-2xl sm:text-3xl`, because the source's `text-xs` at 375 px is 12 px.
   - Cursor `h-7 sm:h-8 bg-accent` (brand accent instead of blue-500).
   - `my-0`.
3. **Import paths:** `@/lib/utils` became `../../lib/utils.ts`. The project has no `@/` alias, and the existing Aceternity files use relative imports.
4. **`shadow-input`:** Aceternity's theme token is not in this project, so `--shadow-input` was added to `@theme` in `src/index.css` with Aceternity's published value. Without it, the inputs, card and social buttons lose their outline shadow.
5. **Signup form (adapted in `src/login/Login.tsx`, not shipped as its own file):**
   - Copy is Deskmind's.
   - The "Your twitter password" field was removed, because asking for a third-party password is a phishing pattern.
   - The OnlyFans button and its icon import were removed.
   - The source `<h2>` was replaced by the Typewriter heading, with an sr-only `<h1>`.
   - The password field became `mb-4` with a helper line linked by `aria-describedby`.
   - The "Remember me on this device" checkbox was added, using a native input with accent-color and a 44 px label.
   - Submit reads "Continue" instead of "Sign up", because it does not create an account.
   - GitHub and Google are `type="button" disabled` with a "Coming soon" note, instead of `type="submit"`.
   - "Continue without an account" was added.
   - `handleSubmit` saves the session instead of logging to the console.
   - `name` attributes were added to the first and last name fields only.
   - `autoComplete` hints were added.
   - `React.ReactNode` became an imported type.
6. **Text Generate Effect** is wrapped with `className="max-w-[30ch] text-balance"`. The source's own `text-2xl font-bold text-black dark:text-white` styling replaces the old clamp size. Reduced motion renders a static `<p>`, because the source would start every word at opacity 0 and blur.
7. **Cloud Shader** sits in a `fixed inset-0` wrapper with `className="h-full min-h-0"` rather than wrapping the form as `children`. At 375 px the form is taller than the viewport, and the source container's `overflow-hidden` would clip it.
8. **Logo link:** `Logo` already renders an `<a href="/">`, so the login header wraps it in a div to avoid a nested anchor, which an early run flagged.
9. **Profile storage:** the first spec version stored `deskmind:profile`. The coordinator's additions superseded it with `deskmind:session`, so the profile module was replaced before commit.
10. **Navigation:** `main.tsx` now switches between the landing, login and workspace views on `lib/router`'s History API, instead of a one-time pathname check. Without that, a pushState to `/app` could not open the workspace without a reload.

## Known stubs

- The password and email fields exist for the Phase 4 flow and are intentionally discarded.
- GitHub and Google are disabled until Phase 4 (Cognito + Google).

## Threat flags

| Flag | File | Description |
|------|------|-------------|
| threat_flag: redirect | src/lib/session.ts | `next` query param controls the post-login location. Mitigated with `safeNext` (only `/app`, `/app/...`, `/app?..`, `/app#..`; rejects `//`, backslashes, whitespace, other paths). Tested. |
| threat_flag: client-only gate | src/lib/session.ts | The guard is a UX gate, not security: anyone can set the storage key. There is no server data to protect until Phase 4. |
