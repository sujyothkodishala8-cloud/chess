import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Chess, type PieceSymbol, type Square } from 'chess.js'
import {
  BookOpen,
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  Clipboard,
  FlipVertical2,
  Microscope,
  RotateCcw,
  Upload,
  Download,
  BarChart3,
} from 'lucide-react'
import Board, { type BoardArrow } from '../components/Board'
import { EvalBar, EngineBadge, MoveList } from '../components/ui'
import { useApp } from '../AppContext'
import { evalText, lineScore, useEngine, type EngineLine } from '../lib/engine'
import {
  loadFenToGame,
  parsePgnToGame,
  parseUci,
  pvToSan,
} from '../lib/chessUtils'
import { playMoveSound, playSound } from '../lib/sounds'
import { getExplorer, STATIC_DEMO, type ExplorerData } from '../lib/lichess'
import { loadLastPgn } from '../lib/storage'

export default function Analysis() {
  const { settings, openReview, reviewPgn } = useApp()
  const { engineRef, ready } = useEngine()

  const gameRef = useRef(new Chess())
  const startFenRef = useRef<string | undefined>(undefined)
  const [fen, setFen] = useState(gameRef.current.fen())
  const [viewPly, setViewPly] = useState(0)
  const [orientation, setOrientation] = useState<'white' | 'black'>('white')
  const [lines, setLines] = useState<EngineLine[]>([])
  const [ioText, setIOText] = useState('')
  const [ioError, setIOError] = useState('')
  const [toast, setToast] = useState('')
  const toastTimer = useRef<number | null>(null)

  const history = gameRef.current.history({ verbose: true })
  const sanMoves = history.map((move) => move.san)
  const fullPly = history.length

  const displayGame = useMemo(() => {
    if (viewPly >= fullPly) return gameRef.current
    const g = new Chess(startFenRef.current)
    for (let i = 0; i < viewPly; i += 1) {
      const move = history[i]
      if (!move) break
      g.move({ from: move.from, to: move.to, promotion: move.promotion })
    }
    return g
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fen, viewPly, fullPly])

  const displayFen = displayGame.fen()
  const lastMove = viewPly > 0 ? history[viewPly - 1] : undefined
  const evalLine = lines[0]

  const showToast = useCallback((message: string) => {
    setToast(message)
    if (toastTimer.current) window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(''), 2200)
  }, [])

  useEffect(() => {
    return () => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current)
    }
  }, [])

  /* ------------------------------- engine ------------------------------- */
  useEffect(() => {
    if (!ready) return
    const engine = engineRef.current
    if (!engine) return
    setLines([])
    let alive = true
    const job = engine.analyze(displayFen, {
      movetime: 900,
      multipv: 3,
      limitStrength: false,
      onUpdate: (next) => {
        if (alive) setLines(next)
      },
    })
    void job.promise.then((result) => {
      if (alive && !result.stopped && result.lines.length > 0) setLines(result.lines)
    })
    return () => {
      alive = false
      job.stop()
    }
  }, [displayFen, ready, engineRef])

  /* ------------------------------- navigation ------------------------------- */
  const goToPly = useCallback(
    (ply: number) => {
      const max = gameRef.current.history().length
      setViewPly(Math.max(0, Math.min(max, ply)))
    },
    [],
  )

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const tag = (event.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
      if (event.key === 'ArrowLeft') {
        event.preventDefault()
        goToPly(viewPly - 1)
      } else if (event.key === 'ArrowRight') {
        event.preventDefault()
        goToPly(viewPly + 1)
      } else if (event.key === 'Home') {
        event.preventDefault()
        goToPly(0)
      } else if (event.key === 'End') {
        event.preventDefault()
        goToPly(gameRef.current.history().length)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [goToPly, viewPly])

  /* ------------------------------- moves ------------------------------- */
  const handleMove = useCallback(
    (move: { from: Square; to: Square; promotion?: PieceSymbol }) => {
      const current = gameRef.current
      const moves = current.history({ verbose: true })
      let base: Chess
      if (viewPly < moves.length) {
        base = new Chess(startFenRef.current)
        for (let i = 0; i < viewPly; i += 1) {
          const old = moves[i]
          base.move({ from: old.from, to: old.to, promotion: old.promotion })
        }
      } else {
        base = current
      }
      try {
        const played = base.move(move)
        gameRef.current = base
        setFen(base.fen())
        setViewPly(viewPly + 1)
        playMoveSound(played, settings.sound)
      } catch {
        if (settings.sound) playSound('illegal')
      }
    },
    [viewPly, settings.sound],
  )

  const playLineFirstMove = (line: EngineLine) => {
    const parsed = line.pv[0] ? parseUci(line.pv[0]) : null
    if (parsed) handleMove(parsed)
  }

  /* ------------------------------- import / export ------------------------------- */
  function loadPgn(text: string) {
    try {
      const parsed = parsePgnToGame(text)
      gameRef.current = parsed
      startFenRef.current = undefined
      const nextHistory = parsed.history()
      setFen(parsed.fen())
      setViewPly(nextHistory.length)
      setIOError('')
      showToast('PGN loaded')
    } catch (error) {
      setIOError(error instanceof Error ? error.message : 'Could not load PGN')
    }
  }

  function loadFen(text: string) {
    try {
      const parsed = loadFenToGame(text)
      gameRef.current = parsed
      startFenRef.current = text.trim()
      setFen(parsed.fen())
      setViewPly(0)
      setIOError('')
      showToast('FEN loaded')
    } catch {
      setIOError('That is not a valid FEN')
    }
  }

  function loadLastGame() {
    const pgn = loadLastPgn()
    if (!pgn) {
      showToast('No finished game found yet')
      return
    }
    loadPgn(pgn)
  }

  function resetBoard() {
    const fresh = new Chess()
    gameRef.current = fresh
    startFenRef.current = undefined
    setFen(fresh.fen())
    setViewPly(0)
    setIOError('')
    showToast('Board reset')
  }

  async function copyText(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text)
      showToast(`${label} copied`)
    } catch {
      showToast('Clipboard is not available')
    }
  }

  /* ------------------------------- explorer ------------------------------- */
  const explorerCache = useRef(new Map<string, ExplorerData>())
  const [explorer, setExplorer] = useState<ExplorerData | null>(null)
  const [explorerLoading, setExplorerLoading] = useState(false)
  const [explorerError, setExplorerError] = useState('')

  useEffect(() => {
    if (STATIC_DEMO) {
      setExplorer(null)
      setExplorerLoading(false)
      setExplorerError('The opening explorer needs the local server with a Lichess token.')
      return
    }
    const cached = explorerCache.current.get(displayFen)
    if (cached) {
      setExplorer(cached)
      setExplorerError('')
      setExplorerLoading(false)
      return
    }
    let alive = true
    setExplorerLoading(true)
    setExplorerError('')
    const timer = window.setTimeout(() => {
      getExplorer(displayFen)
        .then((data) => {
          if (!alive) return
          explorerCache.current.set(displayFen, data)
          setExplorer(data)
        })
        .catch(() => {
          if (!alive) return
          setExplorer(null)
          setExplorerError('Opening book is unavailable right now')
        })
        .finally(() => {
          if (alive) setExplorerLoading(false)
        })
    }, 250)
    return () => {
      alive = false
      window.clearTimeout(timer)
    }
  }, [displayFen])

  const explorerTotal = explorer ? explorer.white + explorer.draws + explorer.black : 0
  const explorerMoves = explorer ? [...explorer.moves].sort((a, b) => b.white + b.draws + b.black - (a.white + a.draws + a.black)).slice(0, 8) : []

  /* ------------------------------- render ------------------------------- */
  const arrows: BoardArrow[] = []
  if (settings.engineArrows && evalLine?.pv[0]) {
    const parsed = parseUci(evalLine.pv[0])
    if (parsed) arrows.push({ from: parsed.from, to: parsed.to, color: '#2f9e5f' })
  }

  return (
    <div className="page analysis-page">
      <div className="page-heading">
        <div>
          <h1>Analysis Board</h1>
          <p>Explore moves with Stockfish, study openings with the master database and import your own games.</p>
        </div>
        <EngineBadge ready={ready} depth={evalLine?.depth} extra={evalLine ? evalText(evalLine) : undefined} />
      </div>

      <div className="analysis-layout">
        <section className="board-column">
          <div className="board-with-eval">
            <EvalBar line={evalLine} orientation={orientation} />
            <Board
              key={displayFen}
              fen={displayFen}
              orientation={orientation}
              onMove={handleMove}
              lastMove={lastMove ? { from: lastMove.from, to: lastMove.to } : null}
              arrows={arrows}
              theme={settings.boardTheme}
              showCoordinates={settings.showCoordinates}
              showLegalMoves={settings.showLegalMoves}
              animation={settings.animation}
            />
          </div>

          <div className="game-action-row">
            <button type="button" className="btn" onClick={() => goToPly(0)} disabled={viewPly === 0} title="Start (Home)">
              <ChevronFirst size={16} />
            </button>
            <button type="button" className="btn" onClick={() => goToPly(viewPly - 1)} disabled={viewPly === 0} title="Previous (←)">
              <ChevronLeft size={16} />
            </button>
            <button type="button" className="btn" onClick={() => goToPly(viewPly + 1)} disabled={viewPly >= fullPly} title="Next (→)">
              <ChevronRight size={16} />
            </button>
            <button type="button" className="btn" onClick={() => goToPly(fullPly)} disabled={viewPly >= fullPly} title="End (End)">
              <ChevronLast size={16} />
            </button>
            <button type="button" className="btn" onClick={() => setOrientation((value) => (value === 'white' ? 'black' : 'white'))} title="Flip board">
              <FlipVertical2 size={16} />
            </button>
            <button type="button" className="btn" onClick={resetBoard} title="Reset board">
              <RotateCcw size={16} /> Reset
            </button>
          </div>

          <div className="game-action-row secondary">
            <button type="button" className="btn" onClick={() => copyText(gameRef.current.pgn(), 'PGN')} disabled={fullPly === 0}>
              <Clipboard size={16} /> Copy PGN
            </button>
            <button type="button" className="btn" onClick={() => copyText(displayFen, 'FEN')}>
              <Download size={16} /> Copy FEN
            </button>
            <button type="button" className="btn" onClick={loadLastGame}>
              <Upload size={16} /> Load last game
            </button>
            <button
              type="button"
              className="btn primary"
              onClick={() => openReview(fullPly > 0 ? gameRef.current.pgn() : reviewPgn)}
              disabled={fullPly === 0}
            >
              <Microscope size={16} /> Game Review
            </button>
          </div>
        </section>

        <aside className="side-column">
          <div className="panel">
            <div className="panel-header between">
              <div className="panel-title">
                <BarChart3 size={16} />
                <h2>Engine</h2>
              </div>
              <small className="muted">Stockfish · top 3 lines</small>
            </div>
            <div className="panel-body stack">
              {lines.length === 0 && <div className="muted small">{ready ? 'Evaluating position…' : 'Loading engine…'}</div>}
              {lines.map((line) => (
                <button
                  type="button"
                  key={line.multipv}
                  className="engine-line"
                  onClick={() => playLineFirstMove(line)}
                  title="Play the first move of this line"
                >
                  <span className={`eval-chip ${lineScore(line) >= 0 ? 'white-adv' : 'black-adv'}`}>{evalText(line)}</span>
                  <span className="engine-line-moves">{pvToSan(displayFen, line.pv, 9).join(' ') || line.pv.slice(0, 9).join(' ')}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="panel">
            <div className="panel-header between">
              <div className="panel-title">
                <BookOpen size={16} />
                <h2>Opening explorer</h2>
              </div>
              {explorer?.opening?.name && <small className="muted">{explorer.opening.eco}</small>}
            </div>
            <div className="panel-body">
              {explorerLoading && <div className="muted small">Looking up master games…</div>}
              {!explorerLoading && explorerError && <div className="muted small">{explorerError}</div>}
              {!explorerLoading && !explorerError && explorer && explorerTotal === 0 && (
                <div className="muted small">No database games from this position.</div>
              )}
              {!explorerLoading && explorer && explorerTotal > 0 && (
                <>
                  <div className="explorer-opening">{explorer.opening?.name ?? 'Unknown opening'}</div>
                  <small className="muted">{explorerTotal.toLocaleString()} master games</small>
                  <div className="explorer-list">
                    {explorerMoves.map((move) => {
                      const total = move.white + move.draws + move.black
                      const wp = total ? (move.white / total) * 100 : 0
                      const dp = total ? (move.draws / total) * 100 : 0
                      const bp = total ? (move.black / total) * 100 : 0
                      return (
                        <button type="button" className="explorer-row" key={move.uci} onClick={() => {
                          const parsed = parseUci(move.uci)
                          if (parsed) handleMove(parsed)
                        }}>
                          <span className="explorer-san">{move.san}</span>
                          <span className="explorer-count">{total.toLocaleString()}</span>
                          <span className="explorer-bar" aria-hidden="true">
                            <i style={{ width: `${wp}%` }} className="w" />
                            <i style={{ width: `${dp}%` }} className="d" />
                            <i style={{ width: `${bp}%` }} className="b" />
                          </span>
                          <span className="explorer-pct">{Math.round(wp)}%</span>
                        </button>
                      )
                    })}
                  </div>
                  <div className="explorer-legend">
                    <span><i className="w" /> White</span>
                    <span><i className="d" /> Draw</span>
                    <span><i className="b" /> Black</span>
                  </div>
                </>
              )}
            </div>
          </div>

          <div className="panel moves-panel">
            <div className="panel-header">
              <div className="panel-title">
                <ChevronRight size={16} />
                <h2>Moves</h2>
              </div>
            </div>
            <MoveList moves={sanMoves} viewPly={viewPly} onSelectPly={goToPly} />
          </div>

          <div className="panel">
            <div className="panel-header between">
              <div className="panel-title">
                <Upload size={16} />
                <h2>Import PGN / FEN</h2>
              </div>
            </div>
            <div className="panel-body stack">
              <textarea
                className="textarea"
                rows={4}
                placeholder={'Paste a PGN (e.g. 1. e4 e5 2. Nf3 Nc6) or a FEN position…'}
                value={ioText}
                onChange={(event) => {
                  setIOText(event.target.value)
                  setIOError('')
                }}
              />
              {ioError && <div className="form-error">{ioError}</div>}
              <div className="button-row">
                <button type="button" className="btn primary" disabled={!ioText.trim()} onClick={() => loadPgn(ioText)}>
                  Load PGN
                </button>
                <button type="button" className="btn" disabled={!ioText.trim()} onClick={() => loadFen(ioText)}>
                  Load FEN
                </button>
                <button type="button" className="btn ghost" onClick={() => { setIOText(''); setIOError('') }}>
                  Clear
                </button>
              </div>
            </div>
          </div>
        </aside>
      </div>

      {toast && <div className="toast">{toast}</div>}
    </div>
  )
}
