import { useEffect, useState } from 'react'
import { Check, Database, ExternalLink, Palette, RotateCcw, Settings as SettingsIcon, User, Volume2 } from 'lucide-react'
import Board from '../components/Board'
import { useApp } from '../AppContext'
import {
  beginLichessLogin,
  getAccount,
  isAuthRequiredError,
  logoutLichess,
  STATIC_DEMO,
  type LichessAccount,
} from '../lib/lichess'
import { useLichessAuth } from '../hooks/useLichessAuth'
import { BOARD_THEMES, type Settings as SettingsType } from '../lib/storage'

const PREVIEW_FEN = 'r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 w - - 4 7'

function ToggleRow({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string
  hint: string
  checked: boolean
  onChange: (value: boolean) => void
}) {
  return (
    <label className="toggle-row">
      <div>
        <strong>{label}</strong>
        <small>{hint}</small>
      </div>
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      <span className="switch" aria-hidden="true" />
    </label>
  )
}

export default function Settings() {
  const { settings, updateSettings, resetLocalData } = useApp()
  const { hasAccess: lichessReady } = useLichessAuth()
  const [account, setAccount] = useState<LichessAccount | null>(null)
  const [accountError, setAccountError] = useState(false)

  useEffect(() => {
    if (!lichessReady) {
      setAccount(null)
      setAccountError(false)
      return
    }
    let alive = true
    getAccount()
      .then((data) => {
        if (alive) {
          setAccount(data)
          setAccountError(false)
        }
      })
      .catch((error: unknown) => {
        if (alive && !isAuthRequiredError(error)) setAccountError(true)
      })
    return () => {
      alive = false
    }
  }, [lichessReady])

  const patch = (value: Partial<SettingsType>) => updateSettings(value)

  function handleReset() {
    if (window.confirm('Delete your local stats, game history and last game? This cannot be undone.')) {
      resetLocalData()
    }
  }

  return (
    <div className="page settings-page">
      <div className="page-heading">
        <div>
          <h1>Settings</h1>
          <p>Personalise the board, sounds and gameplay. Changes are saved automatically on this device.</p>
        </div>
        <div className="engine-badge">
          <Check size={15} />
          <span>Saved automatically</span>
        </div>
      </div>

      <div className="settings-layout">
        <div className="settings-column">
          <div className="panel">
            <div className="panel-header">
              <div className="panel-title">
                <User size={16} />
                <h2>Profile</h2>
              </div>
            </div>
            <div className="panel-body stack">
              <label className="field">
                <span className="section-label">Display name</span>
                <input
                  className="input"
                  type="text"
                  maxLength={24}
                  value={settings.playerName}
                  onChange={(event) => patch({ playerName: event.target.value })}
                  placeholder="Your name"
                />
                <small className="muted">Shown next to your avatar in games played on this device.</small>
              </label>
            </div>
          </div>

          <div className="panel">
            <div className="panel-header">
              <div className="panel-title">
                <Palette size={16} />
                <h2>Board theme</h2>
              </div>
            </div>
            <div className="panel-body">
              <div className="theme-grid">
                {BOARD_THEMES.map((theme) => (
                  <button
                    type="button"
                    key={theme.id}
                    className={`theme-swatch ${settings.boardTheme === theme.id ? 'active' : ''}`}
                    onClick={() => patch({ boardTheme: theme.id })}
                  >
                    <span className="swatch-preview">
                      <i style={{ background: theme.light }} />
                      <i style={{ background: theme.dark }} />
                      <i style={{ background: theme.dark }} />
                      <i style={{ background: theme.light }} />
                    </span>
                    <span>{theme.label}</span>
                    {settings.boardTheme === theme.id && <Check size={14} />}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="panel">
            <div className="panel-header">
              <div className="panel-title">
                <SettingsIcon size={16} />
                <h2>Board & gameplay</h2>
              </div>
            </div>
            <div className="panel-body stack">
              <ToggleRow
                label="Coordinates"
                hint="Show file and rank letters on the board"
                checked={settings.showCoordinates}
                onChange={(value) => patch({ showCoordinates: value })}
              />
              <ToggleRow
                label="Legal move hints"
                hint="Highlight legal moves and captures when a piece is selected"
                checked={settings.showLegalMoves}
                onChange={(value) => patch({ showLegalMoves: value })}
              />
              <ToggleRow
                label="Engine arrows"
                hint="Show the engine's best move as an arrow on the board"
                checked={settings.engineArrows}
                onChange={(value) => patch({ engineArrows: value })}
              />
              <ToggleRow
                label="Piece animations"
                hint="Animate pieces subtly when the position changes"
                checked={settings.animation}
                onChange={(value) => patch({ animation: value })}
              />
              <ToggleRow
                label="Confirm before resigning"
                hint="Ask for confirmation before you resign a game"
                checked={settings.confirmResign}
                onChange={(value) => patch({ confirmResign: value })}
              />
            </div>
          </div>

          <div className="panel">
            <div className="panel-header">
              <div className="panel-title">
                <Volume2 size={16} />
                <h2>Sound</h2>
              </div>
            </div>
            <div className="panel-body stack">
              <ToggleRow
                label="Move sounds"
                hint="Play sounds for moves, captures, checks and game results"
                checked={settings.sound}
                onChange={(value) => patch({ sound: value })}
              />
            </div>
          </div>

          <div className="panel">
            <div className="panel-header">
              <div className="panel-title">
                <Database size={16} />
                <h2>Data & connections</h2>
              </div>
            </div>
            <div className="panel-body stack">
              <div className="connection-box">
                <strong>Lichess</strong>
                {!lichessReady ? (
                  <span className="muted">
                    {STATIC_DEMO
                      ? 'Not logged in. Log in with your Lichess account to play online on this site.'
                      : 'Connecting to Lichess…'}
                  </span>
                ) : account ? (
                  <span>
                    Connected as <b>{account.username}</b>{' '}
                    <a href={account.url ?? `https://lichess.org/@/${account.username}`} target="_blank" rel="noreferrer">
                      (profile) <ExternalLink size={12} />
                    </a>
                  </span>
                ) : accountError ? (
                  <span className="muted">
                    {STATIC_DEMO
                      ? 'Not reachable — check your internet connection.'
                      : 'Not reachable — check the server-side token.'}
                  </span>
                ) : (
                  <span className="muted">Checking connection…</span>
                )}
                {STATIC_DEMO && (
                  <div>
                    {lichessReady ? (
                      <button type="button" className="btn small" onClick={() => void logoutLichess()}>
                        Log out of Lichess
                      </button>
                    ) : (
                      <button type="button" className="btn small primary" onClick={() => void beginLichessLogin('settings')}>
                        Log in with Lichess
                      </button>
                    )}
                  </div>
                )}
                <small className="muted">
                  {STATIC_DEMO
                    ? 'On this hosted site you log in with your own Lichess account. Your token is stored only in this browser and can be revoked with “Log out of Lichess”.'
                    : 'Your Lichess token is kept in .env.local on the server and is never sent to the browser.'}
                </small>
              </div>
              <button type="button" className="btn danger" onClick={handleReset}>
                <RotateCcw size={15} /> Reset local stats & games
              </button>
            </div>
          </div>
        </div>

        <aside className="settings-preview">
          <div className="panel sticky-panel">
            <div className="panel-header">
              <div className="panel-title">
                <Palette size={16} />
                <h2>Live preview</h2>
              </div>
            </div>
            <div className="panel-body">
              <Board
                fen={PREVIEW_FEN}
                orientation="white"
                movableColor={null}
                arrows={settings.engineArrows ? [{ from: 'c1', to: 'g5', color: '#2f8ce8' }] : []}
                theme={settings.boardTheme}
                showCoordinates={settings.showCoordinates}
                showLegalMoves={settings.showLegalMoves}
                animation={settings.animation}
              />
              <p className="muted small preview-note">
                This is how the board will look in games and analysis. Select a theme on the left to try it out.
              </p>
            </div>
          </div>
        </aside>
      </div>
    </div>
  )
}
