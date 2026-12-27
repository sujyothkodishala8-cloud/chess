import { useCallback, useEffect, useRef, useState } from 'react'
import { Chess, type Color, type PieceSymbol, type Square } from 'chess.js'
import { CalendarDays, Eye, Flame, Lightbulb, Puzzle as PuzzleIcon, RefreshCw, Shuffle, Star, Target, Trophy } from 'lucide-react'
import Board from '../components/Board'
import { useApp } from '../AppContext'
import { colorName, parseUci, pvToSan } from '../lib/chessUtils'
import { getDailyPuzzle, getNextPuzzle, type LichessPuzzle } from '../lib/lichess'
import { playMoveSound, playSound } from '../lib/sounds'

type PuzzleStatus = 'solving' | 'waiting' | 'solved' | 'revealed'

type ParsedPuzzle = { startFen: string; color: Color }

function parsePuzzle(data: LichessPuzzle): ParsedPuzzle {
  const game = new Chess()
  game.loadPgn(data.game.pgn)
  const moves = game.history({ verbose: true })
  const start = new Chess()
  for (let i = 0; i < data.puzzle.initialPly && i < moves.length; i += 1) {
    const move = moves[i]
    start.move({ from: move.from, to: move.to, promotion: move.promotion })
  }
  return { startFen: start.fen(), color: start.turn() }
}

function prettyTheme(theme: string): string {
  const spaced = theme.replace(/([A-Z])/g, ' $1').replace(/([a-z])(\d)/g, '$1 $2')
  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}

