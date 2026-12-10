import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { App } from './ui/App'
import { CreditsLink } from './ui/CreditsLink'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
    <CreditsLink />
  </StrictMode>,
)
