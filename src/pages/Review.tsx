import { useEffect, useMemo, useRef, useState } from 'react'
import { Chess, type Color } from 'chess.js'
import {
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  Clipboard,
  FlipVertical2,
  Microscope,
  Play,
  Square as StopIcon,
  Upload,
} from 'lucide-react'
import Board, { type BoardArrow } from '../components/Board'
import { EvalBar, EngineBadge, MoveList } from '../components/ui'
import { useApp } from '../AppContext'
import { evalText, lineScore, useEngine, type EngineLine } from '../lib/engine'
import {
  CLASSIFICATION_META,
  classifyMove,
  colorName,
  moveAccuracy,
  moveToUci,
  parsePgnToGame,
  parseUci,
  pvToSan,
  winProbability,
  type Classification,
} from '../lib/chessUtils'
import { loadLastPgn } from '../lib/storage'

type MoveReview = {
  ply: number
  san: string
  color: Color
  classification: Classification
  accuracy: number
  bestUci: string | null
  bestSan: string
  wasBest: boolean
  cpBefore: number
  cpAfter: number
}

type ReviewSummary = {
  whiteAccuracy: number
  blackAccuracy: number
  whiteCounts: Record<Classification, number>
  blackCounts: Record<Classification, number>
}

type Phase = 'idle' | 'running' | 'done' | 'cancelled' | 'error'

const CLASS_ORDER: Classification[] = ['best', 'excellent', 'good', 'inaccuracy', 'mistake', 'blunder']
const EMPTY_COUNTS = (): Record<Classification, number> => ({
  best: 0,
  excellent: 0,
  good: 0,
  inaccuracy: 0,
  mistake: 0,
  blunder: 0,
})

const DEPTH_OPTIONS = [
  { id: 'fast', label: 'Fast', movetime: 120 },
  { id: 'balanced', label: 'Balanced', movetime: 250 },
  { id: 'deep', label: 'Deep', movetime: 500 },
] as const

function terminalInfo(fen: string): { over: boolean; score: number; mate: number | null } {
  try {
    const game = new Chess(fen)
    if (game.isCheckmate()) {
      // side to move is checkmated
      const whiteWins = game.turn() === 'b'
      return { over: true, score: whiteWins ? 10000 : -10000, mate: whiteWins ? 1 : -1 }
    }
    if (game.isStalemate() || game.isInsufficientMaterial() || game.isDraw()) {
      return { over: true, score: 0, mate: null }
    }
  } catch {
    // ignore
  }
  return { over: false, score: 0, mate: null }
}

function positionScore(fen: string, line: EngineLine | undefined): number {
  const terminal = terminalInfo(fen)
  if (terminal.over) return terminal.score
  return lineScore(line)
}

function displayLine(fen: string, line: EngineLine | undefined): EngineLine | undefined {
  if (line) return line
  const terminal = terminalInfo(fen)
  if (!terminal.over) return undefined
  return { multipv: 1, depth: 0, score: terminal.score, mate: terminal.mate, pv: [], nodes: 0 }
}

