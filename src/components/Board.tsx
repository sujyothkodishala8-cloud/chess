import { useEffect, useMemo, useState, type DragEvent } from 'react'
import { Chess, type Color, type Move, type PieceSymbol, type Square } from 'chess.js'
import { PIECE_GLYPHS, findKingSquare } from '../lib/chessUtils'

export type BoardArrow = { from: string; to: string; color?: string }

type BoardProps = {
  fen: string
  orientation?: 'white' | 'black'
  onMove?: (move: { from: Square; to: Square; promotion?: PieceSymbol }) => void
  /** Which colour is allowed to move. undefined = side to move, null = nobody (view only). */
  movableColor?: Color | null
  lastMove?: { from: string; to: string } | null
  arrows?: BoardArrow[]
  selectedSquare?: Square | null
  onSquareClick?: (square: Square) => void
  theme?: string
  showCoordinates?: boolean
  showLegalMoves?: boolean
  animation?: boolean
  interactive?: boolean
  checkSquare?: Square | null
  className?: string
}

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const

function isSquare(value: string): value is Square {
  return /^[a-h][1-8]$/.test(value)
}

function safeGame(fen: string): Chess {
  try {
    return new Chess(fen)
  } catch {
    return new Chess()
  }
}

function arrowPoints(from: string, to: string, orientation: 'white' | 'black') {
  const fromFile = FILES.indexOf(from[0] as (typeof FILES)[number])
  const fromRank = Number(from[1]) - 1
  const toFile = FILES.indexOf(to[0] as (typeof FILES)[number])
  const toRank = Number(to[1]) - 1

  const toDisplay = (file: number, rank: number) => {
    const col = orientation === 'white' ? file : 7 - file
    const row = orientation === 'white' ? 7 - rank : rank
    return { x: col + 0.5, y: row + 0.5 }
  }

  const a = toDisplay(fromFile, fromRank)
  const b = toDisplay(toFile, toRank)
  const dx = b.x - a.x
  const dy = b.y - a.y
  const length = Math.hypot(dx, dy)
  if (length < 0.01) return null
  const ux = dx / length
  const uy = dy / length
  const head = 0.34
  const shaftStartX = a.x + ux * 0.28
  const shaftStartY = a.y + uy * 0.28
  const tipX = b.x - ux * 0.08
  const tipY = b.y - uy * 0.08
  const baseX = tipX - ux * head
  const baseY = tipY - uy * head
  const perpX = -uy
  const perpY = ux
  const wing = 0.24
  const wing1 = `${baseX + perpX * wing},${baseY + perpY * wing}`
  const wing2 = `${baseX - perpX * wing},${baseY - perpY * wing}`
  return {
    line: { x1: shaftStartX, y1: shaftStartY, x2: baseX, y2: baseY },
    head: `${tipX},${tipY} ${wing1} ${wing2}`,
  }
}

