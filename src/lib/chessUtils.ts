import { Chess, type Color, type Move, type PieceSymbol, type Square } from 'chess.js'

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'

export const PIECE_GLYPHS: Record<PieceSymbol, string> = {
  k: '♚',
  q: '♛',
  r: '♜',
  b: '♝',
  n: '♞',
  p: '♟',
  // chess.js never returns undefined but the key keeps TypeScript happy for lookups
}

export const PIECE_NAMES: Record<PieceSymbol, string> = {
  k: 'King',
  q: 'Queen',
  r: 'Rook',
  b: 'Bishop',
  n: 'Knight',
  p: 'Pawn',
}

export const PIECE_VALUES: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 }

export function otherColor(color: Color): Color {
  return color === 'w' ? 'b' : 'w'
}

export function colorName(color: Color): string {
  return color === 'w' ? 'White' : 'Black'
}

export type UciMove = { from: Square; to: Square; promotion?: PieceSymbol }

export function parseUci(uci: string): UciMove | null {
  if (uci.length < 4) return null
  const from = uci.slice(0, 2) as Square
  const to = uci.slice(2, 4) as Square
  const promotion = uci.length > 4 ? (uci[4] as PieceSymbol) : undefined
  return { from, to, promotion }
}

export function moveToUci(move: Pick<Move, 'from' | 'to' | 'promotion'>): string {
  return `${move.from}${move.to}${move.promotion ?? ''}`
}

export function applyUciMoves(game: Chess, moves: string[]) {
  for (const uci of moves) {
    const parsed = parseUci(uci)
    if (!parsed) continue
    try {
      game.move(parsed)
    } catch {
      break
    }
  }
  return game
}

export function gameFromUciMoves(initialFen: string | undefined, moves: string[]): Chess {
  const game = new Chess(initialFen && initialFen !== 'startpos' ? initialFen : undefined)
  return applyUciMoves(game, moves)
}

export type GameOutcome = {
  over: boolean
  winner: 'w' | 'b' | null
  reason: string
  title: string
}

export function getGameOutcome(game: Chess, resignedBy?: Color | null, timeoutLoser?: Color | null): GameOutcome {
  const turn = game.turn()
  if (resignedBy) {
    const winner = otherColor(resignedBy)
    return { over: true, winner, reason: 'resigned', title: `${colorName(winner)} wins by resignation` }
  }
  if (timeoutLoser) {
    const winner = otherColor(timeoutLoser)
    return { over: true, winner, reason: 'timeout', title: `${colorName(winner)} wins on time` }
  }
  if (game.isCheckmate()) {
    const winner = otherColor(turn)
    return { over: true, winner, reason: 'checkmate', title: `${colorName(winner)} wins by checkmate` }
  }
  if (game.isStalemate()) {
    return { over: true, winner: null, reason: 'stalemate', title: 'Draw by stalemate' }
  }
  if (game.isThreefoldRepetition()) {
    return { over: true, winner: null, reason: 'repetition', title: 'Draw by threefold repetition' }
  }
  if (game.isInsufficientMaterial()) {
    return { over: true, winner: null, reason: 'insufficient', title: 'Draw by insufficient material' }
  }
  if (game.isDraw()) {
    return { over: true, winner: null, reason: 'fifty-move', title: 'Draw by fifty-move rule' }
  }
  return { over: false, winner: null, reason: '', title: '' }
}

export function formatClock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000))
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

export function findKingSquare(game: Chess, color: Color): Square | null {
  for (const row of game.board()) {
    for (const piece of row) {
      if (piece && piece.type === 'k' && piece.color === color) return piece.square
    }
  }
  return null
}

export function parsePgnToGame(pgn: string): Chess {
  const game = new Chess()
  const trimmed = pgn.trim()
  if (!trimmed) throw new Error('Nothing to load')
  // chess.js accepts PGN strings with headers, movetext or both
  game.loadPgn(trimmed)
  const history = game.history({ verbose: true })
  if (history.length === 0) {
    // maybe it is a bare SAN line without move numbers? give a clearer error
    throw new Error('No moves found in that PGN')
  }
  const replay = new Chess()
  for (const move of history) replay.move({ from: move.from, to: move.to, promotion: move.promotion })
  return replay
}

