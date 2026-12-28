import { Capacitor } from '@capacitor/core'

/**
 * Two ways of talking to Lichess:
 *
 * - Local dev (`STATIC_DEMO === false`): requests go through the Node proxy in
 *   vite.config.ts, which injects the server-side LICHESS_TOKEN from .env.local.
 * - Static builds (`STATIC_DEMO === true`: GitHub Pages and the Android app):
 *   there is no server, so the browser calls lichess.org directly. Public data
 *   (puzzles, opening explorer) needs no auth. Online play and the account use
 *   "Login with Lichess" (OAuth2 PKCE, unregistered public client): the user's
 *   own token is kept in localStorage on their device and never touches the
 *   repository or the build. On Android the login opens in a Custom Tab and
 *   returns through the app's `io.github.sujyothkodishala8.chesslab://oauth`
 *   deep link.
 */
export const STATIC_DEMO = import.meta.env.VITE_STATIC_DEMO === 'true'

const API = STATIC_DEMO ? 'https://lichess.org' : '/lichess'
const EXPLORER = STATIC_DEMO ? 'https://explorer.lichess.ovh' : '/explorer'

/* --------------------------- OAuth (static build) --------------------------- */

const OAUTH_CLIENT_ID = 'chess-lab.sujyothkodishala8-cloud.github.io'
const OAUTH_SCOPES = 'board:play challenge:read challenge:write'
/** Deep link the Android app registers for the OAuth redirect (reverse-domain custom scheme). */
const NATIVE_REDIRECT_URI = 'io.github.sujyothkodishala8.chesslab://oauth'
const TOKEN_KEY = 'chesslab.lichess.oauth.v1'
const PKCE_KEY = 'chesslab.lichess.pkce.v1'
const RETURN_KEY = 'chesslab.lichess.return.v1'
const AUTH_EVENT = 'chesslab-auth'

export const AUTH_REQUIRED_MESSAGE =
  'Log in with Lichess to play online, see your account and receive challenges. It takes one click and your token stays in this browser.'

function authRequiredError(): Error {
  const error = new Error(AUTH_REQUIRED_MESSAGE)
  error.name = 'LichessAuthError'
  return error
}

export function isAuthRequiredError(error: unknown): boolean {
  return error instanceof Error && error.name === 'LichessAuthError'
}

function readToken(): string {
  if (!STATIC_DEMO) return ''
  try {
    return localStorage.getItem(TOKEN_KEY) ?? ''
  } catch {
    return ''
  }
}

function writeToken(token: string) {
  try {
    localStorage.setItem(TOKEN_KEY, token)
  } catch {
    // storage unavailable (private mode); the login will simply not persist
  }
}

function clearToken() {
  try {
    localStorage.removeItem(TOKEN_KEY)
  } catch {
    // ignore
  }
}

function notifyAuthChanged() {
  window.dispatchEvent(new Event(AUTH_EVENT))
}

/** True when Lichess requests can be authenticated (always true in local dev). */
export function hasLichessAccess(): boolean {
  return STATIC_DEMO ? Boolean(readToken()) : true
}

/** Subscribe to login/logout changes (including other tabs). Returns an unsubscribe function. */
export function subscribeLichessAuth(listener: () => void): () => void {
  window.addEventListener(AUTH_EVENT, listener)
  window.addEventListener('storage', listener)
  return () => {
    window.removeEventListener(AUTH_EVENT, listener)
    window.removeEventListener('storage', listener)
  }
}

/** True when running inside the Android (Capacitor) app shell. */
export function isNativeApp(): boolean {
  return Capacitor.isNativePlatform()
}

export function lichessRedirectUri(): string {
  if (isNativeApp()) return NATIVE_REDIRECT_URI
  return `${window.location.origin}${window.location.pathname}`
}

function pkceStore(): Storage {
  // On Android the login happens in a Custom Tab; the WebView (and its sessionStorage) can be
  // recreated while the browser is in front, so the PKCE verifier must live in localStorage there.
  return isNativeApp() ? localStorage : sessionStorage
}

