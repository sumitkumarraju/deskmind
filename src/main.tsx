import { StrictMode, Suspense, lazy } from 'react'
import { createRoot } from 'react-dom/client'
import { MotionConfig } from 'motion/react'
import './index.css'
import { WorkspaceSkeleton } from './app/WorkspaceSkeleton.tsx'

// Entry module: lazy route components are intentionally local, not exported.
// oxlint-disable-next-line react/only-export-components
const Landing = lazy(() => import('./landing/Landing.tsx').then((m) => ({ default: m.Landing })))
// oxlint-disable-next-line react/only-export-components
const Workspace = lazy(() => import('./app/Workspace.tsx').then((m) => ({ default: m.Workspace })))

const inApp = window.location.pathname.startsWith('/app')

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {inApp ? (
      <Suspense fallback={<WorkspaceSkeleton />}>
        <Workspace />
      </Suspense>
    ) : (
      <MotionConfig reducedMotion="user">
        <Suspense fallback={null}>
          <Landing />
        </Suspense>
      </MotionConfig>
    )}
  </StrictMode>,
)