export function loadFenToGame(fen: string): Chess {
  const game = new Chess()
  game.load(fen.trim())
  return game
}

export function pvToSan(fen: string, pv: string[], maxMoves = 10): string[] {
  const game = new Chess(fen)
  const out: string[] = []
  for (const uci of pv.slice(0, maxMoves)) {
    const parsed = parseUci(uci)
    if (!parsed) break
    try {
      const move = game.move({ from: parsed.from, to: parsed.to, promotion: parsed.promotion })
      out.push(move.san)
    } catch {
      break
    }
  }
  return out
}

export type MaterialInfo = {
  capturedByWhite: string[]
  capturedByBlack: string[]
  diff: number
}

/** Pieces captured by each side and White's material advantage (in pawns). */
export function computeMaterial(game: Chess): MaterialInfo {
  const initial: Record<PieceSymbol, number> = { p: 8, n: 2, b: 2, r: 2, q: 1, k: 0 }
  const count: Record<Color, Record<PieceSymbol, number>> = {
    w: { p: 0, n: 0, b: 0, r: 0, q: 0, k: 0 },
    b: { p: 0, n: 0, b: 0, r: 0, q: 0, k: 0 },
  }
  for (const row of game.board()) {
    for (const piece of row) {
      if (piece) count[piece.color][piece.type] += 1
    }
  }
  const order: PieceSymbol[] = ['q', 'r', 'b', 'n', 'p']
  const missing = (color: Color) =>
    order.flatMap((type) => {
      const lost = Math.max(0, initial[type] - count[color][type])
      return Array.from({ length: lost }, () => PIECE_GLYPHS[type])
    })
  let diff = 0
  for (const type of order) {
    diff += (count.w[type] - count.b[type]) * PIECE_VALUES[type]
  }
  return { capturedByWhite: missing('b'), capturedByBlack: missing('w'), diff }
}

export type Classification = 'best' | 'excellent' | 'good' | 'inaccuracy' | 'mistake' | 'blunder'

export const CLASSIFICATION_META: Record<Classification, { label: string; symbol: string; color: string }> = {
  best: { label: 'Best', symbol: '★', color: '#1f8f6a' },
  excellent: { label: 'Excellent', symbol: '!!', color: '#2188a8' },
  good: { label: 'Good', symbol: '✓', color: '#3676bd' },
  inaccuracy: { label: 'Inaccuracy', symbol: '?!', color: '#c99a2e' },
  mistake: { label: 'Mistake', symbol: '?', color: '#d97b2f' },
  blunder: { label: 'Blunder', symbol: '??', color: '#c9483f' },
}

/** Chess.com style win probability from White's centipawn evaluation. */
export function winProbability(cpWhite: number): number {
  const cp = Math.max(-1000, Math.min(1000, cpWhite))
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1)
}

export function moveAccuracy(cpBeforeWhite: number, cpAfterWhite: number, mover: Color): number {
  const sign = mover === 'w' ? 1 : -1
  const before = winProbability(cpBeforeWhite * sign)
  const after = winProbability(cpAfterWhite * sign)
  const drop = Math.max(0, before - after)
  const accuracy = 103.1668 * Math.exp(-0.04354 * drop) - 3.1669
  return Math.max(0, Math.min(100, accuracy))
}

export function classifyMove(cpBeforeWhite: number, cpAfterWhite: number, mover: Color, isEngineBest: boolean): Classification {
  const sign = mover === 'w' ? 1 : -1
  const before = cpBeforeWhite * sign
  const after = cpAfterWhite * sign
  if (before >= 9000 || after <= -9000) {
    // mate scores involved
    if (after <= -9000 && before < 9000) return 'blunder'
    if (isEngineBest) return 'best'
    if (Math.abs(before - after) < 50) return 'good'
    return 'excellent'
  }
  if (isEngineBest) return 'best'
  const loss = Math.max(0, before - after)
  if (loss <= 15) return 'excellent'
  if (loss <= 45) return 'good'
  if (loss <= 90) return 'inaccuracy'
  if (loss <= 220) return 'mistake'
  return 'blunder'
}
