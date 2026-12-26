import { DT, SECOND } from './physics.js'

// A presentation clock only. Never rewind the scoring run or enter its finish handler.
export function jumpReplay(frames) {
  const end = frames.length - 1
  const edge = frames.findIndex((f) => f.took)
  if (edge < 0 || frames[end]?.status !== 'finished') return null
  let cursor = Math.max(0, edge - 96)
  let coast = 0
  return (dt) => {
    const before = cursor
    if (cursor >= end) {
      coast += dt
      if (coast > 1.55) return null
    }
    const left = end - cursor
    const rate = cursor < edge + 24 ? 0.24 : left > 45 ? 0.21 : 0.09
    cursor = Math.min(end, cursor + (dt * rate) / (SECOND * DT))
    return {
      frame: frames[Math.floor(cursor)],
      release: before < edge && cursor >= edge,
      landing: before < end && cursor >= end,
      post: coast,
      shot: cursor >= end - 37 ? 'snowcam' : 'jumpcam',
    }
  }
}
