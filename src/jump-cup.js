import { createJump, stepJump, EDGE, HILL } from './jump.js'
import { jumpScore } from './jump-score.js'
import { venue, short, ridge } from './jump-hills.js'
import { storage } from './storage.js'

// Keep a compact input tape, never a trusted score. The local rival and
// personal ghost fly the same 120 Hz simulation as the jumper.
export function flyTape(hill, start, control, saveFrames = true) {
  const run = createJump(start, hill)
  const frames = []
  while (run.status === 'running' && run.tick < 1800) {
    stepJump(run, control(run))
    if (saveFrames && run.took) frames.push({ s: run.s, y: run.y, pitch: run.pitch })
  }
  const points = jumpScore(run)
  return points && { frames, total: points.total, style: points.style, cm: run.cm, gate: run.gate }
}

// Take off 10 cm before the edge. Hold for a set number of flight ticks,
// then raise the tip again as the ski approaches the landing slope.
function line(hill, gate, hold, lift, saveFrames = false) {
  return flyTape(
    hill,
    gate - 10,
    (r) =>
      r.took
        ? r.airSteps < hold || r.air < lift
          ? -1
          : 0
        : r.trigger === null && r.s >= EDGE - 1.25
          ? 2
          : 0,
    saveFrames,
  )
}

export function rival(hill, round, expert = false) {
  if (expert) {
    // Blinken demands a late correction to stop close to K. Stormegga
    // rewards the longer flight, so the rival moves up the ramp.
    if (hill === short) return line(hill, [7, 10][round], [26, 28][round], 1.2, true)
    if (hill === ridge) return line(hill, [13, 14][round], [26, 24][round], 2.4, true)
    return line(hill, [8, 12][round], 24, 2.4, true)
  }
  return line(hill, (hill === short ? [5, 7] : [7, 13])[round], 25, 0, true)
}

// One demonstrated line for each gate, never an estimate of the maximum.
// Store the input durations rather than baked scores. Run physics once per
// visited gate and keep only its landing, never the full ghost.
const reference = {
  classic: [24, 24, 24, 24, 25, 26, 28, 24, 24, 25, 28, 26, 26, 26, 24, 24, 28, 32, 34],
  short: [24, 24, 24, 24, 24, 24, 24, 24, 28, 31, 33, 35, 36, 37, 39, 40, 41, 42, 43],
  ridge: [24, 24, 24, 24, 22, 24, 24, 24, 24, 24, 24, 24, 24, 23, 24, 28, 27, 31, 32],
}
function example(hill, gate) {
  const hold = reference[hill.id][gate - 1]
  if (hill === short) {
    const lift = gate <= 4 ? 0 : [14, 18, 19].includes(gate) ? 2.4 : 1.2
    return line(hill, gate, hold, lift)
  }
  const early = hill === ridge ? gate >= 12 && gate <= 16 : gate >= 8
  return line(hill, gate, hold, early ? 2.4 : 1.2)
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

export function createCup(hill, level = 'open', personal = null) {
  const rivals =
    level === 'personal' && personal
      ? [personal, personal]
      : [0, 1].map((round) => rival(hill, round, level === 'expert'))
  const examples = new Map()
  function preview(gate) {
    if (!examples.has(gate)) examples.set(gate, example(hill, gate))
    return examples.get(gate)
  }
  const suggested = preview(hill === short ? 9 : 15)
  const target = rivals[0].total + rivals[1].total
  let first = null
  return {
    preview,
    // Keep the exact win margin for scoring. Only advertise it if a
    // replayable line can actually clear it. A player can always do better.
    get goal() {
      if (first === null) return null
      return suggested.total >= this.need ? { need: this.need, gate: suggested.gate } : { style: 300 }
    },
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
        return { first: true, total, rival: rivals[0].total, need: this.need, goal: this.goal }
      }
      const consistent = !!score && first.cm != null && Math.abs(first.cm - run.cm) <= 10
      const result = { first: false, total: first.total + total, rival: target, consistent, goal: this.goal }
      first = null
      return result
    },
  }
}

const key = 'jump-local-v1-' + venue.hill.id
export const ghostTape = { current: null }

export function jumpProgress() {
  let cup, personalGhost
  let level = 'open'
  const medalKey = key + '-medals'
  let earned = Number(storage.getItem(medalKey)) & 7
  const tapeKey = key + '-tape'
  function ready() {
    if (!venue.practice) return
    if (!cup?.goal) {
      personalGhost = restoreTape(venue.hill, storage.getItem(tapeKey))
      if (venue.cup) select(level)
      else ghostTape.current = personalGhost
    } else ghostTape.current = cup.ghost
  }
  function select(next) {
    level = next === 'personal' && !personalGhost ? 'open' : next
    cup = createCup(venue.hill, level, personalGhost)
    ghostTape.current = cup.ghost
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
    select,
    restart() {
      cup = null
    },
    get cup() {
      return cup
    },
    get level() {
      return level
    },
    get hasPersonal() {
      return !!personalGhost
    },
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
