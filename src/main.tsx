import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './ui/theme.css'
import { App } from './ui/App'
import { ArrangementProvider } from './ui/arrangement'
import { FilterDefs } from './ui/render/FilterDefs'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ArrangementProvider><App /></ArrangementProvider>
    <FilterDefs />
  </StrictMode>,
)