export default function Puzzles() {
  const { settings, stats, recordPuzzleResult } = useApp()
  const [puzzle, setPuzzle] = useState<LichessPuzzle | null>(null)
  const [fen, setFen] = useState('')
  const [playerColor, setPlayerColor] = useState<Color>('w')
  const [step, setStep] = useState(0)
  const [status, setStatus] = useState<PuzzleStatus>('solving')
  const [feedback, setFeedback] = useState<'none' | 'good' | 'bad'>('none')
  const [message, setMessage] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [lastMove, setLastMove] = useState<{ from: string; to: string } | null>(null)
  const [solvedRating, setSolvedRating] = useState<number | null>(null)
  const [hintSquare, setHintSquare] = useState('')

  const prefetchRef = useRef<LichessPuzzle | null>(null)
  const prefetchingRef = useRef(false)
  const replyTimerRef = useRef<number | null>(null)
  const solvedRecordedRef = useRef(false)

  const clearReplyTimer = () => {
    if (replyTimerRef.current) {
      window.clearTimeout(replyTimerRef.current)
      replyTimerRef.current = null
    }
  }

  const prefetchNext = useCallback(() => {
    if (prefetchRef.current || prefetchingRef.current) return
    prefetchingRef.current = true
    getNextPuzzle()
      .then((data) => {
        prefetchRef.current = data
      })
      .catch(() => {
        // silently ignore, the explicit request will surface errors
      })
      .finally(() => {
        prefetchingRef.current = false
      })
  }, [])

  const applyPuzzle = useCallback((data: LichessPuzzle) => {
    clearReplyTimer()
    try {
      const parsed = parsePuzzle(data)
      setPuzzle(data)
      setFen(parsed.startFen)
      setPlayerColor(parsed.color)
      setStep(0)
      setStatus('solving')
      setFeedback('none')
      setLastMove(null)
      setSolvedRating(null)
      setHintSquare('')
      setMessage(`${colorName(parsed.color)} to move — find the best move.`)
      setError('')
      solvedRecordedRef.current = false
    } catch {
      setError('Could not read that puzzle. Try another one.')
    }
  }, [])

  const loadDaily = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const data = await getDailyPuzzle()
      applyPuzzle(data)
    } catch {
      setError('Could not load the daily puzzle. Check your connection and try again.')
    } finally {
      setLoading(false)
    }
  }, [applyPuzzle])

  const loadNext = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const data = prefetchRef.current ?? (await getNextPuzzle())
      prefetchRef.current = null
      applyPuzzle(data)
      prefetchNext()
    } catch {
      setError('Could not load a new puzzle. Check your connection and try again.')
    } finally {
      setLoading(false)
    }
  }, [applyPuzzle, prefetchNext])

  useEffect(() => {
    void loadDaily()
    return () => {
      clearReplyTimer()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const applyUciToFen = (sourceFen: string, uci: string) => {
    const parsed = parseUci(uci)
    if (!parsed) return null
    const game = new Chess(sourceFen)
    try {
      const move = game.move({ from: parsed.from, to: parsed.to, promotion: parsed.promotion })
      return { fen: game.fen(), move }
    } catch {
      return null
    }
  }

  const handleBoardMove = (move: { from: Square; to: Square; promotion?: PieceSymbol }) => {
    if (!puzzle || status !== 'solving') return
    const solution = puzzle.puzzle.solution
    const uci = `${move.from}${move.to}${move.promotion ?? ''}`
    const expected = solution[step]

    if (uci !== expected) {
      setFeedback('bad')
      setMessage('Not quite — that is not the best move. Try again.')
      if (settings.sound) playSound('illegal')
      return
    }

    const played = applyUciToFen(fen, uci)
    if (!played) return
    setFen(played.fen)
    setLastMove({ from: move.from, to: move.to })
    setHintSquare('')
    if (settings.sound) playMoveSound(played.move, true)

    const nextStep = step + 1
    setStep(nextStep)
    setFeedback('good')

    if (nextStep >= solution.length) {
      setStatus('solved')
      setMessage(`Puzzle solved! That was a ${puzzle.puzzle.rating} rated tactic.`)
      setSolvedRating(puzzle.puzzle.rating)
      if (!solvedRecordedRef.current) {
        solvedRecordedRef.current = true
        recordPuzzleResult(true)
        if (settings.sound) playSound('win')
      }
      return
    }

    // The opponent's forced reply is played automatically
    setStatus('waiting')
    setMessage('Correct! Keep going…')
    const reply = solution[nextStep]
    replyTimerRef.current = window.setTimeout(() => {
      const replied = applyUciToFen(played.fen, reply)
      if (!replied) {
        setStatus('solving')
        return
      }
      setFen(replied.fen)
      setLastMove({ from: reply.slice(0, 2), to: reply.slice(2, 4) })
      if (settings.sound) playMoveSound(replied.move, true)
      setStep(nextStep + 1)
      setStatus('solving')
      setFeedback('none')
      setMessage('Your move — find the continuation.')
    }, 600)
  }

  const revealSolution = () => {
    if (!puzzle || status === 'solved' || status === 'revealed') return
    clearReplyTimer()
    const remaining = puzzle.puzzle.solution.slice(step)
    const sans = pvToSan(fen, remaining, remaining.length)
    let currentFen = fen
    let last: { from: string; to: string } | null = lastMove
    for (const uci of remaining) {
      const next = applyUciToFen(currentFen, uci)
      if (!next) break
      currentFen = next.fen
      last = { from: uci.slice(0, 2), to: uci.slice(2, 4) }
    }
    setFen(currentFen)
    setLastMove(last)
    setStep(puzzle.puzzle.solution.length)
    setStatus('revealed')
    setFeedback('bad')
    setMessage(`Solution: ${sans.join(' ')}`)
    if (!solvedRecordedRef.current) {
      solvedRecordedRef.current = true
      recordPuzzleResult(false)
    }
  }

  const showHint = () => {
    if (!puzzle || status !== 'solving') return
    const expected = puzzle.puzzle.solution[step]
    if (!expected) return
    setHintSquare(expected.slice(0, 2))
    setMessage(`Hint: look at the piece on ${expected.slice(0, 2)}.`)
  }

  const solution = puzzle?.puzzle.solution ?? []
  const userMoves = Math.ceil(solution.length / 2)
  const currentUserMove = Math.min(userMoves, Math.floor(step / 2) + 1)
  const movableColor: Color | null = status === 'solving' ? playerColor : null
  const orientation = playerColor === 'w' ? 'white' : 'black'

  return (
    <div className="page puzzles-page">
      <div className="page-heading">
        <div>
          <h1>Puzzles</h1>
          <p>Tactics from real Lichess games. Find the winning move — the opponent replies automatically.</p>
        </div>
        <div className="lchess-row">
          <button type="button" className="btn" onClick={() => void loadDaily()} disabled={loading}>
            <CalendarDays size={16} /> Daily puzzle
          </button>
          <button type="button" className="btn primary" onClick={() => void loadNext()} disabled={loading}>
            {loading ? <RefreshCw size={16} className="spin" /> : <Shuffle size={16} />} New puzzle
          </button>
        </div>
      </div>

      <div className="puzzle-layout">
        <section className="board-column">
          <div className="board-with-eval">
            {puzzle && (
              <Board
                key={puzzle.puzzle.id + ':' + fen}
                fen={fen}
                orientation={orientation}
                onMove={handleBoardMove}
                movableColor={movableColor}
                lastMove={lastMove}
                theme={settings.boardTheme}
                showCoordinates={settings.showCoordinates}
                showLegalMoves={settings.showLegalMoves}
                animation={settings.animation}
              />
            )}
            {!puzzle && (
              <div className="board-placeholder">
                {loading ? 'Fetching a tactical puzzle…' : error || 'No puzzle loaded'}
              </div>
            )}
          </div>

          {puzzle && (
            <div className={`puzzle-feedback ${feedback}`}>
              <div>
                <strong>{message}</strong>
                <small>
                  {status === 'solved'
                    ? 'Great calculation!'
                    : status === 'revealed'
                      ? 'Try the next one on your own.'
                      : `${colorName(playerColor)} to play · move ${currentUserMove} of ${userMoves}`}
                </small>
              </div>
              {status === 'solved' && (
                <button type="button" className="btn primary" onClick={() => void loadNext()}>
                  Next puzzle <Shuffle size={15} />
                </button>
              )}
              {status === 'revealed' && (
                <button type="button" className="btn" onClick={() => void loadNext()}>
                  Try another <Shuffle size={15} />
                </button>
              )}
            </div>
          )}

          {puzzle && status === 'solving' && (
            <div className="game-action-row">
              <button type="button" className="btn" onClick={showHint}>
                <Lightbulb size={16} /> Hint
              </button>
              <button type="button" className="btn" onClick={revealSolution}>
                <Eye size={16} /> Show solution
              </button>
              <button type="button" className="btn" onClick={() => void loadNext()} disabled={loading}>
                <Shuffle size={16} /> Skip puzzle
              </button>
            </div>
          )}

          {error && <div className="form-error">{error}</div>}
        </section>

        <aside className="side-column">
          <div className="panel">
            <div className="panel-header">
              <div className="panel-title">
                <PuzzleIcon size={16} />
                <h2>Puzzle details</h2>
              </div>
            </div>
            <div className="panel-body stack">
              {puzzle ? (
                <>
                  <div className="detail-grid">
                    <div>
                      <small>Rating</small>
                      <strong><Star size={14} /> {puzzle.puzzle.rating}</strong>
                    </div>
                    <div>
                      <small>Plays</small>
                      <strong>{puzzle.puzzle.plays.toLocaleString()}</strong>
                    </div>
                    <div>
                      <small>To move</small>
                      <strong>{colorName(playerColor)}</strong>
                    </div>
                    <div>
                      <small>Moves</small>
                      <strong>{step}/{solution.length}</strong>
                    </div>
                  </div>
                  <div className="theme-list">
                    {puzzle.puzzle.themes.slice(0, 6).map((theme) => (
                      <span className="theme-chip" key={theme}>{prettyTheme(theme)}</span>
                    ))}
                  </div>
                  {hintSquare && status === 'solving' && (
                    <div className="hint-note"><Lightbulb size={14} /> Look for a move from <strong>{hintSquare}</strong></div>
                  )}
                  {solvedRating !== null && <div className="hint-note good"><Trophy size={14} /> Solved a {solvedRating} rated puzzle</div>}
                </>
              ) : (
                <div className="muted small">Loading puzzle details…</div>
              )}
            </div>
          </div>

          <div className="panel">
            <div className="panel-header">
              <div className="panel-title">
                <Target size={16} />
                <h2>Your tactics</h2>
              </div>
            </div>
            <div className="panel-body">
              <div className="stat-grid">
                <div className="stat-card">
                  <Flame size={18} />
                  <strong>{stats.puzzleStreak}</strong>
                  <small>Current streak</small>
                </div>
                <div className="stat-card">
                  <Trophy size={18} />
                  <strong>{stats.puzzleBestStreak}</strong>
                  <small>Best streak</small>
                </div>
                <div className="stat-card">
                  <PuzzleIcon size={18} />
                  <strong>{stats.puzzlesSolved}</strong>
                  <small>Puzzles solved</small>
                </div>
              </div>
            </div>
          </div>

          <div className="panel tips-panel">
            <div className="panel-header">
              <div className="panel-title">
                <Lightbulb size={16} />
                <h2>How puzzles work</h2>
              </div>
            </div>
            <div className="panel-body">
              <ul className="tips-list">
                <li>Play the move you think is best. If it is wrong you can try again.</li>
                <li>After a correct move, the opponent's reply is played automatically.</li>
                <li>Keep finding the best moves until the tactic is complete.</li>
                <li>Use the Hint button if you get stuck, or reveal the full solution.</li>
              </ul>
            </div>
          </div>
        </aside>
      </div>

      {loading && puzzle && <div className="toast">Loading puzzle…</div>}
    </div>
  )
}
