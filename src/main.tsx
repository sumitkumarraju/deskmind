import { StrictMode, Suspense, lazy, useEffect, useLayoutEffect, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { MotionConfig } from 'motion/react'
import './index.css'
import { WorkspaceSkeleton } from './app/WorkspaceSkeleton.tsx'
import { navigate, useLocationKey } from './lib/router.ts'
import { guardRedirect, isSignedIn } from './lib/session.ts'

// Entry module: lazy route components are intentionally local, not exported.
// oxlint-disable-next-line react/only-export-components
const Landing = lazy(() => import('./landing/Landing.tsx').then((m) => ({ default: m.Landing })))
// oxlint-disable-next-line react/only-export-components
const Workspace = lazy(() => import('./app/Workspace.tsx').then((m) => ({ default: m.Workspace })))
// oxlint-disable-next-line react/only-export-components
const Login = lazy(() => import('./login/Login.tsx').then((m) => ({ default: m.Login })))

type View = 'app' | 'login' | 'landing'

function viewOf(pathname: string): View {
  if (pathname === '/app' || pathname.startsWith('/app/')) return 'app'
  if (pathname === '/login' || pathname === '/login/') return 'login'
  return 'landing'
}

// Route guard before the first render, so a redirect never flashes the wrong page.
{
  const to = guardRedirect(location.pathname, location.search, isSignedIn())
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
  const redirect = guardRedirect(pathname, search, isSignedIn())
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
      <Suspense fallback={null}>{view === 'login' ? <Login /> : <Landing />}</Suspense>
    </MotionConfig>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
)