function readSavedPkce(): { verifier?: string; state?: string } | null {
  try {
    const raw = pkceStore().getItem(PKCE_KEY)
    return raw ? (JSON.parse(raw) as { verifier?: string; state?: string }) : null
  } catch {
    return null
  }
}

function clearSavedPkce() {
  try {
    pkceStore().removeItem(PKCE_KEY)
  } catch {
    // ignore
  }
}

let lastLoginError = ''

/** Error from the most recent OAuth callback, if it failed. */
export function getLastLichessLoginError(): string {
  return lastLoginError
}

function base64Url(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function randomString(byteLength: number): string {
  const bytes = new Uint8Array(byteLength)
  crypto.getRandomValues(bytes)
  return base64Url(bytes)
}

/**
 * Starts the login: on the web this navigates to lichess.org; in the Android app it opens
 * lichess.org in the system browser (Custom Tab) and comes back through the app deep link.
 */
export async function beginLichessLogin(returnPage = 'online'): Promise<void> {
  const verifier = randomString(48)
  const state = randomString(24)
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  const challenge = base64Url(new Uint8Array(digest))
  try {
    pkceStore().setItem(PKCE_KEY, JSON.stringify({ verifier, state }))
  } catch {
    lastLoginError = 'This device could not store the login session. Please allow app storage and try again.'
    notifyAuthChanged()
    return
  }
  try {
    localStorage.setItem(RETURN_KEY, returnPage)
  } catch {
    // the return page is only a convenience; the default is Online
  }
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: OAUTH_CLIENT_ID,
    redirect_uri: lichessRedirectUri(),
    scope: OAUTH_SCOPES,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state,
  })
  const url = `https://lichess.org/oauth?${params.toString()}`
  if (isNativeApp()) {
    try {
      const { Browser } = await import('@capacitor/browser')
      await Browser.open({ url })
    } catch {
      window.open(url, '_system')
    }
    return
  }
  window.location.assign(url)
}

/**
 * Shared OAuth callback handling: exchanges the one-time code for an access token, stores
 * it in this device and returns to the page the user came from (Online when login failed,
 * so the error is visible).
 */
async function finishLichessLogin(callbackUrl: URL, fromWindow: boolean): Promise<'success' | 'error'> {
  const code = callbackUrl.searchParams.get('code')
  const error = callbackUrl.searchParams.get('error')

  let message = ''
  let outcome: 'success' | 'error' = 'error'
  if (error) {
    message = callbackUrl.searchParams.get('error_description') || 'Lichess login was cancelled.'
  } else if (!code) {
    message = 'Lichess did not return an authorization code.'
  } else {
    try {
      const saved = readSavedPkce()
      if (!saved?.verifier) {
        message = 'The login session expired. Please press “Log in with Lichess” again.'
      } else if (saved.state !== callbackUrl.searchParams.get('state')) {
        message = 'The login response did not match this browser session. Please try again.'
      } else {
        const response = await fetch(`${API}/api/token`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
          body: new URLSearchParams({
            grant_type: 'authorization_code',
            code,
            redirect_uri: lichessRedirectUri(),
            client_id: OAUTH_CLIENT_ID,
            code_verifier: saved.verifier,
          }).toString(),
        })
        if (!response.ok) {
          message = `Lichess login failed (${response.status} ${await readError(response)})`
        } else {
          const data = (await response.json()) as { access_token?: string }
          if (data.access_token) {
            writeToken(data.access_token)
            outcome = 'success'
          } else {
            message = 'Lichess did not return an access token.'
          }
        }
      }
    } catch {
      message = 'Could not reach Lichess to finish logging in. Check your connection and try again.'
    }
  }

  lastLoginError = message
  clearSavedPkce()

  let returnPage = 'online'
  try {
    returnPage = localStorage.getItem(RETURN_KEY) || 'online'
    localStorage.removeItem(RETURN_KEY)
  } catch {
    // ignore
  }
  // Failures always land on Online, where the login error banner is shown.
  if (outcome === 'error') returnPage = 'online'

  if (fromWindow) {
    // Strip the OAuth parameters so a refresh doesn't replay the (one-time) code.
    callbackUrl.search = ''
    window.history.replaceState(null, '', `${callbackUrl.pathname}${callbackUrl.hash}`)
  }
  notifyAuthChanged()

  const targetHash = `#/${returnPage}`
  if (window.location.hash !== targetHash) {
    window.location.hash = targetHash
  } else {
    window.dispatchEvent(new HashChangeEvent('hashchange'))
  }
  return outcome
}

