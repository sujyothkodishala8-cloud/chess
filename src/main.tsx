import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { completeLichessLogin } from './lib/lichess'

// The app loaded successfully, so a future stale-cache auto-reload is allowed again.
try {
  sessionStorage.removeItem('chess-lab-stale-reload')
} catch {
  // ignore
}

// On GitHub Pages the OAuth callback returns with ?code=...&state=...; exchange it for a token.
void completeLichessLogin()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
