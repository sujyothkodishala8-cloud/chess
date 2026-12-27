/**
 * Static demo mode is used for the GitHub Pages build. There is no server-side
 * proxy there, so public puzzle endpoints are called directly on lichess.org
 * while token-based features (online play, account, opening explorer) are
 * disabled and explained in the UI. The token is never shipped to the browser.
 */
export const STATIC_DEMO = import.meta.env.VITE_STATIC_DEMO === 'true'

const API = STATIC_DEMO ? 'https://lichess.org' : '/lichess'
const EXPLORER = '/explorer'

const STATIC_DISABLED_MESSAGE =
  'This feature needs the local server with a Lichess token. Run the project locally to play online and use your Lichess account.'

async function readError(response: Response): Promise<string> {
  try {
    const text = await response.text()
    try {
      const json = JSON.parse(text) as { error?: string; message?: string }
      return json.error || json.message || text
    } catch {
      return text || response.statusText
    }
  } catch {
    return response.statusText
  }
}

export async function lichessJson<T>(path: string, init?: RequestInit): Promise<T> {
  if (STATIC_DEMO && !path.startsWith('/api/puzzle/')) {
    throw new Error(STATIC_DISABLED_MESSAGE)
  }
  const response = await fetch(`${API}${path}`, {
    ...init,
    headers: {
      Accept: 'application/json',
      ...(init?.headers ?? {}),
    },
  })
  if (!response.ok) {
    const detail = await readError(response)
    throw new Error(`${response.status} ${detail}`)
  }
  return (await response.json()) as T
}

export async function lichessPost<T = unknown>(path: string, form?: Record<string, string | number | boolean>): Promise<T> {
  const body = form
    ? new URLSearchParams(Object.entries(form).map(([k, v]) => [k, String(v)])).toString()
    : undefined
  return lichessJson<T>(path, {
    method: 'POST',
    headers: body ? { 'Content-Type': 'application/x-www-form-urlencoded' } : undefined,
    body,
  })
}

/** Reads a newline delimited JSON stream (Lichess uses this for event and game streams). */
export async function streamNdjson<T>(
  path: string,
  onMessage: (message: T) => void,
  signal: AbortSignal,
  onOpen?: () => void,
): Promise<void> {
  if (STATIC_DEMO) throw new Error(STATIC_DISABLED_MESSAGE)
  const response = await fetch(`${API}${path}`, {
    headers: { Accept: 'application/x-ndjson' },
    signal,
    cache: 'no-store',
  })
  if (!response.ok) {
    throw new Error(`${response.status} ${await readError(response)}`)
  }
  if (!response.body) throw new Error('Streaming is not supported in this browser')
  // Headers have arrived, so the long-lived stream is connected even before the first event.
  onOpen?.()

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    let newline = buffer.indexOf('\n')
    while (newline >= 0) {
      const line = buffer.slice(0, newline).trim()
      buffer = buffer.slice(newline + 1)
      if (line) {
        try {
          onMessage(JSON.parse(line) as T)
        } catch {
          // ignore malformed keep-alive lines
        }
      }
      newline = buffer.indexOf('\n')
    }
  }
  const tail = buffer.trim()
  if (tail) {
    try {
      onMessage(JSON.parse(tail) as T)
    } catch {
      // ignore
    }
  }
}

/* ------------------------------- types ------------------------------- */

export type LichessPerf = { games: number; rating: number; rd?: number; prov?: boolean }

export type LichessAccount = {
  id: string
  username: string
  title?: string
  url?: string
  createdAt?: number
  perfs: Record<string, LichessPerf>
  count?: { all: number; rated: number; win: number; loss: number; draw: number; playing?: number }
}

export type PuzzleGame = {
  id: string
  pgn: string
  clock?: string
  perf?: { name?: string }
}

export type LichessPuzzle = {
  game: PuzzleGame
  puzzle: {
    id: string
    rating: number
    plays: number
    solution: string[]
    themes: string[]
    initialPly: number
  }
}

export type ExplorerMove = {
  uci: string
  san: string
  averageRating?: number
  white: number
  draws: number
  black: number
}

export type ExplorerData = {
  white: number
  draws: number
  black: number
  moves: ExplorerMove[]
  opening?: { eco: string; name: string } | null
}

export type ChallengeUser = {
  id?: string
  name: string
  rating?: number
  title?: string
  online?: boolean
}

