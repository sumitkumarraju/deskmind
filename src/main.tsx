import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { MotionConfig } from 'motion/react'
import './index.css'
import { Landing } from './landing/Landing.tsx'
import { Workspace } from './app/Workspace.tsx'

const inApp = window.location.pathname.startsWith('/app')

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <MotionConfig reducedMotion="user">{inApp ? <Workspace /> : <Landing />}</MotionConfig>
  </StrictMode>,
)