export default function Review() {
  const { settings, reviewPgn, openReview } = useApp()
  const { engineRef, ready } = useEngine()

  const [pgnInput, setPgnInput] = useState(() => reviewPgn || loadLastPgn())
  const [phase, setPhase] = useState<Phase>('idle')
  const [error, setError] = useState('')
  const [depthId, setDepthId] = useState<(typeof DEPTH_OPTIONS)[number]['id']>('balanced')
  const [progress, setProgress] = useState({ done: 0, total: 0 })

  const [fens, setFens] = useState<string[]>([])
  const [sanMoves, setSanMoves] = useState<string[]>([])
  const [moveSquares, setMoveSquares] = useState<{ from: string; to: string }[]>([])
  const [evalLines, setEvalLines] = useState<(EngineLine | undefined)[]>([])
  const [bestMoves, setBestMoves] = useState<(string | null)[]>([])
  const [reviews, setReviews] = useState<MoveReview[]>([])
  const [summary, setSummary] = useState<ReviewSummary | null>(null)
  const [viewPly, setViewPly] = useState(0)
  const [orientation, setOrientation] = useState<'white' | 'black'>('white')
  const [copied, setCopied] = useState(false)

  const runIdRef = useRef(0)
  const currentJobRef = useRef<{ stop: () => void } | null>(null)
  const activePgnRef = useRef('')

  useEffect(() => {
    return () => {
      runIdRef.current += 1
      currentJobRef.current?.stop()
    }
  }, [])

  useEffect(() => {
    if (reviewPgn) setPgnInput(reviewPgn)
  }, [reviewPgn])

  const depthOption = DEPTH_OPTIONS.find((item) => item.id === depthId) ?? DEPTH_OPTIONS[1]

  async function runReview() {
    const rawPgn = pgnInput.trim()
    if (!rawPgn) {
      setError('Paste a PGN first, or play a game and choose “Review game”.')
      return
    }
    const engine = engineRef.current
    if (!engine) {
      setError('Engine is still loading — try again in a moment.')
      return
    }

    let parsed: Chess
    try {
      parsed = parsePgnToGame(rawPgn)
    } catch (parseError) {
      setPhase('error')
      setError(parseError instanceof Error ? parseError.message : 'That PGN could not be read.')
      return
    }

    const history = parsed.history({ verbose: true })
    if (history.length === 0) {
      setPhase('error')
      setError('That PGN has no moves in it.')
      return
    }

    const replay = new Chess()
    const nextFens = [replay.fen()]
    for (const move of history) {
      replay.move({ from: move.from, to: move.to, promotion: move.promotion })
      nextFens.push(replay.fen())
    }
    const nextSans = history.map((move) => move.san)
    activePgnRef.current = rawPgn

    const runId = ++runIdRef.current
    let cancelled = false
    setPhase('running')
    setError('')
    setFens(nextFens)
    setSanMoves(nextSans)
    setMoveSquares(history.map((move) => ({ from: move.from, to: move.to })))
    setEvalLines(new Array(nextFens.length).fill(undefined))
    setBestMoves([])
    setReviews([])
    setSummary(null)
    setViewPly(0)
    setProgress({ done: 0, total: nextFens.length })

    try {
      await engine.init()
    } catch {
      if (runId === runIdRef.current) {
        setPhase('error')
        setError('Stockfish failed to start.')
      }
      return
    }

    const collectedLines: (EngineLine | undefined)[] = new Array(nextFens.length).fill(undefined)
    const collectedBest: (string | null)[] = new Array(nextFens.length).fill(null)

    for (let i = 0; i < nextFens.length; i += 1) {
      if (runId !== runIdRef.current || cancelled) break
      const job = engine.analyze(nextFens[i], { movetime: depthOption.movetime, multipv: 1, limitStrength: false })
      currentJobRef.current = job
      const result = await job.promise
      currentJobRef.current = null
      if (runId !== runIdRef.current || cancelled) break
      collectedLines[i] = result.lines[0]
      collectedBest[i] = result.bestMove
      setProgress({ done: i + 1, total: nextFens.length })
      setEvalLines((prev) => {
        const next = prev.slice()
        next[i] = result.lines[0]
        return next
      })
    }

    if (runId !== runIdRef.current || cancelled) return

    const nextReviews: MoveReview[] = []
    const whiteCounts = EMPTY_COUNTS()
    const blackCounts = EMPTY_COUNTS()
    let whiteAccSum = 0
    let blackAccSum = 0
    let whiteMoves = 0
    let blackMoves = 0

    for (let i = 0; i < history.length; i += 1) {
      const move = history[i]
      const color: Color = i % 2 === 0 ? 'w' : 'b'
      const before = positionScore(nextFens[i], collectedLines[i])
      const after = positionScore(nextFens[i + 1], collectedLines[i + 1])
      const playedUci = moveToUci(move)
      const bestUci = collectedBest[i]
      const wasBest = Boolean(bestUci && bestUci === playedUci)
      const classification = classifyMove(before, after, color, wasBest)
      const accuracy = moveAccuracy(before, after, color)
      const bestSan = bestUci ? pvToSan(nextFens[i], [bestUci], 1)[0] ?? bestUci : '—'

      nextReviews.push({
        ply: i + 1,
        san: move.san,
        color,
        classification,
        accuracy,
        bestUci,
        bestSan,
        wasBest,
        cpBefore: before,
        cpAfter: after,
      })

      if (color === 'w') {
        whiteCounts[classification] += 1
        whiteAccSum += accuracy
        whiteMoves += 1
      } else {
        blackCounts[classification] += 1
        blackAccSum += accuracy
        blackMoves += 1
      }
    }

    setBestMoves(collectedBest)
    setEvalLines(collectedLines)
    setReviews(nextReviews)
    setSummary({
      whiteAccuracy: whiteMoves ? whiteAccSum / whiteMoves : 0,
      blackAccuracy: blackMoves ? blackAccSum / blackMoves : 0,
      whiteCounts,
      blackCounts,
    })
    setPhase('done')
  }

  function stopReview() {
    runIdRef.current += 1
    currentJobRef.current?.stop()
    currentJobRef.current = null
    setPhase('cancelled')
  }

  async function copyPgn() {
    try {
      await navigator.clipboard.writeText(activePgnRef.current || pgnInput)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    } catch {
      // ignore
    }
  }

  const totalMoves = sanMoves.length
  const viewFen = fens[viewPly]
  const currentLine = viewFen ? displayLine(viewFen, evalLines[viewPly]) : undefined
  const currentReview = viewPly > 0 ? reviews[viewPly - 1] : undefined

  const annotations = useMemo<(Classification | null)[]>(
    () => reviews.map((review) => review.classification),
    [reviews],
  )

  const arrows: BoardArrow[] = []
  if (settings.engineArrows && phase === 'done' && viewPly < totalMoves) {
    const best = bestMoves[viewPly]
    const parsed = best ? parseUci(best) : null
    if (parsed) arrows.push({ from: parsed.from, to: parsed.to, color: '#2f8ce8' })
  }

  const lastMove = viewPly > 0 ? moveSquares[viewPly - 1] ?? null : null

  return (
    <div className="page review-page">
      <div className="page-heading">
        <div>
          <h1>Game Review</h1>
          <p>Stockfish checks every move, grades it and shows you where the game turned.</p>
        </div>
        <EngineBadge ready={ready} depth={currentLine?.depth} extra={currentLine ? evalText(currentLine) : undefined} />
      </div>

      <div className="review-layout">
        <section className="board-column">
          {viewFen ? (
            <>
              <div className="board-with-eval">
                <EvalBar line={currentLine} orientation={orientation} />
                <Board
                  key={viewFen + orientation}
                  fen={viewFen}
                  orientation={orientation}
                  movableColor={null}
                  lastMove={lastMove}
                  arrows={arrows}
                  theme={settings.boardTheme}
                  showCoordinates={settings.showCoordinates}
                  showLegalMoves={false}
                  animation={settings.animation}
                />
              </div>

              <div className="game-action-row">
                <button type="button" className="btn" onClick={() => setViewPly(0)} disabled={viewPly === 0} title="Start">
                  <ChevronFirst size={16} />
                </button>
                <button type="button" className="btn" onClick={() => setViewPly((ply) => Math.max(0, ply - 1))} disabled={viewPly === 0} title="Previous">
                  <ChevronLeft size={16} />
                </button>
                <button type="button" className="btn" onClick={() => setViewPly((ply) => Math.min(totalMoves, ply + 1))} disabled={viewPly >= totalMoves} title="Next">
                  <ChevronRight size={16} />
                </button>
                <button type="button" className="btn" onClick={() => setViewPly(totalMoves)} disabled={viewPly >= totalMoves} title="End">
                  <ChevronLast size={16} />
                </button>
                <button type="button" className="btn" onClick={() => setOrientation((value) => (value === 'white' ? 'black' : 'white'))} title="Flip board">
                  <FlipVertical2 size={16} />
                </button>
              </div>

              {phase === 'done' && currentReview && (
                <div className={`review-move-card class-${currentReview.classification}`}>
                  <div className="review-move-main">
                    <span className="review-badge" style={{ background: CLASSIFICATION_META[currentReview.classification].color }}>
                      {CLASSIFICATION_META[currentReview.classification].symbol}
                    </span>
                    <div>
                      <strong>
                        {currentReview.ply}. {currentReview.san} · {CLASSIFICATION_META[currentReview.classification].label}
                      </strong>
                      <small>
                        {colorName(currentReview.color)} move · {currentReview.accuracy.toFixed(0)}% accuracy
                        {!currentReview.wasBest && currentReview.bestSan !== '—' ? ` · Best was ${currentReview.bestSan}` : ''}
                      </small>
                    </div>
                  </div>
                  <div className="review-eval-move">
                    <span>{winProbability(currentReview.cpBefore).toFixed(0)}%</span>
                    <ChevronRight size={14} />
                    <span>{winProbability(currentReview.cpAfter).toFixed(0)}%</span>
                    <small>win chance for {colorName(currentReview.color)}</small>
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="review-empty-card">
              <Microscope size={36} />
              <h2>Review one of your games</h2>
              <p>
                Play a game first, or paste a PGN on the right. The engine will grade every move as Best, Excellent, Good,
                Inaccuracy, Mistake or Blunder and calculate accuracy for both sides.
              </p>
              <div className="review-empty-actions">
                <button type="button" className="btn" onClick={() => openReview(loadLastPgn())} disabled={!loadLastPgn()}>
                  <Upload size={16} /> Use my last game
                </button>
              </div>
            </div>
          )}
        </section>

        <aside className="side-column">
          <div className="panel">
            <div className="panel-header between">
              <div className="panel-title">
                <Microscope size={16} />
                <h2>Analyze game</h2>
              </div>
              <button type="button" className="btn tiny" onClick={copyPgn} disabled={!pgnInput.trim()}>
                <Clipboard size={13} /> {copied ? 'Copied' : 'Copy PGN'}
              </button>
            </div>
            <div className="panel-body stack">
              <textarea
                className="textarea"
                rows={5}
                placeholder="Paste a PGN here (e.g. 1. e4 e5 2. Nf3 Nc6 3. Bb5 …)"
                value={pgnInput}
                onChange={(event) => setPgnInput(event.target.value)}
                disabled={phase === 'running'}
              />
              <div>
                <span className="section-label">Analysis depth</span>
                <div className="segmented">
                  {DEPTH_OPTIONS.map((option) => (
                    <button
                      key={option.id}
                      type="button"
                      className={depthId === option.id ? 'active' : ''}
                      onClick={() => setDepthId(option.id)}
                      disabled={phase === 'running'}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>
              {error && <div className="form-error">{error}</div>}
              {phase === 'running' ? (
                <div className="review-progress">
                  <div className="progress-label">
                    <span>Analyzing position {progress.done} of {progress.total}…</span>
                    <strong>{progress.total ? Math.round((progress.done / progress.total) * 100) : 0}%</strong>
                  </div>
                  <div className="progress-track">
                    <div className="progress-fill" style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%` }} />
                  </div>
                  <button type="button" className="btn full" onClick={stopReview}>
                    <StopIcon size={15} /> Stop analysis
                  </button>
                </div>
              ) : (
                <button type="button" className="btn primary full" onClick={() => void runReview()} disabled={!ready && !engineRef.current}>
                  <Play size={16} /> {phase === 'done' || phase === 'cancelled' ? 'Analyze again' : 'Start game review'}
                </button>
              )}
              {phase === 'cancelled' && <div className="muted small">Analysis stopped. Start again whenever you like.</div>}
            </div>
          </div>

          {summary && (
            <div className="panel">
              <div className="panel-header">
                <div className="panel-title">
                  <Microscope size={16} />
                  <h2>Review summary</h2>
                </div>
              </div>
              <div className="panel-body stack">
                <div className="accuracy-row">
                  {(['w', 'b'] as Color[]).map((color) => {
                    const accuracy = color === 'w' ? summary.whiteAccuracy : summary.blackAccuracy
                    const counts = color === 'w' ? summary.whiteCounts : summary.blackCounts
                    return (
                      <div className="accuracy-card" key={color}>
                        <div className="accuracy-head">
                          <span className={`dot ${color}`} />
                          <strong>{colorName(color)}</strong>
                          <span className="accuracy-value">{accuracy.toFixed(1)}%</span>
                        </div>
                        <div className="accuracy-track">
                          <div className="accuracy-fill" style={{ width: `${Math.min(100, accuracy)}%` }} />
                        </div>
                        <div className="counts-list">
                          {CLASS_ORDER.map((classification) => (
                            <div className="count-row" key={classification}>
                              <span className="count-label">
                                <i style={{ background: CLASSIFICATION_META[classification].color }}>
                                  {CLASSIFICATION_META[classification].symbol}
                                </i>
                                {CLASSIFICATION_META[classification].label}
                              </span>
                              <strong>{counts[classification]}</strong>
                            </div>
                          ))}
                        </div>
                      </div>
                    )
                  })}
                </div>
                <div className="muted tiny-left">Accuracy is calculated from the engine's evaluation swing on every move.</div>
              </div>
            </div>
          )}

          {sanMoves.length > 0 && (
            <div className="panel moves-panel">
              <div className="panel-header">
                <div className="panel-title">
                  <ChevronRight size={16} />
                  <h2>Moves{phase === 'done' ? ' & grades' : ''}</h2>
                </div>
              </div>
              <MoveList moves={sanMoves} viewPly={viewPly} onSelectPly={setViewPly} annotations={annotations} />
            </div>
          )}
        </aside>
      </div>
    </div>
  )
}
