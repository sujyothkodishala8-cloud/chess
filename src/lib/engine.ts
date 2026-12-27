import { useEffect, useRef, useState } from 'react'

export type EngineLine = {
  multipv: number
  depth: number
  /** centipawns, always from White's point of view */
  score: number
  /** mate in N moves, positive = White delivers mate, negative = Black delivers mate */
  mate: number | null
  pv: string[]
  nodes: number
}

export type AnalyzeOptions = {
  movetime?: number
  depth?: number
  multipv?: number
  elo?: number
  /** Stockfish "Skill Level" 0..20, used together with limitStrength for weaker opponents */
  skill?: number
  limitStrength?: boolean
  onUpdate?: (lines: EngineLine[]) => void
}

export type AnalyzeResult = {
  bestMove: string | null
  lines: EngineLine[]
  stopped: boolean
}

type Job = {
  fen: string
  options: AnalyzeOptions
  lines: Map<number, EngineLine>
  resolve: (result: AnalyzeResult) => void
  stopped: boolean
}

// BASE_URL respects the deployment sub-path (e.g. /chess/ on GitHub Pages).
const WORKER_URL = `${import.meta.env.BASE_URL}stockfish/stockfish-19-lite-single.js`

function parseInfo(line: string, fen: string): EngineLine | null {
  if (!line.startsWith('info ') || !line.includes(' pv ')) return null
  const pvMatch = line.match(/(?:^|\s)pv\s+(.+)$/)
  if (!pvMatch) return null

  const depthMatch = line.match(/(?:^|\s)depth\s+(\d+)/)
  const multiMatch = line.match(/(?:^|\s)multipv\s+(\d+)/)
  const cpMatch = line.match(/(?:^|\s)score\s+cp\s+(-?\d+)/)
  const mateMatch = line.match(/(?:^|\s)score\s+mate\s+(-?\d+)/)
  const nodesMatch = line.match(/(?:^|\s)nodes\s+(\d+)/)
  if (!cpMatch && !mateMatch) return null

  const turn = fen.split(' ')[1] === 'w' ? 1 : -1
  let mate: number | null = null
  let score = 0

  if (mateMatch) {
    const rawMate = Number(mateMatch[1])
    mate = rawMate * turn
    // side-to-move mate score converted to White's point of view
    score = (rawMate > 0 ? 1 : -1) * (10000 - Math.min(9000, Math.abs(rawMate) * 10)) * turn
  }
  if (cpMatch) score = Number(cpMatch[1]) * turn

  return {
    multipv: multiMatch ? Number(multiMatch[1]) : 1,
    depth: depthMatch ? Number(depthMatch[1]) : 0,
    score,
    mate,
    pv: pvMatch[1].trim().split(/\s+/),
    nodes: nodesMatch ? Number(nodesMatch[1]) : 0,
  }
}

export class StockfishEngine {
  private worker: Worker | null = null
  private readyPromise: Promise<void>
  private resolveReady: (() => void) | null = null
  private ready = false
  private job: Job | null = null
  private pending: Job | null = null

  constructor() {
    this.readyPromise = new Promise((resolve) => {
      this.resolveReady = resolve
    })
    this.boot()
  }

  private boot() {
    const worker = new Worker(WORKER_URL)
    this.worker = worker

    worker.onmessage = (event: MessageEvent) => {
      const payload = String(event.data)
      for (const rawLine of payload.split('\n')) {
        const line = rawLine.trim()
        if (!line) continue
        if (line === 'uciok') {
          worker.postMessage('isready')
        } else if (line === 'readyok') {
          if (!this.ready) {
            this.ready = true
            this.resolveReady?.()
          }
        } else if (line.startsWith('info ')) {
          const job = this.job
          if (!job) continue
          const parsed = parseInfo(line, job.fen)
          if (!parsed) continue
          job.lines.set(parsed.multipv, parsed)
          job.options.onUpdate?.(this.sortedLines(job))
        } else if (line.startsWith('bestmove ')) {
          this.handleBestMove(line)
        }
      }
    }

    worker.postMessage('uci')
  }

  private sortedLines(job: Job): EngineLine[] {
    return [...job.lines.values()].sort((a, b) => a.multipv - b.multipv)
  }

