import { initializeLanguage } from './language'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './passenger.css'
import './mobile-app.css'
import App from './App'

const handoff = new URLSearchParams(location.hash.slice(1))
const whatsappToken = handoff.get('wa')
if (location.pathname === '/' && whatsappToken && /^[A-Za-z0-9_-]{43}$/.test(whatsappToken)) {
  sessionStorage.setItem('railconnect.whatsapp', whatsappToken)
  const lang = handoff.get('lang')
  if (lang && ['en','hi','kn'].includes(lang)) localStorage.setItem('railconnect.language', lang)
  history.replaceState(null, '', location.pathname + location.search)
}

initializeLanguage()
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
