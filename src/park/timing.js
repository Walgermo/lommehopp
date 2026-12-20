import { HZ, step } from './physics.js'

// Continue a held input once, independently of the live run. A window
// contains only ticks where releasing now predicts a perfect landing.
export function perfectWindows(frame, mask) {
  const copy = { ...frame, results: [...frame.results], landings: [...frame.landings] }
  const windows = []
  while (copy.air) {
    if (copy.grade === 'Perfekt') {
      const last = windows.at(-1)
      if (last?.end === copy.tick - 1 && last.label === copy.trick) last.end++
      else windows.push({ start: copy.tick, end: copy.tick, label: copy.trick })
    }
    step(copy, mask)
  }
  return windows
}

export function targetWindow(windows, tick, label) {
  let target
  let closest = Infinity
  for (const window of windows) {
    if (label && window.label !== label) continue
    const gap = Math.max(0, window.start - tick, tick - window.end)
    if (gap < closest) {
      closest = gap
      target = window
    }
  }
  return target
}

// Coach the final sustained hold, ignoring the few ticks it can take
// to lift two fingers separately. Only practice needs a live forecast.
export function releaseCoach() {
  let frame, mask, since, release, windows
  const advice = []
  function beforeStep(r, input, practice) {
    if (!r.air) return
    const direction = input & 15
    if (mask !== direction || since == null) {
      mask = direction
      since = r.tick
      if (frame && release == null) release = r.tick
    }
    if (direction && r.tick - since === 5) {
      release = null
      frame = { ...r, results: [...r.results], landings: [...r.landings] }
      windows = practice ? perfectWindows(frame, mask) : null
    }
  }
  function finish(r) {
    const landing = r.results.at(-1)
    const index = r.results.length - 1
    if (frame && landing.quality !== 'Perfekt') {
      const options = windows ?? perfectWindows(frame, frame.lastMask & 15)
      const tick = release ?? r.tick
      const target = targetWindow(options, tick, landing.label) ?? targetWindow(options, tick)
      if (target) {
        const midpoint = (target.start + target.end) / 2
        advice[index] = {
          ms: Math.round(((tick - midpoint) * 1000) / HZ),
          alternative: landing.label === target.label ? '' : target.label,
        }
      }
    }
    since = frame = windows = release = null
  }
  function meter(r) {
    if (!windows || !r.air) return
    const tick = release ?? r.tick
    const target = targetWindow(windows, tick)
    if (!target) return
    // A half-second lead on either side of the target. The stripe width
    // scales with the actual tolerance of this trick.
    const span = HZ + target.end - target.start
    const offset = (tick - target.start + HZ / 2) / span
    if (offset < 0 || offset > 1) return
    return { offset, width: (target.end - target.start + 1) / span }
  }
  return { beforeStep, finish, meter, advice }
}