export default function Board({
  fen,
  orientation = 'white',
  onMove,
  movableColor,
  lastMove,
  arrows = [],
  selectedSquare,
  onSquareClick,
  theme = 'green',
  showCoordinates = true,
  showLegalMoves = true,
  animation = true,
  interactive = true,
  checkSquare,
  className = '',
}: BoardProps) {
  const game = useMemo(() => safeGame(fen), [fen])
  const [selected, setSelected] = useState<Square | null>(null)
  const [promotion, setPromotion] = useState<{ from: Square; to: Square; color: Color } | null>(null)

  useEffect(() => {
    setSelected(null)
    setPromotion(null)
  }, [fen])

  const activeSelected = selectedSquare ?? selected
  const allowedColor = movableColor === undefined ? game.turn() : movableColor

  const canSelect = (square: Square) => {
    if (!interactive || !allowedColor) return false
    const piece = game.get(square)
    return Boolean(piece && piece.color === game.turn() && piece.color === allowedColor)
  }

  const legalMoves = useMemo(() => {
    if (!activeSelected || !allowedColor) return []
    try {
      return game.moves({ square: activeSelected, verbose: true })
    } catch {
      return []
    }
  }, [activeSelected, allowedColor, game])

  const legalTargets = useMemo(() => new Set(legalMoves.map((move) => move.to)), [legalMoves])

  const attempt = (from: Square, to: Square) => {
    if (from === to) return
    let moves: Move[] = []
    try {
      moves = game.moves({ square: from, verbose: true }).filter((move) => move.to === to)
    } catch {
      moves = []
    }
    if (moves.length === 0) {
      setSelected(null)
      return
    }
    const needsPromotion = moves.some((move) => move.promotion)
    if (needsPromotion) {
      setSelected(null)
      setPromotion({ from, to, color: game.turn() })
      return
    }
    setSelected(null)
    onMove?.({ from, to })
  }

  const handleSquare = (square: Square) => {
    if (promotion) return
    if (activeSelected) {
      if (activeSelected === square) {
        if (selectedSquare === undefined) setSelected(null)
        onSquareClick?.(square)
        return
      }
      if (legalTargets.has(square)) {
        if (selectedSquare === undefined) setSelected(null)
        attempt(activeSelected, square)
        return
      }
      if (canSelect(square)) {
        if (selectedSquare === undefined) setSelected(square)
        onSquareClick?.(square)
        return
      }
      if (selectedSquare === undefined) setSelected(null)
      onSquareClick?.(square)
      return
    }
    if (canSelect(square)) {
      if (selectedSquare === undefined) setSelected(square)
      onSquareClick?.(square)
    } else {
      onSquareClick?.(square)
    }
  }

  const handleDrop = (event: DragEvent, square: Square) => {
    event.preventDefault()
    const from = event.dataTransfer.getData('text/plain') as Square
    if (!from || !isSquare(from) || !canSelect(from)) return
    attempt(from, square)
  }

  const handleDragStart = (event: DragEvent, square: Square) => {
    if (!canSelect(square)) {
      event.preventDefault()
      return
    }
    event.dataTransfer.setData('text/plain', square)
    event.dataTransfer.effectAllowed = 'move'
    if (selectedSquare === undefined) setSelected(square)
  }

  const checkSq = checkSquare !== undefined ? checkSquare : game.isCheck() ? findKingSquare(game, game.turn()) : null

  const ranks = orientation === 'white' ? [8, 7, 6, 5, 4, 3, 2, 1] : [1, 2, 3, 4, 5, 6, 7, 8]
  const files = orientation === 'white' ? [0, 1, 2, 3, 4, 5, 6, 7] : [7, 6, 5, 4, 3, 2, 1, 0]
  const edgeRank = ranks[7]
  const edgeFile = files[0]

  const drawableArrows = arrows
    .filter((arrow) => isSquare(arrow.from) && isSquare(arrow.to))
    .map((arrow) => ({ arrow, geometry: arrowPoints(arrow.from, arrow.to, orientation) }))
    .filter((item) => item.geometry !== null)

  return (
    <div className={`board theme-${theme} ${animation ? 'animate' : ''} ${className}`} aria-label="Chess board">
      {ranks.map((rank) =>
        files.map((file) => {
          const square = `${FILES[file]}${rank}` as Square
          const piece = game.get(square)
          const isLight = (file + rank) % 2 === 1
          const isSelected = activeSelected === square
          const isLegal = showLegalMoves && Boolean(activeSelected) && legalTargets.has(square)
          const isLast = lastMove?.from === square || lastMove?.to === square
          const isCheck = checkSq === square
          return (
            <button
              key={square}
              type="button"
              className={`sq ${isLight ? 'light' : 'dark'} ${isSelected ? 'selected' : ''} ${isLast ? 'last' : ''} ${isCheck ? 'check' : ''}`}
              onClick={() => handleSquare(square)}
              onDragOver={(event) => {
                if (interactive) event.preventDefault()
              }}
              onDrop={(event) => handleDrop(event, square)}
              aria-label={`${square}${piece ? ` ${piece.color === 'w' ? 'white' : 'black'} ${piece.type}` : ''}`}
            >
              {showCoordinates && file === edgeFile && <span className="coord rank-coord">{rank}</span>}
              {showCoordinates && rank === edgeRank && <span className="coord file-coord">{FILES[file]}</span>}
              {isLegal && <span className={piece ? 'capture-ring' : 'move-dot'} />}
              {piece && (
                <span
                  className={`piece ${piece.color === 'w' ? 'white' : 'black'}`}
                  draggable={canSelect(square)}
                  onDragStart={(event) => handleDragStart(event, square)}
                >
                  {PIECE_GLYPHS[piece.type]}
                </span>
              )}
            </button>
          )
        }),
      )}

      {drawableArrows.length > 0 && (
        <svg className="board-arrows" viewBox="0 0 8 8" preserveAspectRatio="none" aria-hidden="true">
          {drawableArrows.map(({ arrow, geometry }, index) => (
            <g key={`${arrow.from}-${arrow.to}-${index}`} opacity={0.82}>
              <line
                x1={geometry!.line.x1}
                y1={geometry!.line.y1}
                x2={geometry!.line.x2}
                y2={geometry!.line.y2}
                stroke={arrow.color ?? '#2f9e5f'}
                strokeWidth={0.16}
                strokeLinecap="round"
              />
              <polygon points={geometry!.head} fill={arrow.color ?? '#2f9e5f'} />
            </g>
          ))}
        </svg>
      )}

      {promotion && (
        <div className="promo-backdrop" onClick={() => setPromotion(null)}>
          <div className="promo-card" onClick={(event) => event.stopPropagation()}>
            <small>Promote to</small>
            <div className="promo-options">
              {(['q', 'r', 'b', 'n'] as PieceSymbol[]).map((piece) => (
                <button
                  key={piece}
                  type="button"
                  className={`promo-piece ${promotion.color === 'w' ? 'white' : 'black'}`}
                  onClick={() => {
                    const { from, to } = promotion
                    setPromotion(null)
                    onMove?.({ from, to, promotion: piece })
                  }}
                >
                  {PIECE_GLYPHS[piece]}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