export type LichessChallenge = {
  id: string
  status: string
  challenger?: ChallengeUser
  destUser?: ChallengeUser
  variant?: { key: string; name: string }
  rated?: boolean
  speed?: string
  timeControl?: { type: string; limit?: number; increment?: number; show?: string }
  color?: string
  url?: string
}

export type LichessEvent =
  | { type: 'gameStart'; game: { id: string; color?: 'white' | 'black'; fen?: string; perf?: string; rated?: boolean; speed?: string } }
  | { type: 'gameFinish'; game: { id: string } }
  | { type: 'challenge'; challenge: LichessChallenge }
  | { type: 'challengeCanceled'; challenge: LichessChallenge }
  | { type: 'challengeDeclined'; challenge: LichessChallenge }
  | { type: string; [key: string]: unknown }

export type LichessPlayer = {
  id?: string
  name?: string
  title?: string
  rating?: number
  aiLevel?: number
}

export type LichessGameState = {
  type: 'gameState'
  moves: string
  wtime: number
  btime: number
  winc: number
  binc: number
  status: string
  winner?: 'white' | 'black'
  wdraw?: boolean
  bdraw?: boolean
}

export type LichessFullGame = {
  type: 'gameFull'
  id: string
  initialFen?: string
  state: LichessGameState
  white: LichessPlayer
  black: LichessPlayer
  clock?: { initial: number; increment: number }
}

/* ------------------------------ endpoints ------------------------------ */

export function getAccount() {
  return lichessJson<LichessAccount>('/api/account')
}

export function getDailyPuzzle() {
  return lichessJson<LichessPuzzle>('/api/puzzle/daily')
}

export function getNextPuzzle(angle?: string) {
  return lichessJson<LichessPuzzle>(`/api/puzzle/next${angle ? `?angle=${encodeURIComponent(angle)}` : ''}`)
}

export async function getExplorer(fen: string): Promise<ExplorerData> {
  if (STATIC_DEMO) throw new Error(STATIC_DISABLED_MESSAGE)
  const params = new URLSearchParams({
    variant: 'standard',
    fen,
    speeds: 'blitz,rapid,classical',
    modes: 'rated',
    limit: '10',
  })
  const response = await fetch(`${EXPLORER}/lichess?${params.toString()}`, { headers: { Accept: 'application/json' } })
  if (!response.ok) throw new Error(`${response.status} ${await readError(response)}`)
  return (await response.json()) as ExplorerData
}

/* --------------------------- board API actions --------------------------- */

export function seekGame(options: { rated: boolean; minutes: number; increment: number; color: 'random' | 'white' | 'black' }) {
  return lichessPost('/api/board/seek', {
    rated: options.rated,
    time: options.minutes,
    increment: options.increment,
    color: options.color,
    variant: 'standard',
  })
}

export function cancelSeek() {
  return lichessPost('/api/board/seek/cancel')
}

export function acceptChallenge(id: string) {
  return lichessPost(`/api/challenge/${encodeURIComponent(id)}/accept`)
}

export function declineChallenge(id: string, reason = 'generic') {
  return lichessPost(`/api/challenge/${encodeURIComponent(id)}/decline`, { reason })
}

export function createChallenge(
  username: string,
  options: { rated: boolean; minutes: number; increment: number; color: 'random' | 'white' | 'black' },
) {
  return lichessPost(`/api/challenge/${encodeURIComponent(username)}`, {
    rated: options.rated,
    'clock.limit': options.minutes * 60,
    'clock.increment': options.increment,
    color: options.color,
    variant: 'standard',
  })
}

export function sendMove(gameId: string, uci: string) {
  return lichessPost<{ ok: boolean; error?: string }>(`/api/board/game/${gameId}/move/${uci}`)
}

export function resignGame(gameId: string) {
  return lichessPost<{ ok: boolean }>(`/api/board/game/${gameId}/resign`)
}

export function offerDraw(gameId: string) {
  return lichessPost<{ ok: boolean }>(`/api/board/game/${gameId}/draw`)
}

export function abortGame(gameId: string) {
  return lichessPost<{ ok: boolean }>(`/api/board/game/${gameId}/abort`)
}

export function streamEvents(onMessage: (event: LichessEvent) => void, signal: AbortSignal, onOpen?: () => void) {
  return streamNdjson<LichessEvent>('/api/stream/event', onMessage, signal, onOpen)
}

export function streamGame(gameId: string, onMessage: (event: LichessFullGame | LichessGameState) => void, signal: AbortSignal) {
  return streamNdjson<LichessFullGame | LichessGameState>(`/api/board/game/stream/${gameId}`, onMessage, signal)
}
