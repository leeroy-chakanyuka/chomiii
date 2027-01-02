import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// The two faces of the page: IBM Plex Sans for words, IBM Plex Mono for times, amounts and addresses. Only the weights that are used.
import '@fontsource/ibm-plex-sans/400.css'
import '@fontsource/ibm-plex-sans/400-italic.css'
import '@fontsource/ibm-plex-sans/600.css'
import '@fontsource/ibm-plex-mono/400.css'
import '@fontsource/ibm-plex-mono/600.css'
import TeamApp from './team/TeamApp'
import './index.css'

// `npm run demo`: the whole page on made-up data, with no server behind it.
if (import.meta.env.VITE_DEMO) (await import('./demo/server')).startDemo()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <TeamApp />
  </StrictMode>,
)