/**
 * Handles the redirect back from lichess.org (`?code=...&state=...`), exchanges the
 * code for an access token, stores it in this browser and returns to the page the
 * user came from. Safe to call on every app start: it does nothing without callback params.
 */
export async function completeLichessLogin(): Promise<'none' | 'success' | 'error'> {
  if (!STATIC_DEMO || isNativeApp()) return 'none'
  const url = new URL(window.location.href)
  if (!url.searchParams.get('code') && !url.searchParams.get('error')) return 'none'
  return finishLichessLogin(url, true)
}

/**
 * Android OAuth callback: lichess.org redirects to the app's deep link
 * (`io.github.sujyothkodishala8.chesslab://oauth?code=...&state=...`).
 */
let lastNativeCallbackUrl = ''

export async function handleNativeLichessCallback(rawUrl: string): Promise<'none' | 'success' | 'error'> {
  if (!STATIC_DEMO || !rawUrl.startsWith(NATIVE_REDIRECT_URI)) return 'none'
  // A cold start delivers the same URL through both `appUrlOpen` and `getLaunchUrl`;
  // handle it once so the second pass can't overwrite the result of the first.
  if (rawUrl === lastNativeCallbackUrl) return 'none'
  lastNativeCallbackUrl = rawUrl
  let url: URL
  try {
    url = new URL(rawUrl)
  } catch {
    return 'none'
  }
  if (!url.searchParams.get('code') && !url.searchParams.get('error')) return 'none'
  // The Custom Tab has done its job; close it if it is still in front.
  try {
    const { Browser } = await import('@capacitor/browser')
    await Browser.close()
  } catch {
    // ignore
  }
  return finishLichessLogin(url, false)
}

/** Wires up the Android deep-link listener for the Lichess login redirect. No-op on the web. */
export async function initNativeLichessAuth(): Promise<void> {
  if (!STATIC_DEMO || !isNativeApp()) return
  try {
    const { App } = await import('@capacitor/app')
    await App.addListener('appUrlOpen', ({ url }) => {
      void handleNativeLichessCallback(url)
    })
    // Cold start: the app may have been launched by the redirect itself.
    const launch = await App.getLaunchUrl()
    if (launch?.url) await handleNativeLichessCallback(launch.url)
  } catch {
    // plugin unavailable (plain browser): nothing to wire up
  }
}

