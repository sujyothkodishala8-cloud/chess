import { useEffect, useMemo, useRef, useState } from 'react'
import { Chess, type Color, type PieceSymbol, type Square } from 'chess.js'
import {
  Cpu,
  Users,
  RotateCcw,
  Flag,
  Handshake,
  Lightbulb,
  Clipboard,
  FlipVertical2,
  Plus,
  Eye,
  Target,
} from 'lucide-react'
import Board, { type BoardArrow } from '../components/Board'
import { EvalBar, EngineBadge, MoveList, PlayerCard } from '../components/ui'
import { useApp } from '../AppContext'
import { lineScore, useEngine, type EngineLine } from '../lib/engine'
import {
  START_FEN,
  computeMaterial,
  findKingSquare,
  formatClock,
  getGameOutcome,
  otherColor,
  parseUci,
  colorName,
  type GameOutcome,
} from '../lib/chessUtils'
import { playMoveSound, playSound } from '../lib/sounds'
import { saveLastPgn } from '../lib/storage'

type Mode = 'ai' | 'local'
type SideChoice = 'white' | 'black' | 'random'

type TimeControl = { id: string; label: string; initial: number; increment: number; unlimited?: boolean }

const TIME_CONTROLS: TimeControl[] = [
  { id: '1+0', label: '1 min', initial: 60, increment: 0 },
  { id: '3+0', label: '3 min', initial: 180, increment: 0 },
  { id: '3+2', label: '3 | 2', initial: 180, increment: 2 },
  { id: '5+3', label: '5 | 3', initial: 300, increment: 3 },
  { id: '10+0', label: '10 min', initial: 600, increment: 0 },
  { id: '10+5', label: '10 | 5', initial: 600, increment: 5 },
  { id: '15+10', label: '15 | 10', initial: 900, increment: 10 },
  { id: '30+0', label: '30 min', initial: 1800, increment: 0 },
  { id: 'unlimited', label: 'Unlimited', initial: 0, increment: 0, unlimited: true },
]

type Level = { id: string; label: string; elo: number; skill: number; movetime: number }

const LEVELS: Level[] = [
  { id: 'beginner', label: 'Beginner', elo: 1320, skill: 1, movetime: 300 },
  { id: 'casual', label: 'Casual', elo: 1500, skill: 4, movetime: 400 },
  { id: 'club', label: 'Club player', elo: 1750, skill: 7, movetime: 500 },
  { id: 'intermediate', label: 'Intermediate', elo: 2050, skill: 10, movetime: 600 },
  { id: 'advanced', label: 'Advanced', elo: 2400, skill: 14, movetime: 800 },
  { id: 'expert', label: 'Expert', elo: 2750, skill: 18, movetime: 1000 },
  { id: 'master', label: 'Master', elo: 3100, skill: 20, movetime: 1400 },
]

const DRAW_OUTCOME: GameOutcome = { over: true, winner: null, reason: 'agreement', title: 'Draw by agreement' }

