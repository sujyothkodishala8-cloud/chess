import { useEffect, useState } from 'react'
import {
  ArrowRight,
  BarChart3,
  Cpu,
  ExternalLink,
  Flame,
  Gamepad2,
  Globe,
  Microscope,
  Play,
  Puzzle,
  Sparkles,
  Swords,
  Trophy,
  User,
} from 'lucide-react'
import Board from '../components/Board'
import { useApp, type Page } from '../AppContext'
import { beginLichessLogin, getAccount, isAuthRequiredError, STATIC_DEMO, type LichessAccount } from '../lib/lichess'
import { useLichessAuth } from '../hooks/useLichessAuth'
import { loadLastPgn } from '../lib/storage'

const HERO_FEN = 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4'

const FEATURES: { page: Page; icon: typeof Cpu; title: string; text: string; tone: string }[] = [
  {
    page: 'play',
    icon: Cpu,
    title: 'Play vs Computer',
    text: 'Seven strength levels, real clocks, hints and undo — powered by Stockfish in your browser.',
    tone: 'navy',
  },
  {
    page: 'online',
    icon: Globe,
    title: 'Play Online',
    text: 'Quick pair or challenge a friend on Lichess. Real opponents, real ratings, right on this board.',
    tone: 'blue',
  },
  {
    page: 'puzzles',
    icon: Puzzle,
    title: 'Daily Puzzles',
    text: 'Fresh tactics from Lichess games every day. Solve, build a streak and sharpen your calculation.',
    tone: 'amber',
  },
  {
    page: 'analysis',
    icon: BarChart3,
    title: 'Analysis Board',
    text: 'Top-3 engine lines, evaluation bar, master opening explorer and PGN / FEN import.',
    tone: 'violet',
  },
  {
    page: 'review',
    icon: Microscope,
    title: 'Game Review',
    text: 'Every move graded from Best to Blunder with accuracy scores for both players.',
    tone: 'rose',
  },
  {
    page: 'play',
    icon: Gamepad2,
    title: 'Pass & Play',
    text: 'Share the board with a friend on the same device, with your favourite time control.',
    tone: 'slate',
  },
]