/** Revokes the browser's Lichess token and forgets it. */
export async function logoutLichess(): Promise<void> {
  if (!STATIC_DEMO) return
  const token = readToken()
  clearToken()
  lastLoginError = ''
  notifyAuthChanged()
  if (token) {
    try {
      await fetch(`${API}/api/token`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } })
    } catch {
      // the token is already gone from this browser; remote revocation can fail silently
    }
  }
}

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
  const isPublic = path.startsWith('/api/puzzle/')
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (STATIC_DEMO && !isPublic) {
    const token = readToken()
    if (!token) throw authRequiredError()
    headers.Authorization = `Bearer ${token}`
  }
  const response = await fetch(`${API}${path}`, {
    ...init,
    headers: {
      ...headers,
      ...((init?.headers as Record<string, string> | undefined) ?? {}),
    },
  })
  if (!response.ok) {
    if (STATIC_DEMO && !isPublic && response.status === 401) {
      // token expired or was revoked on lichess.org
      clearToken()
      notifyAuthChanged()
      throw authRequiredError()
    }
    const detail = await readError(response)
    throw new Error(`${response.status} ${detail}`)
  }
  if (response.status === 204) return undefined as T
  const text = await response.text()
  return (text ? JSON.parse(text) : undefined) as T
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
  const headers: Record<string, string> = { Accept: 'application/x-ndjson' }
  if (STATIC_DEMO) {
    const token = readToken()
    if (!token) throw authRequiredError()
    headers.Authorization = `Bearer ${token}`
  }
  const response = await fetch(`${API}${path}`, {
    headers,
    signal,
    cache: 'no-store',
  })
  if (!response.ok) {
    if (STATIC_DEMO && response.status === 401) {
      clearToken()
      notifyAuthChanged()
      throw authRequiredError()
    }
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
  /*
   * explorer.lichess.ovh allows cross-origin requests, so the explorer works on Pages too.
   * - The "lichess" database now requires a Lichess token; local dev sends the server token
   *   through the proxy, and the static build sends the user's own login token when present.
   * - Without a token (not logged in on Pages) we fall back to the public "masters" database.
   */
  const headers: Record<string, string> = { Accept: 'application/json' }
  const params = new URLSearchParams({
    variant: 'standard',
    fen,
    speeds: 'blitz,rapid,classical',
    modes: 'rated',
    limit: '10',
  })
  const mastersUrl = `${EXPLORER}/masters?${new URLSearchParams({ fen, moves: '10', topGames: '0' }).toString()}`
  let url = `${EXPLORER}/lichess?${params.toString()}`

  if (STATIC_DEMO) {
    const token = readToken()
    if (token) {
      headers.Authorization = `Bearer ${token}`
    } else {
      url = mastersUrl
    }
  }

  let response = await fetch(url, { headers })
  if (STATIC_DEMO && !response.ok && url.includes('/lichess?') && (response.status === 401 || response.status === 403)) {
    // token was revoked or lacks access: fall back to the public masters database
    response = await fetch(mastersUrl, { headers: { Accept: 'application/json' } })
  }
  if (!response.ok) throw new Error(`${response.status} ${await readError(response)}`)
  return (await response.json()) as ExplorerData
}

/* --------------------------- board API actions --------------------------- */

/**
 * Creates a real-time seek. Lichess keeps this request open (an NDJSON keep-alive stream)
 * while the seek waits for an opponent, so we resolve as soon as the server accepts it and
 * drain the stream in the background. `cancelSeek()` ends it.
 */
export async function seekGame(options: { rated: boolean; minutes: number; increment: number; color: 'random' | 'white' | 'black' }): Promise<void> {
  const headers: Record<string, string> = {
    Accept: 'application/x-ndjson',
    'Content-Type': 'application/x-www-form-urlencoded',
  }
  if (STATIC_DEMO) {
    const token = readToken()
    if (!token) throw authRequiredError()
    headers.Authorization = `Bearer ${token}`
  }
  const body = new URLSearchParams({
    rated: String(options.rated),
    time: String(options.minutes),
    increment: String(options.increment),
    color: options.color,
    variant: 'standard',
  }).toString()
  const response = await fetch(`${API}/api/board/seek`, { method: 'POST', headers, body })
  if (!response.ok) {
    if (STATIC_DEMO && response.status === 401) {
      clearToken()
      notifyAuthChanged()
      throw authRequiredError()
    }
    const detail = await readError(response)
    // The Lichess Board API only accepts rapid and slower time controls (>= 8 estimated minutes).
    if (/invalid time control/i.test(detail)) {
      throw new Error('Lichess only allows rapid and slower time controls (10 minutes or more) for quick-pair seeks. Pick 10+0 or slower.')
    }
    throw new Error(`${response.status} ${detail}`)
  }
  if (response.body) {
    const reader = response.body.getReader()
    void (async () => {
      try {
        while (!(await reader.read()).done) {
          // keep-alive lines until the seek is accepted or cancelled
        }
      } catch {
        // the seek ended
      }
    })()
  }
}

export function cancelSeek() {
  // Lichess cancels an active seek with DELETE /api/board/seek (returns 204).
  return lichessJson<void>('/api/board/seek', { method: 'DELETE' })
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
