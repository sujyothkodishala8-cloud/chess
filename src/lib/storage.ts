export type BoardTheme = 'navy' | 'green' | 'brown' | 'blue' | 'purple' | 'slate'

export type Settings = {
  playerName: string
  boardTheme: BoardTheme
  showCoordinates: boolean
  showLegalMoves: boolean
  sound: boolean
  engineArrows: boolean
  animation: boolean
  confirmResign: boolean
}

export const DEFAULT_SETTINGS: Settings = {
  playerName: 'Player',
  boardTheme: 'navy',
  showCoordinates: true,
  showLegalMoves: true,
  sound: true,
  engineArrows: true,
  animation: true,
  confirmResign: false,
}

export type Stats = {
  games: number
  wins: number
  losses: number
  draws: number
  puzzlesSolved: number
  puzzleStreak: number
  puzzleBestStreak: number
}

export const DEFAULT_STATS: Stats = {
  games: 0,
  wins: 0,
  losses: 0,
  draws: 0,
  puzzlesSolved: 0,
  puzzleStreak: 0,
  puzzleBestStreak: 0,
}

export type GameRecord = {
  id: string
  pgn: string
  result: 'win' | 'loss' | 'draw'
  resultText: string
  opponent: string
  mode: 'ai' | 'local'
  date: number
}

const SETTINGS_KEY = 'chesslab.settings.v1'
const STATS_KEY = 'chesslab.stats.v1'
const RECORDS_KEY = 'chesslab.records.v1'
const LAST_PGN_KEY = 'chesslab.lastPgn.v1'

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return fallback
    return { ...fallback, ...(JSON.parse(raw) as T) }
  } catch {
    return fallback
  }
}

function writeJson(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // ignore quota / private mode errors
  }
}

export function loadSettings(): Settings {
  return readJson(SETTINGS_KEY, DEFAULT_SETTINGS)
}

export function saveSettings(settings: Settings) {
  writeJson(SETTINGS_KEY, settings)
}

export function loadStats(): Stats {
  return readJson(STATS_KEY, DEFAULT_STATS)
}

export function saveStats(stats: Stats) {
  writeJson(STATS_KEY, stats)
}

export function loadRecords(): GameRecord[] {
  try {
    const raw = localStorage.getItem(RECORDS_KEY)
    return raw ? (JSON.parse(raw) as GameRecord[]) : []
  } catch {
    return []
  }
}

export function saveRecords(records: GameRecord[]) {
  writeJson(RECORDS_KEY, records.slice(0, 30))
}

export function saveLastPgn(pgn: string) {
  try {
    localStorage.setItem(LAST_PGN_KEY, pgn)
  } catch {
    // ignore
  }
}

export function loadLastPgn(): string {
  try {
    return localStorage.getItem(LAST_PGN_KEY) ?? ''
  } catch {
    return ''
  }
}

export const BOARD_THEMES: { id: BoardTheme; label: string; light: string; dark: string }[] = [
  { id: 'navy', label: 'Midnight', light: '#f2f6fb', dark: '#31578c' },
  { id: 'green', label: 'Forest', light: '#eeeed2', dark: '#769656' },
  { id: 'brown', label: 'Walnut', light: '#f0d9b5', dark: '#b58863' },
  { id: 'blue', label: 'Ocean', light: '#dee3e6', dark: '#8ca2ad' },
  { id: 'purple', label: 'Plum', light: '#efe6f7', dark: '#9a7bb8' },
  { id: 'slate', label: 'Slate', light: '#dfe3e8', dark: '#6f7b8a' },
]
