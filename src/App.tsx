import {
  BarChart3,
  Globe,
  Home as HomeIcon,
  Microscope,
  Puzzle as PuzzleIcon,
  Settings as SettingsIcon,
  Swords,
} from 'lucide-react'
import { AppProvider, useApp, type Page } from './AppContext'
import HomePage from './pages/Home'
import Play from './pages/Play'
import Online from './pages/Online'
import Puzzles from './pages/Puzzles'
import Analysis from './pages/Analysis'
import Review from './pages/Review'
import Settings from './pages/Settings'

const NAV_ITEMS: { page: Page; label: string; icon: typeof HomeIcon }[] = [
  { page: 'home', label: 'Home', icon: HomeIcon },
  { page: 'play', label: 'Play', icon: Swords },
  { page: 'puzzles', label: 'Puzzles', icon: PuzzleIcon },
  { page: 'analysis', label: 'Analysis', icon: BarChart3 },
  { page: 'review', label: 'Review', icon: Microscope },
  { page: 'online', label: 'Online', icon: Globe },
]

function Shell() {
  const { page, navigate, settings } = useApp()

  const renderPage = () => {
    switch (page) {
      case 'play':
        return <Play />
      case 'online':
        return <Online />
      case 'puzzles':
        return <Puzzles />
      case 'analysis':
        return <Analysis />
      case 'review':
        return <Review />
      case 'settings':
        return <Settings />
      case 'home':
      default:
        return <HomePage />
    }
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <button type="button" className="brand" onClick={() => navigate('home')} aria-label="Chess Lab home">
          <span className="brand-mark">♞</span>
          <span className="brand-name">Chess Lab</span>
        </button>

        <nav className="main-nav" aria-label="Main navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon
            const active = page === item.page || (item.page === 'play' && page === 'play')
            return (
              <button
                type="button"
                key={item.page}
                className={`nav-item ${active ? 'active' : ''}`}
                onClick={() => navigate(item.page)}
              >
                <Icon size={17} />
                <span>{item.label}</span>
              </button>
            )
          })}
        </nav>

        <div className="header-actions">
          <button
            type="button"
            className={`icon-button ${page === 'settings' ? 'active' : ''}`}
            title="Settings"
            aria-label="Settings"
            onClick={() => navigate('settings')}
          >
            <SettingsIcon size={18} />
          </button>
          <button type="button" className="profile-chip" onClick={() => navigate('settings')} title="Profile settings">
            <span className="avatar-dot">{(settings.playerName || 'P').slice(0, 1).toUpperCase()}</span>
            <span className="profile-name">{settings.playerName || 'Player'}</span>
          </button>
        </div>
      </header>

      <main className="app-main">{renderPage()}</main>

      <footer className="app-footer">
        <span>
          <strong>Chess Lab</strong> · Powered by Stockfish 19 &amp; Lichess · Built for the love of the game.
        </span>
      </footer>
    </div>
  )
}

export default function App() {
  return (
    <AppProvider>
      <Shell />
    </AppProvider>
  )
}
