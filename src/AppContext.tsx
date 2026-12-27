import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  loadRecords,
  loadSettings,
  loadStats,
  saveLastPgn,
  saveRecords,
  saveSettings,
  saveStats,
  type GameRecord,
  type Settings,
  type Stats,
} from './lib/storage'

export type Page = 'home' | 'play' | 'online' | 'puzzles' | 'analysis' | 'review' | 'settings'

type AppContextValue = {
  page: Page
  navigate: (page: Page) => void
  settings: Settings
  updateSettings: (patch: Partial<Settings>) => void
  stats: Stats
  records: GameRecord[]
  recordGame: (record: Omit<GameRecord, 'id' | 'date'>) => void
  recordPuzzleResult: (solved: boolean) => void
  reviewPgn: string
  openReview: (pgn: string) => void
  resetLocalData: () => void
}

const AppContext = createContext<AppContextValue | null>(null)

const PAGES: Page[] = ['home', 'play', 'online', 'puzzles', 'analysis', 'review', 'settings']

function pageFromHash(): Page {
  const hash = window.location.hash.replace(/^#\/?/, '')
  return (PAGES as string[]).includes(hash) ? (hash as Page) : 'home'
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [page, setPage] = useState<Page>(pageFromHash)
  const [settings, setSettings] = useState<Settings>(loadSettings)
  const [stats, setStats] = useState<Stats>(loadStats)
  const [records, setRecords] = useState<GameRecord[]>(loadRecords)
  const [reviewPgn, setReviewPgn] = useState('')

  useEffect(() => {
    const onHash = () => setPage(pageFromHash())
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  const navigate = useCallback((next: Page) => {
    if (pageFromHash() !== next) window.location.hash = `#/${next}`
    setPage(next)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }, [])

  const updateSettings = useCallback((patch: Partial<Settings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch }
      saveSettings(next)
      return next
    })
  }, [])

  const recordGame = useCallback((record: Omit<GameRecord, 'id' | 'date'>) => {
    const full: GameRecord = {
      ...record,
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      date: Date.now(),
    }
    setRecords((prev) => {
      const next = [full, ...prev].slice(0, 30)
      saveRecords(next)
      return next
    })
    setStats((prev) => {
      const next: Stats = {
        ...prev,
        games: prev.games + 1,
        wins: prev.wins + (record.result === 'win' ? 1 : 0),
        losses: prev.losses + (record.result === 'loss' ? 1 : 0),
        draws: prev.draws + (record.result === 'draw' ? 1 : 0),
      }
      saveStats(next)
      return next
    })
  }, [])

  const recordPuzzleResult = useCallback((solved: boolean) => {
    setStats((prev) => {
      if (!solved) {
        const next = { ...prev, puzzleStreak: 0 }
        saveStats(next)
        return next
      }
      const streak = prev.puzzleStreak + 1
      const next: Stats = {
        ...prev,
        puzzlesSolved: prev.puzzlesSolved + 1,
        puzzleStreak: streak,
        puzzleBestStreak: Math.max(prev.puzzleBestStreak, streak),
      }
      saveStats(next)
      return next
    })
  }, [])

  const openReview = useCallback((pgn: string) => {
    if (pgn) saveLastPgn(pgn)
    setReviewPgn(pgn)
    navigate('review')
  }, [navigate])

  const resetLocalData = useCallback(() => {
    localStorage.removeItem('chesslab.stats.v1')
    localStorage.removeItem('chesslab.records.v1')
    localStorage.removeItem('chesslab.lastPgn.v1')
    setStats(loadStats())
    setRecords([])
  }, [])

  const value = useMemo<AppContextValue>(
    () => ({
      page,
      navigate,
      settings,
      updateSettings,
      stats,
      records,
      recordGame,
      recordPuzzleResult,
      reviewPgn,
      openReview,
      resetLocalData,
    }),
    [page, navigate, settings, updateSettings, stats, records, recordGame, recordPuzzleResult, reviewPgn, openReview, resetLocalData],
  )

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>
}

export function useApp(): AppContextValue {
  const context = useContext(AppContext)
  if (!context) throw new Error('useApp must be used inside AppProvider')
  return context
}
