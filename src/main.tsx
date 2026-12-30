import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './ui/theme.css'
import './offline/install' // here, not with the app: the browser says only once, and early, that it can be installed
import { ArrangementProvider } from './ui/arrangement'
import { Entry } from './ui/Entry'
import { TouchProvider } from './ui/touch'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ArrangementProvider><TouchProvider><Entry /></TouchProvider></ArrangementProvider>
  </StrictMode>,
)
