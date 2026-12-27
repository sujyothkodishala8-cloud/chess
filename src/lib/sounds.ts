import type { Move } from 'chess.js'

type SoundKind = 'move' | 'capture' | 'check' | 'castle' | 'promote' | 'illegal' | 'win' | 'lose' | 'draw' | 'select'

let ctx: AudioContext | null = null

function getContext(): AudioContext | null {
  if (typeof window === 'undefined') return null
  if (!ctx) {
    const AudioCtor =
      window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioCtor) return null
    ctx = new AudioCtor()
  }
  if (ctx.state === 'suspended') void ctx.resume()
  return ctx
}

function tone(freq: number, startOffset: number, duration: number, type: OscillatorType, volume: number, endFreq?: number) {
  const audio = getContext()
  if (!audio) return
  const t0 = audio.currentTime + startOffset
  const osc = audio.createOscillator()
  const gain = audio.createGain()
  osc.type = type
  osc.frequency.setValueAtTime(freq, t0)
  if (endFreq) osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), t0 + duration)
  gain.gain.setValueAtTime(0.0001, t0)
  gain.gain.exponentialRampToValueAtTime(volume, t0 + 0.008)
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration)
  osc.connect(gain)
  gain.connect(audio.destination)
  osc.start(t0)
  osc.stop(t0 + duration + 0.02)
}

export function playSound(kind: SoundKind) {
  switch (kind) {
    case 'move':
      tone(320, 0, 0.07, 'triangle', 0.09)
      break
    case 'capture':
      tone(220, 0, 0.09, 'square', 0.07, 130)
      break
    case 'castle':
      tone(300, 0, 0.06, 'triangle', 0.08)
      tone(340, 0.07, 0.06, 'triangle', 0.08)
      break
    case 'check':
      tone(620, 0, 0.08, 'triangle', 0.09)
      tone(760, 0.09, 0.1, 'triangle', 0.09)
      break
    case 'promote':
      tone(420, 0, 0.06, 'sine', 0.08)
      tone(560, 0.06, 0.06, 'sine', 0.08)
      tone(720, 0.12, 0.1, 'sine', 0.08)
      break
    case 'illegal':
      tone(150, 0, 0.12, 'sawtooth', 0.05, 110)
      break
    case 'select':
      tone(480, 0, 0.025, 'sine', 0.035)
      break
    case 'win':
      tone(523, 0, 0.11, 'triangle', 0.08)
      tone(659, 0.11, 0.11, 'triangle', 0.08)
      tone(784, 0.22, 0.22, 'triangle', 0.09)
      break
    case 'lose':
      tone(392, 0, 0.14, 'triangle', 0.08)
      tone(330, 0.14, 0.14, 'triangle', 0.08)
      tone(262, 0.28, 0.26, 'triangle', 0.09)
      break
    case 'draw':
      tone(392, 0, 0.12, 'triangle', 0.07)
      tone(392, 0.14, 0.16, 'triangle', 0.07)
      break
  }
}

export function playMoveSound(move: Move, enabled: boolean) {
  if (!enabled) return
  if (move.san.includes('#')) playSound('win')
  else if (move.san.includes('+')) playSound('check')
  else if (move.flags.includes('p')) playSound('promote')
  else if (move.flags.includes('k') || move.flags.includes('q')) playSound('castle')
  else if (move.flags.includes('c') || move.flags.includes('e')) playSound('capture')
  else playSound('move')
}
