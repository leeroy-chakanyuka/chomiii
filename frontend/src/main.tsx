import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import TeamApp from './team/TeamApp'
import './index.css'

// `npm run demo`: the whole page on made-up data, with no server behind it.
if (import.meta.env.VITE_DEMO) (await import('./demo/server')).startDemo()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <TeamApp />
  </StrictMode>,
)
