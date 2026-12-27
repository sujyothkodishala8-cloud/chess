import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Chess, type Color, type PieceSymbol, type Square } from 'chess.js'
import {
  Check,
  ExternalLink,
  Flag,
  Globe,
  Handshake,
  RefreshCw,
  Send,
  Swords,
  Timer,
  User,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react'
import Board from '../components/Board'
import { PlayerCard } from '../components/ui'
import { useApp } from '../AppContext'
import {
  abortGame,
  acceptChallenge,
  beginLichessLogin,
  cancelSeek,
  createChallenge,
  declineChallenge,
  getAccount,
  getLastLichessLoginError,
  isAuthRequiredError,
  logoutLichess,
  offerDraw,
  resignGame,
  seekGame,
  sendMove,
  STATIC_DEMO,
  streamEvents,
  streamGame,
  type LichessAccount,
  type LichessChallenge,
  type LichessEvent,
  type LichessFullGame,
  type LichessGameState,
  type LichessPlayer,
} from '../lib/lichess'
import { gameFromUciMoves, otherColor } from '../lib/chessUtils'
import { playMoveSound, playSound } from '../lib/sounds'
import { useLichessAuth } from '../hooks/useLichessAuth'

/*
 * The Lichess Board API (which powers online play here) only accepts rapid and slower
 * time controls for quick-pair seeks: 10+0 is the fastest allowed (bullet/blitz seeks are
 * rejected by Lichess with "400 Invalid time control").
 */
type SpeedId = '10+0' | '10+5' | '15+10' | '30+0' | '30+20' | '60+0'
const SPEEDS: { id: SpeedId; label: string; minutes: number; increment: number; group: string }[] = [
  { id: '10+0', label: '10 min', minutes: 10, increment: 0, group: 'Rapid' },
  { id: '10+5', label: '10 | 5', minutes: 10, increment: 5, group: 'Rapid' },
  { id: '15+10', label: '15 | 10', minutes: 15, increment: 10, group: 'Rapid' },
  { id: '30+0', label: '30 min', minutes: 30, increment: 0, group: 'Classical' },
  { id: '30+20', label: '30 | 20', minutes: 30, increment: 20, group: 'Classical' },
  { id: '60+0', label: '60 min', minutes: 60, increment: 0, group: 'Classical' },
]

type ActiveGame = {
  id: string
  color: 'white' | 'black'
  initialFen?: string
  white: LichessPlayer
  black: LichessPlayer
  speed?: string
  rated?: boolean
}

function statusResult(state: LichessGameState | null, myColor: 'white' | 'black' | null, whiteName: string, blackName: string) {
  if (!state) return null
  const status = state.status
  if (status === 'started' || status === 'created') return null
  const winnerName = state.winner === 'white' ? whiteName : state.winner === 'black' ? blackName : ''
  const meWon = Boolean(myColor && state.winner === myColor)
  let reason = ''
  if (status === 'mate') reason = 'by checkmate'
  else if (status === 'resign') reason = 'by resignation'
  else if (status === 'timeout' || status === 'outoftime') reason = 'on time'
  else if (status === 'stalemate') reason = 'by stalemate'
  else if (status === 'draw') reason = 'by agreement'
  else if (status === 'aborted') reason = 'aborted'
  else if (status === 'cheat') reason = 'due to unfair play'
  else reason = ''

  if (status === 'aborted') return { over: true, title: 'Game aborted', subtitle: 'No result', result: 'draw' as const }
  if (!state.winner) return { over: true, title: `Draw ${reason}`.trim(), subtitle: `${whiteName} vs ${blackName}`, result: 'draw' as const }
  return {
    over: true,
    title: meWon ? `You won ${reason}`.trim() : `You lost ${reason}`.trim(),
    subtitle: `${winnerName} won · ${whiteName} vs ${blackName}`,
    result: meWon ? ('win' as const) : ('loss' as const),
  }
}

export default function Online() {
  const { settings, openReview, recordGame } = useApp()
  const { hasAccess: lichessReady, version: authVersion } = useLichessAuth()
  const [account, setAccount] = useState<LichessAccount | null>(null)
  const [accountLoading, setAccountLoading] = useState(true)
  const [accountError, setAccountError] = useState('')
  const [eventsStatus, setEventsStatus] = useState<'idle' | 'connecting' | 'open' | 'error'>('connecting')
  const [eventsError, setEventsError] = useState('')
  // Re-read on every auth change (authVersion) so a failed OAuth login is shown.
  const loginError = authVersion >= 0 ? getLastLichessLoginError() : ''
  const [challenges, setChallenges] = useState<LichessChallenge[]>([])
  const [activeGame, setActiveGame] = useState<ActiveGame | null>(null)
  const [gameState, setGameState] = useState<LichessGameState | null>(null)
  const [gameError, setGameError] = useState('')
  const [gameConnecting, setGameConnecting] = useState(false)
  const [dismissed, setDismissed] = useState(false)
  const [toast, setToast] = useState('')
  const [seekStatus, setSeekStatus] = useState<'idle' | 'seeking'>('idle')
  const [seekError, setSeekError] = useState('')
  const [busyAction, setBusyAction] = useState('')
  const [movePending, setMovePending] = useState(false)
  const [now, setNow] = useState(Date.now())

  const [speedId, setSpeedId] = useState<SpeedId>('10+0')
  const [rated, setRated] = useState(false)
  const [colorChoice, setColorChoice] = useState<'random' | 'white' | 'black'>('random')
  const [friendName, setFriendName] = useState('')
  const [tab, setTab] = useState<'quick' | 'friend'>('quick')

  const accountRef = useRef<LichessAccount | null>(null)
  accountRef.current = account
  const activeGameRef = useRef<ActiveGame | null>(null)
  activeGameRef.current = activeGame
  const acceptedChallengeRef = useRef('')
  const toastTimerRef = useRef<number | null>(null)
  const lastSyncRef = useRef(Date.now())
  const recordedGameRef = useRef('')
  const settingsRef = useRef(settings)
  settingsRef.current = settings

  const showToast = useCallback((message: string) => {
    setToast(message)
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current)
    toastTimerRef.current = window.setTimeout(() => setToast(''), 2800)
  }, [])

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current)
    }
  }, [])

  /* ------------------------------ account ------------------------------ */
  useEffect(() => {
    if (!lichessReady) {
      setAccount(null)
      setAccountLoading(false)
      setAccountError('')
      return
    }
    let alive = true
    setAccountLoading(true)
    setAccountError('')
    getAccount()
      .then((data) => {
        if (!alive) return
        setAccount(data)
        setAccountError('')
      })
      .catch((error: unknown) => {
        if (!alive || isAuthRequiredError(error)) return
        setAccountError(
          STATIC_DEMO
            ? 'Could not load your Lichess profile. Check your internet connection and try again.'
            : 'Could not connect to Lichess. Make sure the app is running through the dev server with a valid token.',
        )
      })
      .finally(() => {
        if (alive) setAccountLoading(false)
      })
    return () => {
      alive = false
    }
  }, [lichessReady])

  /* ------------------------------ event stream ------------------------------ */
  useEffect(() => {
    if (!lichessReady) {
      setEventsStatus('idle')
      setEventsError('')
      setChallenges([])
      setActiveGame(null)
      setGameState(null)
      setSeekStatus('idle')
      return
    }
    const controller = new AbortController()
    let alive = true
    setEventsStatus('connecting')
    setEventsError('')

    const onEvent = (event: LichessEvent) => {
      if (!alive) return
      switch (event.type) {
        case 'challenge': {
          const challenge = (event as { challenge: LichessChallenge }).challenge
          if (!challenge) return
          setChallenges((prev) => (prev.some((item) => item.id === challenge.id) ? prev : [...prev, challenge]))
          break
        }
        case 'challengeCanceled':
        case 'challengeDeclined': {
          const challenge = (event as { challenge: LichessChallenge }).challenge
          if (!challenge) return
          setChallenges((prev) => prev.filter((item) => item.id !== challenge.id))
          break
        }
        case 'gameStart': {
          const game = (event as { game: { id: string; color?: 'white' | 'black'; speed?: string; rated?: boolean } }).game
          if (!game) return
          if (acceptedChallengeRef.current) {
            const acceptedId = acceptedChallengeRef.current
            acceptedChallengeRef.current = ''
            setChallenges((prev) => prev.filter((item) => item.id !== acceptedId))
          }
          if (activeGameRef.current) return
          setDismissed(false)
          setGameState(null)
          setGameError('')
          setMovePending(false)
          recordedGameRef.current = ''
          setActiveGame({
            id: game.id,
            color: game.color === 'black' ? 'black' : 'white',
            white: { name: game.color === 'white' ? accountRef.current?.username : undefined },
            black: { name: game.color === 'black' ? accountRef.current?.username : undefined },
            speed: game.speed,
            rated: game.rated,
          })
          setSeekStatus('idle')
          break
        }
        case 'gameFinish': {
          const game = (event as { game: { id: string } }).game
          if (!game) return
          setGameState((prev) => {
            if (!prev || prev.status === 'started' || prev.status === 'created') {
              return prev ? { ...prev, status: 'finished' } : prev
            }
            return prev
          })
          break
        }
        default:
          break
      }
    }

    streamEvents(onEvent, controller.signal, () => {
      if (alive) setEventsStatus('open')
    })
      .then(() => {
        if (alive) {
          setEventsStatus('error')
          setEventsError('The Lichess event stream closed. Refresh the page to reconnect.')
        }
      })
      .catch((error: unknown) => {
        if (!alive) return
        if ((error as Error)?.name === 'AbortError' || isAuthRequiredError(error)) return
        setEventsStatus('error')
        setEventsError(
          STATIC_DEMO
            ? 'Could not open the Lichess event stream. Check your internet connection, then try logging in again.'
            : 'Could not open the Lichess event stream. Check your token connection.',
        )
      })

    return () => {
      alive = false
      controller.abort()
    }
  }, [lichessReady])

  /* ------------------------------ active game stream ------------------------------ */
  const activeGameId = activeGame?.id ?? null
  useEffect(() => {
    if (!activeGameId) return
    const controller = new AbortController()
    let alive = true
    setGameConnecting(true)
    setGameError('')

    const onMessage = (message: LichessFullGame | LichessGameState) => {
      if (!alive) return
      if (message.type === 'gameFull') {
        const me = accountRef.current
        let myColor: 'white' | 'black' = activeGameRef.current?.color ?? 'white'
        if (me) {
          const whiteId = message.white.id?.toLowerCase()
          const blackId = message.black.id?.toLowerCase()
          const myId = me.id.toLowerCase()
          if (whiteId === myId) myColor = 'white'
          else if (blackId === myId) myColor = 'black'
        }
        setActiveGame((prev) =>
          prev && prev.id === activeGameId
            ? {
                ...prev,
                color: myColor,
                initialFen: message.initialFen,
                white: message.white,
                black: message.black,
                speed: prev.speed,
                rated: prev.rated,
              }
            : prev,
        )
        setGameState(message.state)
        setGameConnecting(false)
        lastSyncRef.current = Date.now()
      } else if (message.type === 'gameState') {
        setGameState(message)
        setGameConnecting(false)
        lastSyncRef.current = Date.now()
      }
    }

    streamGame(activeGameId, onMessage, controller.signal)
      .then(() => {
        if (alive) setGameConnecting(false)
      })
      .catch((error: unknown) => {
        if (!alive) return
        if ((error as Error)?.name === 'AbortError') return
        if (isAuthRequiredError(error)) {
          setGameError('Your Lichess login expired. Log in again to reconnect to the game.')
        } else {
          setGameError('Lost connection to the game stream. Try refreshing the page.')
        }
        setGameConnecting(false)
      })

    return () => {
      alive = false
      controller.abort()
    }
  }, [activeGameId])

  /* ------------------------------ derived game state ------------------------------ */
  const movesUci = useMemo(() => (gameState?.moves ? gameState.moves.split(' ').filter(Boolean) : []), [gameState?.moves])
  const myColor: 'white' | 'black' | null = activeGame?.color ?? null
  const myChar: Color | null = myColor === 'white' ? 'w' : myColor === 'black' ? 'b' : null
  const opponentChar: Color | null = myChar ? otherColor(myChar) : null

  const chessGame = useMemo(() => {
    try {
      return gameFromUciMoves(activeGame?.initialFen, movesUci)
    } catch {
      return new Chess()
    }
  }, [activeGame?.initialFen, movesUci])

  const sanMoves = useMemo(() => chessGame.history().map((san) => san), [chessGame])
  const lastUci = movesUci.at(-1)
  const lastMove = lastUci ? { from: lastUci.slice(0, 2), to: lastUci.slice(2, 4) } : null
  const live = gameState && (gameState.status === 'started' || gameState.status === 'created')
  const status = useMemo(() => {
    const whiteName = activeGame?.white?.name ?? (myColor === 'white' ? account?.username ?? 'White' : 'White')
    const blackName = activeGame?.black?.name ?? (myColor === 'black' ? account?.username ?? 'Black' : 'Black')
    return statusResult(gameState, myColor, whiteName, blackName)
  }, [gameState, myColor, activeGame?.white?.name, activeGame?.black?.name, account?.username])
  const gameOver = Boolean(status?.over)

  // live clocks (interpolated between stream updates)
  useEffect(() => {
    if (!live) return
    const id = window.setInterval(() => setNow(Date.now()), 200)
    return () => window.clearInterval(id)
  }, [live])

  useEffect(() => {
    if (!gameState) return
    lastSyncRef.current = Date.now()
  }, [gameState])

  const turnChar = chessGame.turn()
  const elapsed = live && gameState ? Math.max(0, now - lastSyncRef.current) : 0
  const clockWhite = gameState ? Math.max(0, gameState.wtime - (turnChar === 'w' ? elapsed : 0)) : 0
  const clockBlack = gameState ? Math.max(0, gameState.btime - (turnChar === 'b' ? elapsed : 0)) : 0

  // finalize / record once the game has ended
  useEffect(() => {
    if (!activeGame || !gameState || !status?.over) return
    const key = `${activeGame.id}:${gameState.status}`
    if (recordedGameRef.current === key) return
    recordedGameRef.current = key
    recordGame({
      pgn: chessGame.pgn(),
      result: status.result,
      resultText: status.title,
      opponent: myColor === 'white' ? activeGame.black.name ?? 'Lichess opponent' : activeGame.white.name ?? 'Lichess opponent',
      mode: 'ai',
    })
    if (settingsRef.current.sound) {
      if (status.result === 'win') playSound('win')
      else if (status.result === 'loss') playSound('lose')
      else playSound('draw')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeGame, gameState, status, chessGame])

  // play a sound when a new move arrives from the stream
  const prevMoveCountRef = useRef(0)
  useEffect(() => {
    const count = movesUci.length
    if (count > prevMoveCountRef.current && chessGame.history().length > 0) {
      const last = chessGame.history({ verbose: true }).at(-1)
      if (last) playMoveSound(last, settingsRef.current.sound)
    }
    prevMoveCountRef.current = count
  }, [movesUci, chessGame])

  /* ------------------------------ actions ------------------------------ */
  const speed = SPEEDS.find((item) => item.id === speedId) ?? SPEEDS[3]

  async function handleSeek() {
    setSeekError('')
    setBusyAction('seek')
    try {
      await seekGame({ rated, minutes: speed.minutes, increment: speed.increment, color: colorChoice })
      setSeekStatus('seeking')
      showToast('Searching for an opponent on Lichess…')
    } catch (error) {
      setSeekError(error instanceof Error ? error.message : 'Could not create a seek')
    } finally {
      setBusyAction('')
    }
  }

  async function handleCancelSeek() {
    setBusyAction('cancel-seek')
    try {
      await cancelSeek()
    } catch {
      // even if the request fails, stop showing the searching state
    } finally {
      setSeekStatus('idle')
      setBusyAction('')
      showToast('Search cancelled')
    }
  }

  async function handleChallengeFriend() {
    const username = friendName.trim()
    if (!username) {
      setSeekError('Enter a Lichess username')
      return
    }
    setSeekError('')
    setBusyAction('challenge')
    try {
      await createChallenge(username, { rated, minutes: speed.minutes, increment: speed.increment, color: colorChoice })
      showToast(`Challenge sent to ${username}`)
      setFriendName('')
    } catch (error) {
      setSeekError(error instanceof Error ? error.message : `Could not challenge ${username}`)
    } finally {
      setBusyAction('')
    }
  }

  async function handleAccept(challenge: LichessChallenge) {
    setBusyAction(`accept-${challenge.id}`)
    try {
      await acceptChallenge(challenge.id)
      acceptedChallengeRef.current = challenge.id
      setChallenges((prev) => prev.filter((item) => item.id !== challenge.id))
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not accept the challenge')
    } finally {
      setBusyAction('')
    }
  }

  async function handleDecline(challenge: LichessChallenge) {
    setBusyAction(`decline-${challenge.id}`)
    try {
      await declineChallenge(challenge.id)
      setChallenges((prev) => prev.filter((item) => item.id !== challenge.id))
    } catch {
      setChallenges((prev) => prev.filter((item) => item.id !== challenge.id))
    } finally {
      setBusyAction('')
    }
  }

  async function handleBoardMove(move: { from: Square; to: Square; promotion?: PieceSymbol }) {
    if (!activeGame || !gameState || !myChar || movePending) return
    if (gameState.status !== 'started' && gameState.status !== 'created') return
    if (turnChar !== myChar) return
    const uci = `${move.from}${move.to}${move.promotion ?? ''}`
    setMovePending(true)
    setGameError('')
    try {
      const response = await sendMove(activeGame.id, uci)
      if (!response.ok) setGameError(response.error ? `Move rejected: ${response.error}` : 'Move rejected by Lichess')
    } catch (error) {
      setGameError(error instanceof Error ? error.message : 'Could not send the move')
    } finally {
      setMovePending(false)
    }
  }

  async function handleResign() {
    if (!activeGame) return
    if (settings.confirmResign && !window.confirm('Resign this game?')) return
    setBusyAction('resign')
    try {
      await resignGame(activeGame.id)
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not resign')
    } finally {
      setBusyAction('')
    }
  }

  async function handleAbort() {
    if (!activeGame) return
    setBusyAction('abort')
    try {
      await abortGame(activeGame.id)
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not abort')
    } finally {
      setBusyAction('')
    }
  }

  async function handleDraw() {
    if (!activeGame) return
    setBusyAction('draw')
    try {
      await offerDraw(activeGame.id)
      showToast(opponentOfferedDraw ? 'Draw accepted' : 'Draw offered')
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not offer a draw')
    } finally {
      setBusyAction('')
    }
  }

  function leaveGame() {
    setActiveGame(null)
    setGameState(null)
    setGameError('')
    setMovePending(false)
    setDismissed(true)
  }

  function reviewCurrentGame() {
    if (!activeGame) return
    openReview(chessGame.pgn())
  }

  /* ------------------------------ rendering helpers ------------------------------ */
  const whiteName = activeGame?.white?.name ?? (myColor === 'white' ? account?.username ?? 'You' : 'White')
  const blackName = activeGame?.black?.name ?? (myColor === 'black' ? account?.username ?? 'You' : 'Black')
  const whiteRating = activeGame?.white?.rating
  const blackRating = activeGame?.black?.rating
  const orientation = myColor === 'black' ? 'black' : 'white'
  const bottomChar: Color = orientation === 'white' ? 'w' : 'b'
  const topChar = otherColor(bottomChar)

  const opponentOfferedDraw = Boolean(
    gameState && opponentChar && (opponentChar === 'w' ? gameState.wdraw : gameState.bdraw),
  )
  const iOfferedDraw = Boolean(gameState && myChar && (myChar === 'w' ? gameState.wdraw : gameState.bdraw))
  const canAbort = (gameState?.status === 'started' || gameState?.status === 'created') && movesUci.length < 2
  const canMove = Boolean(
    activeGame && gameState && myChar && (gameState.status === 'started' || gameState.status === 'created') && turnChar === myChar && !movePending && !gameOver,
  )

  const nameFor = (color: Color) => (color === 'w' ? whiteName : blackName)
  const ratingFor = (color: Color) => (color === 'w' ? whiteRating : blackRating)
  const clockFor = (color: Color) => (color === 'w' ? clockWhite : clockBlack)

  const perfKeys = ['bullet', 'blitz', 'rapid', 'classical'] as const
  const challengeTimeText = (challenge: LichessChallenge) => {
    if (challenge.timeControl?.show) return challenge.timeControl.show
    const limit = challenge.timeControl?.limit
    const increment = challenge.timeControl?.increment ?? 0
    if (limit === undefined) return challenge.speed ?? ''
    const minutes = Math.floor(limit / 60)
    const seconds = limit % 60
    return `${minutes}${seconds ? `:${String(seconds).padStart(2, '0')}` : ''} + ${increment}`
  }

  const waitingForAccount = accountLoading && !account

  return (
    <div className="page online-page">
      <div className="page-heading">
        <div>
          <h1>Play Online</h1>
          <p>Play real opponents on Lichess — get matched with a seek or challenge a friend.</p>
        </div>
        <div className={`connection-pill ${eventsStatus === 'open' ? 'good' : !lichessReady || eventsStatus === 'error' ? 'bad' : ''}`}>
          {eventsStatus === 'open' ? <Wifi size={15} /> : <WifiOff size={15} />}
          <span>
            {!lichessReady
              ? STATIC_DEMO
                ? 'Not logged in'
                : 'Lichess offline'
              : eventsStatus === 'open'
                ? 'Lichess connected'
                : eventsStatus === 'connecting'
                  ? 'Connecting to Lichess…'
                  : 'Lichess offline'}
          </span>
        </div>
      </div>

      {loginError && <div className="form-error">{loginError}</div>}
      {eventsStatus === 'error' && eventsError && <div className="form-error">{eventsError}</div>}

      <div className="online-layout">
        <section className="board-column">
          {activeGame ? (
            <>
              <PlayerCard
                name={nameFor(topChar)}
                subtitle={`${topChar === 'w' ? 'White' : 'Black'}${ratingFor(topChar) ? ` · ${ratingFor(topChar)}` : ''}${activeGame.rated ? ' · Rated' : ' · Casual'}`}
                avatar={(nameFor(topChar) || '?').slice(0, 1).toUpperCase()}
                clockMs={gameState ? clockFor(topChar) : null}
                active={Boolean(live && turnChar === topChar)}
                variant="opponent"
              />
              <div className="board-with-eval">
                <Board
                  fen={chessGame.fen()}
                  orientation={orientation}
                  onMove={handleBoardMove}
                  movableColor={canMove ? myChar : null}
                  lastMove={lastMove}
                  theme={settings.boardTheme}
                  showCoordinates={settings.showCoordinates}
                  showLegalMoves={settings.showLegalMoves}
                  animation={settings.animation}
                />
              </div>
              <PlayerCard
                name={nameFor(bottomChar)}
                subtitle={`${bottomChar === 'w' ? 'White' : 'Black'}${ratingFor(bottomChar) ? ` · ${ratingFor(bottomChar)}` : ''} · You`}
                avatar={(nameFor(bottomChar) || '?').slice(0, 1).toUpperCase()}
                clockMs={gameState ? clockFor(bottomChar) : null}
                active={Boolean(live && turnChar === bottomChar)}
                variant="player"
              />

              {gameError && <div className="form-error">{gameError}</div>}
              {gameConnecting && !gameState && <div className="muted small">Connecting to your game…</div>}

              <div className="online-status-bar">
                <>
                  <span className={`status-dot ${live ? 'ready' : ''}`} />
                  <span>
                    {gameConnecting && !gameState
                      ? 'Loading game…'
                      : gameOver
                        ? status?.title
                        : movePending
                          ? 'Sending move…'
                          : turnChar === myChar
                            ? 'Your turn'
                            : 'Opponent is thinking…'}
                  </span>
                  {activeGame.speed && <span className="muted">· {activeGame.speed}</span>}
                </>
              </div>

              <div className="game-action-row">
                {canAbort ? (
                  <button type="button" className="btn" onClick={() => void handleAbort()} disabled={busyAction === 'abort'}>
                    <X size={16} /> Abort
                  </button>
                ) : (
                  <button type="button" className="btn danger" onClick={() => void handleResign()} disabled={gameOver || busyAction === 'resign'}>
                    <Flag size={16} /> Resign
                  </button>
                )}
                <button
                  type="button"
                  className={`btn ${opponentOfferedDraw ? 'primary' : ''}`}
                  onClick={() => void handleDraw()}
                  disabled={gameOver || iOfferedDraw || busyAction === 'draw'}
                >
                  <Handshake size={16} /> {opponentOfferedDraw ? 'Accept draw' : iOfferedDraw ? 'Draw offered' : 'Offer draw'}
                </button>
                {gameOver && (
                  <>
                    <button type="button" className="btn primary" onClick={reviewCurrentGame}>
                      <Swords size={16} /> Review game
                    </button>
                    <button type="button" className="btn" onClick={leaveGame}>
                      New opponent
                    </button>
                  </>
                )}
              </div>

              {canMove && <div className="turn-banner">Your move — drag a piece or tap a square to play.</div>}
            </>
          ) : (
            <div className="online-placeholder">
              <div className="placeholder-board">
                {Array.from({ length: 64 }).map((_, index) => (
                  <span key={index} className={(Math.floor(index / 8) + index) % 2 === 0 ? 'light' : 'dark'} />
                ))}
                <div className="placeholder-icon"><Globe size={44} /></div>
              </div>
              <h2>{!lichessReady && STATIC_DEMO ? 'Log in to play online' : 'Ready for an online game?'}</h2>
              <p>
                {!lichessReady
                  ? STATIC_DEMO
                    ? 'Log in with your Lichess account to play real opponents right here. Your token is stored only in this browser.'
                    : 'Connecting to Lichess…'
                  : waitingForAccount
                    ? 'Connecting to your Lichess account…'
                    : seekStatus === 'seeking'
                      ? 'Searching for an opponent… your game will open automatically when someone accepts.'
                      : 'Choose a time control, then find an opponent or challenge a friend. Your Lichess games appear on this board.'}
              </p>
              {!lichessReady && STATIC_DEMO && (
                <button type="button" className="btn primary" onClick={() => void beginLichessLogin('online')}>
                  <User size={16} /> Log in with Lichess
                </button>
              )}
              {seekStatus === 'seeking' && (
                <button type="button" className="btn" onClick={() => void handleCancelSeek()} disabled={busyAction === 'cancel-seek'}>
                  <X size={16} /> Cancel search
                </button>
              )}
            </div>
          )}

          {activeGame && sanMoves.length > 0 && (
            <div className="panel online-moves">
              <div className="panel-header">
                <div className="panel-title">
                  <Timer size={16} />
                  <h2>Moves</h2>
                </div>
              </div>
              <div className="online-moves-list">
                {Array.from({ length: Math.ceil(sanMoves.length / 2) }).map((_, index) => (
                  <div className="online-move-row" key={index}>
                    <span className="move-number">{index + 1}.</span>
                    <span>{sanMoves[index * 2]}</span>
                    <span>{sanMoves[index * 2 + 1] ?? ''}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        <aside className="side-column">
          <div className="panel">
            <div className="panel-header">
              <div className="panel-title">
                <User size={16} />
                <h2>Lichess account</h2>
              </div>
            </div>
            <div className="panel-body stack">
              {!lichessReady && (
                <>
                  <div className="muted small">
                    Log in with your Lichess account to play real opponents here, see your ratings and receive
                    challenges. The login happens on lichess.org and your token is kept only in this browser.
                  </div>
                  <button type="button" className="btn primary full" onClick={() => void beginLichessLogin('online')}>
                    <User size={16} /> Log in with Lichess
                  </button>
                </>
              )}
              {lichessReady && accountLoading && !account && <div className="muted small">Loading your Lichess profile…</div>}
              {lichessReady && accountError && !account && <div className="form-error">{accountError}</div>}
              {lichessReady && account && (
                <>
                  <div className="lichess-user">
                    <div className="player-avatar">
                      {account.title ? `${account.title} ` : ''}
                      {account.username.slice(0, 1).toUpperCase()}
                    </div>
                    <div>
                      <strong>{account.title ? `${account.title} ` : ''}{account.username}</strong>
                      <small>
                        {account.count ? `${account.count.all} games played` : 'Lichess account'}
                      </small>
                    </div>
                    <a
                      className="btn tiny"
                      href={account.url ?? `https://lichess.org/@/${account.username}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Profile <ExternalLink size={13} />
                    </a>
                  </div>
                  {STATIC_DEMO && (
                    <button
                      type="button"
                      className="btn small full"
                      onClick={() => void logoutLichess()}
                      title="Revoke this browser's Lichess token and disconnect"
                    >
                      Log out of Lichess
                    </button>
                  )}
                  <div className="perf-grid">
                    {perfKeys.map((key) => {
                      const perf = account.perfs?.[key]
                      return (
                        <div className="perf-card" key={key}>
                          <small>{key}</small>
                          <strong>{perf?.rating ?? '—'}</strong>
                          {perf?.prov && <span>provisional</span>}
                        </div>
                      )
                    })}
                  </div>
                  {accountError && <div className="muted tiny-left">Live data may be unavailable, but the account is connected.</div>}
                </>
              )}
            </div>
          </div>

          {activeGame && gameState && (
            <div className="panel">
              <div className="panel-header">
                <div className="panel-title">
                  <Timer size={16} />
                  <h2>Game info</h2>
                </div>
              </div>
              <div className="panel-body stack">
                <div className="detail-grid">
                  <div>
                    <small>You play</small>
                    <strong>{myColor === 'white' ? 'White' : 'Black'}</strong>
                  </div>
                  <div>
                    <small>Opponent</small>
                    <strong>{myColor === 'white' ? blackName : whiteName}</strong>
                  </div>
                  <div>
                    <small>Speed</small>
                    <strong>{activeGame.speed ?? '—'}</strong>
                  </div>
                  <div>
                    <small>Rated</small>
                    <strong>{activeGame.rated ? 'Yes' : 'No'}</strong>
                  </div>
                </div>
                <div className="muted tiny-left">
                  {gameState.winc !== undefined ? `Increment: ${gameState.winc}s · ` : ''}
                  Sent move: {movePending ? 'sending…' : 'ready'}
                </div>
              </div>
            </div>
          )}

          {!activeGame && (
            <div className="panel">
              <div className="panel-header">
                <div className="panel-title">
                  <Swords size={16} />
                  <h2>Find a game</h2>
                </div>
              </div>
              <div className="panel-body stack">
                <div className="segmented">
                  <button type="button" className={tab === 'quick' ? 'active' : ''} onClick={() => setTab('quick')}>
                    Quick pair
                  </button>
                  <button type="button" className={tab === 'friend' ? 'active' : ''} onClick={() => setTab('friend')}>
                    Challenge friend
                  </button>
                </div>

                <div>
                  <span className="section-label">Time control</span>
                  <div className="tc-grid compact">
                    {SPEEDS.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        className={`tc-chip ${speedId === item.id ? 'active' : ''}`}
                        onClick={() => setSpeedId(item.id)}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                  <small className="muted">Lichess quick-pair seeks support rapid and classical controls (10 minutes or more).</small>
                </div>

                <div className="two-col">
                  <div>
                    <span className="section-label">Game type</span>
                    <div className="segmented">
                      <button type="button" className={!rated ? 'active' : ''} onClick={() => setRated(false)}>
                        Casual
                      </button>
                      <button type="button" className={rated ? 'active' : ''} onClick={() => setRated(true)}>
                        Rated
                      </button>
                    </div>
                  </div>
                  <div>
                    <span className="section-label">Play as</span>
                    <div className="segmented">
                      {(['random', 'white', 'black'] as const).map((color) => (
                        <button
                          key={color}
                          type="button"
                          className={colorChoice === color ? 'active' : ''}
                          onClick={() => setColorChoice(color)}
                        >
                          {color[0].toUpperCase() + color.slice(1)}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {tab === 'quick' ? (
                  seekStatus === 'seeking' ? (
                    <div className="seeking-box">
                      <RefreshCw size={16} className="spin" />
                      <span>Searching for an opponent…</span>
                      <button type="button" className="btn small" onClick={() => void handleCancelSeek()} disabled={busyAction === 'cancel-seek'}>
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button type="button" className="btn primary full" onClick={() => void handleSeek()} disabled={busyAction === 'seek' || eventsStatus !== 'open'}>
                      <Swords size={17} /> {busyAction === 'seek' ? 'Creating seek…' : `Find opponent · ${speed.label}`}
                    </button>
                  )
                ) : (
                  <>
                    <div className="input-row">
                      <input
                        className="input"
                        type="text"
                        placeholder="Lichess username"
                        value={friendName}
                        onChange={(event) => setFriendName(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') void handleChallengeFriend()
                        }}
                      />
                      <button type="button" className="btn primary" onClick={() => void handleChallengeFriend()} disabled={busyAction === 'challenge'}>
                        <Send size={15} /> Send
                      </button>
                    </div>
                    <small className="muted">They will get your challenge on Lichess. The game opens here when they accept.</small>
                  </>
                )}

                {seekError && <div className="form-error">{seekError}</div>}
                {!lichessReady ? (
                  <small className="muted">
                    {STATIC_DEMO ? 'Log in with Lichess above to seek or challenge.' : 'Connecting to Lichess…'}
                  </small>
                ) : (
                  eventsStatus !== 'open' &&
                  !seekError && (
                    <small className="muted">Waiting for the Lichess connection before you can seek or challenge.</small>
                  )
                )}
              </div>
            </div>
          )}

          {challenges.length > 0 && (
            <div className="panel">
              <div className="panel-header between">
                <div className="panel-title">
                  <Swords size={16} />
                  <h2>Incoming challenges</h2>
                </div>
                <small className="muted">{challenges.length}</small>
              </div>
              <div className="panel-body stack">
                {challenges.map((challenge) => (
                  <div className="challenge-card" key={challenge.id}>
                    <div className="challenge-info">
                      <strong>
                        {challenge.challenger?.title ? `${challenge.challenger.title} ` : ''}
                        {challenge.challenger?.name ?? 'Someone'}
                        {challenge.challenger?.rating ? ` (${challenge.challenger.rating})` : ''}
                      </strong>
                      <small>
                        {challenge.variant?.name ?? 'Standard'} · {challengeTimeText(challenge)} · {challenge.rated ? 'Rated' : 'Casual'}
                        {challenge.speed ? ` · ${challenge.speed}` : ''}
                      </small>
                    </div>
                    <div className="challenge-actions">
                      <button
                        type="button"
                        className="btn small primary"
                        onClick={() => void handleAccept(challenge)}
                        disabled={busyAction === `accept-${challenge.id}`}
                      >
                        <Check size={14} /> Accept
                      </button>
                      <button
                        type="button"
                        className="btn small"
                        onClick={() => void handleDecline(challenge)}
                        disabled={busyAction === `decline-${challenge.id}`}
                      >
                        <X size={14} /> Decline
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="panel tips-panel">
            <div className="panel-header">
              <div className="panel-title">
                <Timer size={16} />
                <h2>How online play works</h2>
              </div>
            </div>
            <div className="panel-body">
              <ul className="tips-list">
                <li>Quick pair posts a seek on Lichess. When another player accepts, the game opens here automatically.</li>
                <li>You can also challenge a specific Lichess user — they accept on their side and the board appears here.</li>
                <li>Moves are sent through the Lichess Board API, so your games are played on Lichess with real ratings.</li>
                <li>Keep this tab open during a game. If you lose connection, refresh and your active game will reconnect.</li>
              </ul>
            </div>
          </div>
        </aside>
      </div>

      {gameOver && status && !dismissed && (
        <div className="modal-backdrop">
          <div className="modal gameover-modal">
            <div className={`result-mark ${status.result === 'draw' ? 'draw' : ''}`}>♚</div>
            <h2>{status.title}</h2>
            <p>{status.subtitle}</p>
            <button type="button" className="btn primary full" onClick={reviewCurrentGame}>
              <Swords size={16} /> Review game
            </button>
            <button type="button" className="btn full" onClick={leaveGame}>
              Play another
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
