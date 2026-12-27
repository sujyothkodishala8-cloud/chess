import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

// The app loaded successfully, so a future stale-cache auto-reload is allowed again.
try {
  sessionStorage.removeItem('chess-lab-stale-reload')
} catch {
  // ignore
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