  private startJob(job: Job) {
    if (!this.worker) return
    this.job = job
    const { options } = job
    const multi = Math.max(1, Math.min(5, options.multipv ?? 1))
    this.worker.postMessage(`setoption name MultiPV value ${multi}`)
    this.worker.postMessage(`setoption name UCI_LimitStrength value ${options.limitStrength ? 'true' : 'false'}`)
    if (options.limitStrength) {
      this.worker.postMessage(`setoption name UCI_Elo value ${Math.max(1320, Math.min(3190, options.elo ?? 1500))}`)
      this.worker.postMessage(`setoption name Skill Level value ${Math.max(0, Math.min(20, options.skill ?? 20))}`)
    } else {
      this.worker.postMessage('setoption name Skill Level value 20')
    }
    this.worker.postMessage(`position fen ${job.fen}`)
    if (options.movetime) {
      this.worker.postMessage(`go movetime ${options.movetime}`)
    } else if (options.depth) {
      this.worker.postMessage(`go depth ${options.depth}`)
    } else {
      this.worker.postMessage('go infinite')
    }
  }

  private handleBestMove(line: string) {
    const job = this.job
    if (!job) return
    this.job = null
    const move = line.slice(9).split(/\s+/)[0]
    job.resolve({
      bestMove: move && move !== '(none)' ? move : null,
      lines: this.sortedLines(job),
      stopped: job.stopped,
    })
    if (this.pending) {
      const next = this.pending
      this.pending = null
      this.startJob(next)
    }
  }

  private stopJob(job: Job) {
    if (this.job === job) {
      if (!job.stopped) {
        job.stopped = true
        this.worker?.postMessage('stop')
      }
      return
    }
    if (this.pending === job) {
      this.pending = null
      job.stopped = true
      job.resolve({ bestMove: null, lines: this.sortedLines(job), stopped: true })
    }
  }

  async init(): Promise<void> {
    await this.readyPromise
  }

  analyze(fen: string, options: AnalyzeOptions = {}): { promise: Promise<AnalyzeResult>; stop: () => void } {
    const job: Job = {
      fen,
      options,
      lines: new Map(),
      resolve: () => {},
      stopped: false,
    }
    const promise = new Promise<AnalyzeResult>((resolve) => {
      job.resolve = resolve
    })

    const schedule = () => {
      if (job.stopped) return
      if (!this.worker) {
        job.resolve({ bestMove: null, lines: [], stopped: true })
        return
      }
      if (this.job) {
        // Cancel an older queued job and ask the running one to stop; we start once it answers bestmove.
        if (this.pending) {
          const dropped = this.pending
          this.pending = null
          dropped.stopped = true
          dropped.resolve({ bestMove: null, lines: this.sortedLines(dropped), stopped: true })
        }
        this.pending = job
        if (!this.job.stopped) {
          this.job.stopped = true
          this.worker.postMessage('stop')
        }
      } else {
        this.startJob(job)
      }
    }

    if (this.ready) schedule()
    else void this.readyPromise.then(schedule)

    return { promise, stop: () => this.stopJob(job) }
  }

  destroy() {
    const worker = this.worker
    this.worker = null
    this.job?.resolve({ bestMove: null, lines: [], stopped: true })
    this.pending?.resolve({ bestMove: null, lines: [], stopped: true })
    this.job = null
    this.pending = null
    worker?.terminate()
  }
}

export function useEngine() {
  const engineRef = useRef<StockfishEngine | null>(null)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    let alive = true
    const engine = new StockfishEngine()
    engineRef.current = engine
    setReady(false)
    void engine.init().then(() => {
      if (alive) setReady(true)
    })
    return () => {
      alive = false
      engine.destroy()
      if (engineRef.current === engine) engineRef.current = null
    }
  }, [])

  return { engineRef, ready }
}

/** Score of a line in centipawns from White's perspective (mate aware). */
export function lineScore(line: EngineLine | undefined): number {
  if (!line) return 0
  if (line.mate !== null) {
    const sign = line.mate > 0 ? 1 : -1
    return sign * (10000 - Math.min(9000, Math.abs(line.mate) * 10))
  }
  return line.score
}

export function evalText(line: EngineLine | undefined): string {
  if (!line) return '0.0'
  if (line.mate !== null) return `M${Math.abs(line.mate)}`
  const pawns = line.score / 100
  return `${pawns >= 0 ? '+' : ''}${pawns.toFixed(1)}`
}

/** White's share of the evaluation bar (0..100). */
export function whiteShare(line: EngineLine | undefined): number {
  if (!line) return 50
  if (line.mate !== null) return line.mate > 0 ? 100 : 0
  return Math.max(0, Math.min(100, 50 + Math.tanh(line.score / 400) * 50))
}
