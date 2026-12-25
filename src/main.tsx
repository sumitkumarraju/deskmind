import { StrictMode, Suspense, lazy, useEffect, useLayoutEffect, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { MotionConfig } from 'motion/react'
import './index.css'
import { WorkspaceSkeleton } from './app/WorkspaceSkeleton.tsx'
import { navigate, useLocationKey } from './lib/router.ts'
import { getAccount, guardRedirect, isSignedIn, openAsGuest, saveSession } from './lib/session.ts'
import { watchTheme } from './lib/theme.ts'

// A site built without the account backend (the free static host) has nothing to sign in to.
const ACCOUNTS = import.meta.env.AMPLIFY_BACKEND_URL !== ''

function guard(pathname: string, search: string): string | null {
  if (!ACCOUNTS) openAsGuest(pathname)
  return guardRedirect(pathname, search, isSignedIn(), ACCOUNTS ? getAccount() !== null : true)
}

// Entry module: lazy route components are intentionally local, not exported.
// oxlint-disable-next-line react/only-export-components
const Landing = lazy(() => import('./landing/Landing.tsx').then((m) => ({ default: m.Landing })))
// oxlint-disable-next-line react/only-export-components
const Workspace = lazy(() => import('./app/Workspace.tsx').then((m) => ({ default: m.Workspace })))
// oxlint-disable-next-line react/only-export-components
const Login = lazy(() => import('./login/Login.tsx').then((m) => ({ default: m.Login })))
// oxlint-disable-next-line react/only-export-components
const ExtensionPage = lazy(() => import('./landing/ExtensionPage.tsx').then((m) => ({ default: m.ExtensionPage })))

// oxlint-disable-next-line react/only-export-components
const PrivacyPage = lazy(() => import('./landing/PrivacyPage.tsx').then((m) => ({ default: m.PrivacyPage })))
// oxlint-disable-next-line react/only-export-components
const NotFoundPage = lazy(() => import('./landing/NotFoundPage.tsx').then((m) => ({ default: m.NotFoundPage })))

type View = 'app' | 'login' | 'extension' | 'privacy' | 'landing' | 'missing'

function viewOf(pathname: string): View {
  if (pathname === '/app' || pathname.startsWith('/app/')) return 'app'
  if (pathname === '/login' || pathname === '/login/') return 'login'
  if (pathname === '/extension' || pathname === '/extension/') return 'extension'
  if (pathname === '/privacy' || pathname === '/privacy/') return 'privacy'
  return pathname === '/' || pathname === '/index.html' ? 'landing' : 'missing'
}

// On a deployed site, links from the backend (a confirmed email, a social sign-in) return to the origin
// root with `amplifygen3_…` parameters, with or without a one-time code; the SDK client created here
// reads them and opens the page the link was for. Only then is the SDK loaded, so the landing page
// never downloads it otherwise. The first render waits for it, so the home page does not flash up.
const REDIRECT_WAIT_MS = 4000
const returning = [...new URLSearchParams(location.search).keys()].some((k) => k.startsWith('amplifygen3_'))
const redirected = returning
  ? Promise.race([
      import('./lib/cloud/backend.ts').then((m) => m.getBackend(m.redirectStore())).catch(() => {}),
      new Promise((r) => setTimeout(r, REDIRECT_WAIT_MS)),
    ])
  : null

// A shared demo link (/app?demo=1) opens signed out as a tab-scoped guest, so judges need no account.
if (viewOf(location.pathname) === 'app' && new URLSearchParams(location.search).get('demo') === '1' && !isSignedIn()) {
  saveSession({ name: '', remember: false })
}

// The browser extension needs no sign-in: whatever it opens (a call, a note, the workspace) lands in
// the guest workspace of this browser, which is remembered so its history is there next time.
{
  const params = new URLSearchParams(location.search)
  if (viewOf(location.pathname) === 'app' && (params.has('call') || params.get('from') === 'extension')) {
    if (!isSignedIn()) saveSession({ name: '', remember: true })
    params.delete('from')
    const q = params.toString()
    history.replaceState(null, '', location.pathname + (q ? `?${q}` : ''))
  }
}

// Route guard before the first render, so a redirect never flashes the wrong page.
{
  const to = guard(location.pathname, location.search)
  if (to) history.replaceState(null, '', to)
}

// Top-level views switch on the History API (lib/router), so "Open workspace", sign-in and sign-out
// change the URL without a reload. The guard re-runs on every location change.
// oxlint-disable-next-line react/only-export-components
function Root() {
  const key = useLocationKey()
  const q = key.indexOf('?')
  const pathname = q < 0 ? key : key.slice(0, q)
  const search = q < 0 ? '' : key.slice(q)
  const redirect = guard(pathname, search)
  const view = viewOf(pathname)
  const lastView = useRef(view)

  useLayoutEffect(() => {
    if (redirect) navigate(redirect, { replace: true })
  }, [redirect])

  useEffect(() => {
    if (lastView.current !== view) window.scrollTo(0, 0)
    lastView.current = view
  }, [view])

  if (redirect) return null
  if (view === 'app') {
    return (
      <Suspense fallback={<WorkspaceSkeleton />}>
        <Workspace />
      </Suspense>
    )
  }
  return (
    <MotionConfig reducedMotion="user">
      <Suspense fallback={null}>
        {view === 'login' ? (
          <Login />
        ) : view === 'extension' ? (
          <ExtensionPage />
        ) : view === 'privacy' ? (
          <PrivacyPage />
        ) : view === 'missing' ? (
          <NotFoundPage />
        ) : (
          <Landing />
        )}
      </Suspense>
    </MotionConfig>
  )
}

watchTheme()

function start() {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <Root />
    </StrictMode>,
  )
}

if (redirected) void redirected.then(start)
else start()
