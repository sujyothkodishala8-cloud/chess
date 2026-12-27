import { useEffect, useRef, type ReactNode } from 'react'
import type { EngineLine } from '../lib/engine'
import { evalText, whiteShare } from '../lib/engine'
import { CLASSIFICATION_META, formatClock, type Classification } from '../lib/chessUtils'

export function EvalBar({ line, orientation = 'white' }: { line: EngineLine | undefined; orientation?: 'white' | 'black' }) {
  const share = whiteShare(line)
  const label = evalText(line)
  const flipped = orientation === 'black'
  return (
    <div className={`eval-bar ${flipped ? 'flipped' : ''}`} title={`Evaluation: ${label}`}>
      <div className="eval-white" style={{ height: `${share}%` }} />
      <span className="eval-label">{label}</span>
    </div>
  )
}

type PlayerCardProps = {
  name: string
  subtitle?: string
  avatar?: string
  clockMs?: number | null
  active?: boolean
  unlimited?: boolean
  captured?: string[]
  materialDiff?: number
  variant?: 'opponent' | 'player'
}

export function PlayerCard({ name, subtitle, avatar, clockMs, active, unlimited, captured = [], materialDiff = 0, variant = 'opponent' }: PlayerCardProps) {
  const low = clockMs !== undefined && clockMs !== null && clockMs <= 20000
  return (
    <div className={`player-card ${variant} ${active ? 'active' : ''}`}>
      <div className="player-avatar">{avatar ?? name.slice(0, 1).toUpperCase()}</div>
      <div className="player-info">
        <div className="player-name-row">
          <strong>{name}</strong>
          {materialDiff > 0 && <span className="material-diff">+{materialDiff}</span>}
        </div>
        <small>{subtitle}</small>
        {captured.length > 0 && <div className="captured-pieces">{captured.join(' ')}</div>}
      </div>
      {unlimited ? (
        <div className="clock-badge unlimited">∞</div>
      ) : clockMs !== undefined && clockMs !== null ? (
        <div className={`clock-badge ${active ? 'running' : ''} ${low ? 'low' : ''}`}>{formatClock(clockMs)}</div>
      ) : null}
    </div>
  )
}

type MoveListProps = {
  moves: string[]
  viewPly?: number
  onSelectPly?: (ply: number) => void
  annotations?: (Classification | null)[]
  maxHeight?: number
}

export function MoveList({ moves, viewPly, onSelectPly, annotations, maxHeight }: MoveListProps) {
  const currentRef = useRef<HTMLButtonElement | null>(null)
  const activePly = viewPly ?? moves.length

  useEffect(() => {
    currentRef.current?.scrollIntoView({ block: 'nearest' })
  }, [activePly, moves.length])

  const rows = Math.ceil(moves.length / 2)
  if (moves.length === 0) {
    return <div className="move-list empty">No moves yet</div>
  }

  const renderMove = (plyIndex: number) => {
    const san = moves[plyIndex]
    if (!san) return <span className="move-cell" />
    const annotation = annotations?.[plyIndex] ?? null
    const meta = annotation ? CLASSIFICATION_META[annotation] : null
    const isActive = activePly === plyIndex + 1
    return (
      <button
        type="button"
        ref={isActive ? currentRef : undefined}
        className={`move-cell move-button ${isActive ? 'active' : ''}`}
        onClick={() => onSelectPly?.(plyIndex + 1)}
      >
        <span>{san}</span>
        {meta && (
          <span className={`move-badge badge-${annotation}`} title={meta.label} style={{ background: meta.color }}>
            {meta.symbol}
          </span>
        )}
      </button>
    )
  }

  return (
    <div className="move-list" style={maxHeight ? { maxHeight } : undefined}>
      <button type="button" className={`move-row start-row ${activePly === 0 ? 'active' : ''}`} onClick={() => onSelectPly?.(0)}>
        <span className="move-number">•</span>
        <span className="move-cell">Start position</span>
      </button>
      {Array.from({ length: rows }).map((_, row) => {
        const whitePly = row * 2
        const blackPly = row * 2 + 1
        return (
          <div className="move-row" key={row}>
            <span className="move-number">{row + 1}.</span>
            {renderMove(whitePly)}
            {renderMove(blackPly)}
          </div>
        )
      })}
    </div>
  )
}

export function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'good' | 'warn' | 'bad' | 'info' }) {
  return <span className={`ui-badge tone-${tone}`}>{children}</span>
}

export function EngineBadge({ ready, depth, extra }: { ready: boolean; depth?: number; extra?: string }) {
  return (
    <div className="engine-badge">
      <span className={`status-dot ${ready ? 'ready' : ''}`} />
      <span>{ready ? 'Stockfish ready' : 'Loading Stockfish…'}</span>
      {ready && depth ? <span className="muted">depth {depth}</span> : null}
      {extra ? <span className="muted">{extra}</span> : null}
    </div>
  )
}