export default function Home() {
  const { navigate, stats, records, settings, openReview } = useApp()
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

  const decided = stats.wins + stats.losses + stats.draws
  const winRate = decided ? Math.round((stats.wins / decided) * 100) : 0
  const lastPgn = loadLastPgn()

  return (
    <div className="page home-page">
      <section className="hero">
        <div className="hero-copy">
          <span className="eyebrow"><Sparkles size={14} /> Your complete chess studio</span>
          <h1>
            Play. Learn. <em>Improve.</em>
          </h1>
          <p>
            Challenge Stockfish, play real opponents online, solve daily tactics and review every game — all in one
            beautiful board, right in your browser.
          </p>
          <div className="hero-actions">
            <button type="button" className="btn primary large" onClick={() => navigate('play')}>
              <Play size={18} /> Play vs Computer
            </button>
            <button type="button" className="btn large" onClick={() => navigate('online')}>
              <Globe size={18} /> Play Online
            </button>
          </div>
          <div className="hero-points">
            <span>✓ Stockfish engine</span>
            <span>✓ Lichess online play</span>
            <span>✓ Game review</span>
            <span>✓ Free & private</span>
          </div>
        </div>
        <div className="hero-art">
          <div className="hero-board-wrap">
            <Board
              fen={HERO_FEN}
              orientation="white"
              interactive={false}
              movableColor={null}
              showCoordinates={false}
              showLegalMoves={false}
              animation={false}
              theme={settings.boardTheme}
              className="hero-board"
            />
            <div className="hero-card floating-card">
              <span className="status-dot ready" />
              <div>
                <strong>Stockfish 19</strong>
                <small>running in your browser</small>
              </div>
            </div>
            <div className="hero-card floating-card second">
              <Trophy size={16} />
              <div>
                <strong>Daily puzzles</strong>
                <small>{stats.puzzleStreak > 0 ? `${stats.puzzleStreak} day streak` : 'New tactic every day'}</small>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="feature-grid">
        {FEATURES.map((feature) => {
          const Icon = feature.icon
          return (
            <button
              type="button"
              key={feature.title}
              className={`feature-card tone-${feature.tone}`}
              onClick={() => navigate(feature.page)}
            >
              <span className="feature-icon">
                <Icon size={22} />
              </span>
              <strong>{feature.title}</strong>
              <p>{feature.text}</p>
              <span className="feature-link">
                Open <ArrowRight size={14} />
              </span>
            </button>
          )
        })}
      </section>

      <section className="home-dashboard">
        <div className="panel">
          <div className="panel-header">
            <div className="panel-title">
              <BarChart3 size={16} />
              <h2>Your stats</h2>
            </div>
          </div>
          <div className="panel-body">
            <div className="stat-grid four">
              <div className="stat-card">
                <Gamepad2 size={18} />
                <strong>{stats.games}</strong>
                <small>Games</small>
              </div>
              <div className="stat-card win">
                <Trophy size={18} />
                <strong>{stats.wins}</strong>
                <small>Wins</small>
              </div>
              <div className="stat-card">
                <Swords size={18} />
                <strong>{stats.draws}</strong>
                <small>Draws</small>
              </div>
              <div className="stat-card loss">
                <Flame size={18} />
                <strong>{stats.losses}</strong>
                <small>Losses</small>
              </div>
            </div>
            <div className="winrate">
              <div className="winrate-head">
                <span>Win rate</span>
                <strong>{winRate}%</strong>
              </div>
              <div className="winrate-bar">
                <span className="w" style={{ width: `${decided ? (stats.wins / decided) * 100 : 0}%` }} />
                <span className="d" style={{ width: `${decided ? (stats.draws / decided) * 100 : 0}%` }} />
                <span className="b" style={{ width: `${decided ? (stats.losses / decided) * 100 : 0}%` }} />
              </div>
            </div>
          </div>
        </div>

        <div className="panel">
          <div className="panel-header between">
            <div className="panel-title">
              <Globe size={16} />
              <h2>Lichess account</h2>
            </div>
            {account && (
              <a
                className="btn tiny"
                href={account.url ?? `https://lichess.org/@/${account.username}`}
                target="_blank"
                rel="noreferrer"
              >
                Open <ExternalLink size={13} />
              </a>
            )}
          </div>
          <div className="panel-body stack">
            {!lichessReady ? (
              <>
                <div className="muted small">
                  Log in with your Lichess account to play real opponents online and see your ratings. The login happens
                  on lichess.org and your token is kept only in this browser.
                </div>
                <button type="button" className="btn primary full" onClick={() => void beginLichessLogin('home')}>
                  <User size={16} /> Log in with Lichess
                </button>
                <button type="button" className="btn full" onClick={() => navigate('puzzles')}>
                  <Puzzle size={16} /> Try today’s puzzles
                </button>
              </>
            ) : account ? (
              <>
                <div className="lichess-user">
                  <div className="player-avatar">
                    {account.title ? `${account.title} ` : ''}
                    {account.username.slice(0, 1).toUpperCase()}
                  </div>
                  <div>
                    <strong>{account.title ? `${account.title} ` : ''}{account.username}</strong>
                    <small>{account.count ? `${account.count.all} Lichess games played` : 'Connected to Lichess'}</small>
                  </div>
                </div>
                <div className="perf-grid">
                  {(['bullet', 'blitz', 'rapid', 'classical'] as const).map((key) => (
                    <div className="perf-card" key={key}>
                      <small>{key}</small>
                      <strong>{account.perfs?.[key]?.rating ?? '—'}</strong>
                    </div>
                  ))}
                </div>
                <button type="button" className="btn primary full" onClick={() => navigate('online')}>
                  <Swords size={16} /> Find an online game
                </button>
              </>
            ) : accountError ? (
              <>
                <div className="muted small">
                  {STATIC_DEMO
                    ? 'Lichess isn’t reachable right now. Check your internet connection and try again.'
                    : 'Lichess isn’t reachable right now. Make sure the dev server is running with the Lichess token configured.'}
                </div>
                <button type="button" className="btn full" onClick={() => navigate('online')}>
                  <User size={16} /> Go to online play
                </button>
              </>
            ) : (
              <div className="muted small">Connecting to your Lichess account…</div>
            )}
          </div>
        </div>

        <div className="panel recent-panel">
          <div className="panel-header between">
            <div className="panel-title">
              <Microscope size={16} />
              <h2>Recent games</h2>
            </div>
            {lastPgn && (
              <button type="button" className="btn tiny" onClick={() => openReview(lastPgn)}>
                Review last game
              </button>
            )}
          </div>
          <div className="panel-body">
            {records.length === 0 ? (
              <div className="empty-state">
                <p>No games yet. Play your first game against Stockfish or a friend — it will show up here.</p>
                <button type="button" className="btn primary" onClick={() => navigate('play')}>
                  <Play size={15} /> Start playing
                </button>
              </div>
            ) : (
              <div className="records-list">
                {records.slice(0, 6).map((record) => (
                  <div className="record-row" key={record.id}>
                    <span className={`record-result ${record.result}`}>
                      {record.result === 'win' ? 'W' : record.result === 'loss' ? 'L' : 'D'}
                    </span>
                    <div className="record-info">
                      <strong>{record.opponent}</strong>
                      <small>
                        {new Date(record.date).toLocaleDateString()} · {record.resultText}
                      </small>
                    </div>
                    <button type="button" className="btn tiny" onClick={() => openReview(record.pgn)}>
                      Review
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  )
}