export default function Play() {
  const { settings, recordGame, openReview } = useApp()
  const { engineRef, ready } = useEngine()

  const gameRef = useRef(new Chess())
  const [fen, setFen] = useState(START_FEN)
  const [mode, setMode] = useState<Mode>('ai')
  const [sideChoice, setSideChoice] = useState<SideChoice>('white')
  const [playerSide, setPlayerSide] = useState<Color>('w')
  const [orientation, setOrientation] = useState<'white' | 'black'>('white')
  const [levelId, setLevelId] = useState('casual')
  const [tcId, setTcId] = useState('10+0')
  const [clocks, setClocks] = useState({ w: 600_000, b: 600_000 })
  const [resignedBy, setResignedBy] = useState<Color | null>(null)
  const [timeoutLoser, setTimeoutLoser] = useState<Color | null>(null)
  const [drawAgreed, setDrawAgreed] = useState(false)
  const [lines, setLines] = useState<EngineLine[]>([])
  const [hint, setHint] = useState<BoardArrow | null>(null)
  const [resetKey, setResetKey] = useState(0)
  const [dismissed, setDismissed] = useState(false)
  const [toast, setToast] = useState('')
  const [copied, setCopied] = useState(false)

  const recordedRef = useRef(false)
  const analysisTokenRef = useRef(0)
  const lastTickRef = useRef(Date.now())
  const toastTimerRef = useRef<number | null>(null)
  const settingsRef = useRef(settings)
  settingsRef.current = settings
  const makeAiMoveRef = useRef<(uci: string) => void>(() => {})

  const level = LEVELS.find((item) => item.id === levelId) ?? LEVELS[1]
  const tc = TIME_CONTROLS.find((item) => item.id === tcId) ?? TIME_CONTROLS[4]
  const unlimited = Boolean(tc.unlimited)

  const game = gameRef.current
  const outcome = useMemo(() => {
    const base = getGameOutcome(game, resignedBy, timeoutLoser)
    if (base.over) return base
    if (drawAgreed) return DRAW_OUTCOME
    return base
    // fen is the render trigger for mutated gameRef state
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fen, resignedBy, timeoutLoser, drawAgreed])

  const history = game.history({ verbose: true })
  const sanMoves = history.map((move) => move.san)
  const lastMove = history.at(-1) ?? null
  const turn = game.turn()
  const started = history.length > 0
  const material = computeMaterial(game)
  const bottomColor: Color = orientation === 'white' ? 'w' : 'b'
  const topColor = otherColor(bottomColor)

  const showToast = (message: string) => {
    setToast(message)
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current)
    toastTimerRef.current = window.setTimeout(() => setToast(''), 2600)
  }

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current)
    }
  }, [])

  useEffect(() => {
    setHint(null)
  }, [fen, resetKey])

  /* ----------------------------- clock ticking ----------------------------- */
  const clockRunning = !unlimited && !outcome.over && started
  useEffect(() => {
    lastTickRef.current = Date.now()
    if (!clockRunning) return
    const id = window.setInterval(() => {
      const now = Date.now()
      const delta = now - lastTickRef.current
      lastTickRef.current = now
      setClocks((prev) => {
        const side = gameRef.current.turn()
        if (gameRef.current.isGameOver()) return prev
        const nextValue = Math.max(0, prev[side] - delta)
        if (nextValue === prev[side]) return prev
        return { ...prev, [side]: nextValue }
      })
    }, 100)
    return () => window.clearInterval(id)
  }, [clockRunning])

  useEffect(() => {
    if (unlimited || outcome.over || timeoutLoser) return
    if (clocks.w <= 0) setTimeoutLoser('w')
    else if (clocks.b <= 0) setTimeoutLoser('b')
  }, [clocks, unlimited, outcome.over, timeoutLoser])

  /* ------------------------------ moves & sounds ------------------------------ */
  const addIncrement = (mover: Color) => {
    if (tc.increment <= 0) return
    setClocks((prev) => ({ ...prev, [mover]: prev[mover] + tc.increment * 1000 }))
  }

  const makeAiMove = (uci: string) => {
    const current = gameRef.current
    if (current.isGameOver() || current.turn() === playerSide) return
    const parsed = parseUci(uci)
    if (!parsed) return
    try {
      const move = current.move({ from: parsed.from, to: parsed.to, promotion: parsed.promotion })
      setFen(current.fen())
      setLines([])
      addIncrement(move.color)
      lastTickRef.current = Date.now()
      playMoveSound(move, settingsRef.current.sound)
    } catch {
      // ignore invalid engine move
    }
  }
  makeAiMoveRef.current = makeAiMove

  const handleHumanMove = ({ from, to, promotion }: { from: Square; to: Square; promotion?: PieceSymbol }) => {
    if (outcome.over) return
    const current = gameRef.current
    if (mode === 'ai' && current.turn() !== playerSide) return
    try {
      const move = current.move({ from, to, promotion })
      setFen(current.fen())
      setLines([])
      setHint(null)
      addIncrement(move.color)
      lastTickRef.current = Date.now()
      playMoveSound(move, settings.sound)
    } catch {
      if (settings.sound) playSound('illegal')
    }
  }

  /* ------------------------------ engine analysis ------------------------------ */
  useEffect(() => {
    if (!ready || outcome.over) {
      setLines([])
      return
    }
    const engine = engineRef.current
    if (!engine) return
    const token = ++analysisTokenRef.current
    const isAiTurn = mode === 'ai' && gameRef.current.turn() !== playerSide
    const job = engine.analyze(fen, {
      movetime: isAiTurn ? level.movetime : 350,
      multipv: 1,
      limitStrength: isAiTurn,
      elo: level.elo,
      skill: level.skill,
      onUpdate: (next) => {
        if (analysisTokenRef.current === token) setLines(next)
      },
    })
    let alive = true
    void job.promise.then((result) => {
      if (!alive || analysisTokenRef.current !== token || result.stopped) return
      if (isAiTurn && result.bestMove) {
        makeAiMoveRef.current(result.bestMove)
      }
    })
    return () => {
      alive = false
      job.stop()
    }
  }, [fen, ready, outcome.over, mode, playerSide, level.elo, level.skill, level.movetime, resetKey, engineRef])

  /* ------------------------------ record finished game ------------------------------ */
  useEffect(() => {
    if (!outcome.over || recordedRef.current) return
    recordedRef.current = true
    const pgn = gameRef.current.pgn()
    saveLastPgn(pgn)
    const perspective: Color = mode === 'ai' ? playerSide : 'w'
    const result = outcome.winner === null ? 'draw' : outcome.winner === perspective ? 'win' : 'loss'
    const opponent = mode === 'ai' ? `Stockfish · ${level.label}` : 'Pass and play'
    recordGame({ pgn, result, resultText: outcome.title, opponent, mode })
    if (settingsRef.current.sound) {
      if (mode === 'ai') {
        if (result === 'win') playSound('win')
        else if (result === 'loss') playSound('lose')
        else playSound('draw')
      } else {
        playSound('win')
      }
    }
  }, [outcome, mode, playerSide, level.label, recordGame])

  /* ---------------------------------- actions ---------------------------------- */
  function startNewGame(overrides?: { mode?: Mode; side?: SideChoice; tc?: string }) {
    const nextMode = overrides?.mode ?? mode
    const nextSide = overrides?.side ?? sideChoice
    const nextTc = TIME_CONTROLS.find((item) => item.id === (overrides?.tc ?? tcId)) ?? tc
    const chosen: Color =
      nextMode === 'local'
        ? 'w'
        : nextSide === 'random'
          ? Math.random() > 0.5
            ? 'w'
            : 'b'
          : nextSide === 'white'
            ? 'w'
            : 'b'

    const fresh = new Chess()
    gameRef.current = fresh
    setMode(nextMode)
    setPlayerSide(chosen)
    setOrientation(nextMode === 'ai' && chosen === 'b' ? 'black' : 'white')
    setTcId(nextTc.id)
    setFen(fresh.fen())
    setClocks({ w: nextTc.initial * 1000, b: nextTc.initial * 1000 })
    setResignedBy(null)
    setTimeoutLoser(null)
    setDrawAgreed(false)
    setLines([])
    setHint(null)
    setDismissed(false)
    setCopied(false)
    recordedRef.current = false
    lastTickRef.current = Date.now()
    setResetKey((key) => key + 1)
    analysisTokenRef.current += 1
  }

  function undoMove() {
    if (outcome.over) return
    const current = gameRef.current
    const moves = current.history()
    if (moves.length === 0) return
    if (mode === 'ai') {
      if (moves.length === 1 && current.turn() !== playerSide) return
      current.undo()
      if (current.turn() !== playerSide && current.history().length > 0) current.undo()
    } else {
      current.undo()
    }
    setFen(current.fen())
    setLines([])
    setHint(null)
    setResignedBy(null)
    setTimeoutLoser(null)
    setDrawAgreed(false)
    lastTickRef.current = Date.now()
    setResetKey((key) => key + 1)
  }

  function handleResign() {
    if (outcome.over) return
    const resigning: Color = mode === 'ai' ? playerSide : turn
    if (settings.confirmResign && !window.confirm(`Resign as ${colorName(resigning)}?`)) return
    setResignedBy(resigning)
  }

  function handleDrawOffer() {
    if (outcome.over) return
    if (mode === 'local') {
      setDrawAgreed(true)
      showToast('Draw agreed')
      return
    }
    const evaluation = lines[0] ? lineScore(lines[0]) : 0
    const aiColor = otherColor(playerSide)
    const aiPerspective = aiColor === 'w' ? evaluation : -evaluation
    const accept = aiPerspective <= -60 || (history.length >= 30 && aiPerspective < 25)
    if (accept) {
      setDrawAgreed(true)
      showToast('Stockfish accepts your draw offer')
    } else {
      showToast('Stockfish declines the draw offer')
    }
  }

  function showHint() {
    if (outcome.over) return
    const best = lines[0]?.pv[0]
    const parsed = best ? parseUci(best) : null
    if (parsed) {
      setHint({ from: parsed.from, to: parsed.to, color: '#2f9e5f' })
    } else {
      showToast('Engine is still thinking…')
    }
  }

  async function copyPgn() {
    try {
      await navigator.clipboard.writeText(gameRef.current.pgn())
      setCopied(true)
      showToast('PGN copied to clipboard')
      window.setTimeout(() => setCopied(false), 1500)
    } catch {
      showToast('Clipboard is not available')
    }
  }

  const arrows: BoardArrow[] = []
  if (hint) arrows.push(hint)
  else if (settings.engineArrows && lines[0]?.pv[0] && !outcome.over) {
    const parsed = parseUci(lines[0].pv[0])
    if (parsed) arrows.push({ from: parsed.from, to: parsed.to, color: '#2f9e5f' })
  }

  const movableColor: Color | null | undefined = outcome.over
    ? null
    : mode === 'ai'
      ? turn === playerSide
        ? playerSide
        : null
      : undefined

  const playerName = (color: Color) => {
    if (mode === 'ai') {
      return color === playerSide ? settings.playerName || 'You' : `Stockfish`
    }
    return color === 'w' ? 'White' : 'Black'
  }
  const playerSubtitle = (color: Color) => {
    const side = color === 'w' ? 'White' : 'Black'
    if (mode === 'ai') return color === playerSide ? `${side} · You` : `${side} · ${level.label} (~${level.elo})`
    return `${side} · Local player`
  }
  const avatarFor = (color: Color) => {
    if (mode === 'ai') return color === playerSide ? (settings.playerName || 'Y').slice(0, 1).toUpperCase() : 'S'
    return color === 'w' ? 'W' : 'B'
  }
  const clockActive = (color: Color) => !outcome.over && started && turn === color

  const checkSquare = game.isCheck() ? findKingSquare(game, turn) : null
  const evalLine = lines[0]

  return (
    <div className="page play-page">
      <div className="page-heading">
        <div>
          <h1>Play Chess</h1>
          <p>Challenge Stockfish, pass and play with a friend, or play online on Lichess.</p>
        </div>
        <EngineBadge ready={ready} depth={evalLine?.depth} extra={evalLine ? `${formatClock(level.movetime)} think` : undefined} />
      </div>

      <div className="play-layout">
        <section className="board-column">
          <PlayerCard
            name={playerName(topColor)}
            subtitle={playerSubtitle(topColor)}
            avatar={avatarFor(topColor)}
            clockMs={clocks[topColor]}
            unlimited={unlimited}
            active={clockActive(topColor)}
            captured={topColor === 'w' ? material.capturedByWhite : material.capturedByBlack}
            materialDiff={topColor === 'w' ? material.diff : -material.diff}
            variant="opponent"
          />
          <div className="board-with-eval">
            <EvalBar line={evalLine} orientation={orientation} />
            <Board
              key={resetKey}
              fen={fen}
              orientation={orientation}
              onMove={handleHumanMove}
              movableColor={movableColor}
              lastMove={lastMove ? { from: lastMove.from, to: lastMove.to } : null}
              arrows={arrows}
              theme={settings.boardTheme}
              showCoordinates={settings.showCoordinates}
              showLegalMoves={settings.showLegalMoves}
              animation={settings.animation}
              checkSquare={checkSquare}
            />
          </div>
          <PlayerCard
            name={playerName(bottomColor)}
            subtitle={playerSubtitle(bottomColor)}
            avatar={avatarFor(bottomColor)}
            clockMs={clocks[bottomColor]}
            unlimited={unlimited}
            active={clockActive(bottomColor)}
            captured={bottomColor === 'w' ? material.capturedByWhite : material.capturedByBlack}
            materialDiff={bottomColor === 'w' ? material.diff : -material.diff}
            variant="player"
          />

          <div className="game-action-row">
            <button type="button" className="btn" onClick={undoMove} disabled={outcome.over || history.length === 0}>
              <RotateCcw size={16} /> Undo
            </button>
            <button type="button" className="btn" onClick={() => setOrientation((value) => (value === 'white' ? 'black' : 'white'))}>
              <FlipVertical2 size={16} /> Flip
            </button>
            <button type="button" className="btn" onClick={showHint} disabled={outcome.over}>
              <Lightbulb size={16} /> Hint
            </button>
            <button type="button" className="btn" onClick={handleDrawOffer} disabled={outcome.over || (mode === 'ai' && history.length < 1)}>
              <Handshake size={16} /> Draw
            </button>
            <button type="button" className="btn danger" onClick={handleResign} disabled={outcome.over}>
              <Flag size={16} /> Resign
            </button>
          </div>

          {outcome.over && (
            <div className="result-banner">
              <div>
                <strong>{outcome.title}</strong>
                <small>{mode === 'ai' ? `vs Stockfish · ${level.label}` : 'Pass and play'}</small>
              </div>
              {!dismissed && (
                <button type="button" className="btn small" onClick={() => setDismissed(true)}>
                  <Eye size={15} /> Hide
                </button>
              )}
            </div>
          )}
        </section>

        <aside className="side-column">
          <div className="panel">
            <div className="panel-header">
              <Target size={16} />
              <h2>New Game</h2>
            </div>
            <div className="panel-body stack">
              <div>
                <span className="section-label">Mode</span>
                <div className="mode-grid">
                  <button
                    type="button"
                    className={`mode-card ${mode === 'ai' ? 'active' : ''}`}
                    onClick={() => startNewGame({ mode: 'ai' })}
                  >
                    <Cpu size={20} />
                    <span>vs Computer</span>
                  </button>
                  <button
                    type="button"
                    className={`mode-card ${mode === 'local' ? 'active' : ''}`}
                    onClick={() => startNewGame({ mode: 'local' })}
                  >
                    <Users size={20} />
                    <span>Pass & Play</span>
                  </button>
                </div>
              </div>

              {mode === 'ai' && (
                <>
                  <div>
                    <span className="section-label">Play as</span>
                    <div className="segmented">
                      {(['white', 'black', 'random'] as SideChoice[]).map((side) => (
                        <button
                          key={side}
                          type="button"
                          className={sideChoice === side ? 'active' : ''}
                          onClick={() => {
                            setSideChoice(side)
                            startNewGame({ side })
                          }}
                        >
                          {side[0].toUpperCase() + side.slice(1)}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <div className="label-row">
                      <span className="section-label">Computer strength</span>
                      <strong>
                        {level.label} <span className="muted">~{level.elo}</span>
                      </strong>
                    </div>
                    <input
                      type="range"
                      className="range"
                      min={0}
                      max={LEVELS.length - 1}
                      step={1}
                      value={LEVELS.findIndex((item) => item.id === levelId)}
                      onChange={(event) => setLevelId(LEVELS[Number(event.target.value)].id)}
                    />
                    <div className="range-ticks">
                      <span>Beginner</span>
                      <span>Master</span>
                    </div>
                  </div>
                </>
              )}

              <div>
                <span className="section-label">Time control</span>
                <div className="tc-grid">
                  {TIME_CONTROLS.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className={`tc-chip ${tcId === item.id ? 'active' : ''}`}
                      onClick={() => startNewGame({ tc: item.id })}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>

              <button type="button" className="btn primary full" onClick={() => startNewGame()}>
                <Plus size={17} /> Start new game
              </button>
            </div>
          </div>

          <div className="panel moves-panel">
            <div className="panel-header between">
              <div className="panel-title">
                <Clipboard size={16} />
                <h2>Moves</h2>
              </div>
              <button type="button" className="btn tiny" onClick={copyPgn} disabled={history.length === 0}>
                {copied ? 'Copied' : 'Copy PGN'}
              </button>
            </div>
            <MoveList moves={sanMoves} annotations={undefined} />
            {lines[0] && (
              <div className="pv-line">
                <small>
                  Engine line · depth {lines[0].depth} · {evalLine ? `${evalLine.score >= 0 ? '+' : ''}${(evalLine.score / 100).toFixed(1)}` : ''}
                </small>
                <span>{lines[0].pv.slice(0, 10).join(' ')}</span>
              </div>
            )}
          </div>
        </aside>
      </div>

      {outcome.over && !dismissed && (
        <div className="modal-backdrop">
          <div className="modal gameover-modal">
            <div className={`result-mark ${outcome.winner === null ? 'draw' : ''}`}>♚</div>
            <h2>{outcome.title}</h2>
            <p>
              {mode === 'ai'
                ? outcome.winner === playerSide
                  ? 'Well played!'
                  : outcome.winner === null
                    ? 'An even battle.'
                    : 'Better luck next time.'
                : 'Thanks for playing.'}
            </p>
            <button type="button" className="btn primary full" onClick={() => startNewGame()}>
              Play again
            </button>
            <button
              type="button"
              className="btn full"
              onClick={() => {
                const pgn = gameRef.current.pgn()
                setDismissed(true)
                openReview(pgn)
              }}
            >
              Review game
            </button>
            <button type="button" className="btn ghost full" onClick={() => setDismissed(true)}>
              Close
            </button>
          </div>
        </div>
      )}

      {toast && <div className="toast">{toast}</div>}
    </div>
  )
}
