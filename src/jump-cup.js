import { createJump, stepJump, EDGE, HILL } from './jump.js'
import { jumpScore } from './jump-score.js'
import { venue } from './jump-hills.js'
import { storage } from './storage.js'

// Keep a compact input tape, never a trusted score. The local rival and
// personal ghost fly the same 120 Hz simulation as the jumper.
export function flyTape(hill, start, control) {
  const run = createJump(start, hill)
  const frames = []
  while (run.status === 'running' && run.tick < 1800) {
    stepJump(run, control(run))
    if (run.took) frames.push({ s: run.s, y: run.y, pitch: run.pitch })
  }
  const points = jumpScore(run)
  return points && { frames, total: points.total, cm: run.cm, gate: run.gate }
}

export function rival(hill, round) {
  // A short safe jump, then a bid for the red line. The precision hill
  // rewards the lower gate on the final jump.
  const gate = hill.id === 'short' ? [5, 7] : [7, 13]
  return flyTape(hill, gate[round] - 10, (r) =>
    r.took ? (r.airSteps < 25 ? -1 : 0) : r.trigger === null && r.s >= EDGE - 1.25 ? 2 : 0,
  )
}

export function restoreTape(hill, raw) {
  if (!raw) return null
  try {
    const { start, inputs } = JSON.parse(raw)
    if (!Number.isInteger(start) || Math.abs(start) > 9 || !Array.isArray(inputs) || inputs.length > 1800)
      return null
    if (
      !inputs.every(
        ([t, d], i) =>
          Number.isInteger(t) && t >= 0 && (!i || t > inputs[i - 1][0]) && [-1, 0, 1, 2].includes(d),
      )
    )
      return null
    let next = 0,
      held = 0
    return flyTape(hill, start, (r) => {
      if (r.tick === inputs[next]?.[0]) held = inputs[next++][1]
      else if (held === 2) held = 0
      return held
    })
  } catch {
    return null
  }
}

export function createCup(hill) {
  const rivals = [rival(hill, 0), rival(hill, 1)]
  const target = rivals[0].total + rivals[1].total
  let first = null
  return {
    get ghost() {
      return rivals[first === null ? 0 : 1]
    },
    get need() {
      return first === null ? null : Math.max(0, target + 1 - first.total)
    },
    jump(run, score) {
      const total = score?.total ?? 0
      if (first === null) {
        first = { total, cm: score?.cm }
        return { first: true, total, rival: rivals[0].total, need: this.need }
      }
      const consistent = !!score && first.cm != null && Math.abs(first.cm - run.cm) <= 10
      const result = { first: false, total: first.total + total, rival: target, consistent }
      first = null
      return result
    },
  }
}

const key = 'jump-local-v1-' + venue.hill.id
export const ghostTape = { current: null }

export function jumpProgress() {
  const cup = venue.cup && createCup(venue.hill)
  const medalKey = key + '-medals'
  let earned = Number(storage.getItem(medalKey)) & 7
  const tapeKey = key + '-tape'
  function ready() {
    if (venue.practice)
      ghostTape.current = cup ? cup.ghost : restoreTape(venue.hill, storage.getItem(tapeKey))
    return cup ? cup.need : null
  }
  function finish(run, score, inputs, personal) {
    if (venue.practice && score && personal) {
      storage.setItem(tapeKey, JSON.stringify({ start: run.gate - 10, inputs }))
    }
    const result = cup ? cup.jump(run, score) : null
    const target = venue.hill.id === 'short' ? Math.abs(run.cm - venue.hill.k) <= 5 : run.cm >= venue.hill.k
    const previous = Number(storage.getItem(medalKey)) & 7
    earned |= previous
    if (score && target) earned |= 1
    if (score?.style >= 450) earned |= 2
    if (result?.consistent) earned |= 4
    if (earned !== previous) storage.setItem(medalKey, earned)
    return result
  }
  return {
    ready,
    finish,
    get earned() {
      return earned
    },
  }
}

// Landing feedback projects the neutral trajectory onto the actual slope.
// Trim relative to airflow is only useful during cruise.
export function touchdown(run) {
  if (!run.took || run.air <= 0 || run.air > 6 * HILL || run.flight < 10 * HILL || run.vy >= 0) return null
  const future = { ...run }
  for (let i = 0; i < 50 && future.status === 'running'; i++) stepJump(future)
  return future.status === 'running' ? null : future
}
