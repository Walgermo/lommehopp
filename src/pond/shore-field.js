import { ENTRY, EXIT, FINISH, HALF_WIDTH, HZ, height } from './physics.js'
import { pondPoseAt } from './wake.js'

// The wash where the pond meets the snow. A strip follows the waterline all
// the way round. Each column runs up the bed at a right angle to the edge and
// solves shallow water with a moving wet/dry front, driven by the pond's own
// waves. The snow remembers the visit: it stays wet and keeps some of the foam.
const { abs, atan2, ceil, exp, floor, hypot, max, min, PI, sin, cos, sqrt } = Math
const W = HALF_WIDTH
const LENGTH = EXIT - ENTRY
const DENSITY = 4 // columns per unit
const FAN = 6 // columns round each corner
const BANK = LENGTH * DENSITY
const END = 2 * W * DENSITY
export const SHORE = Object.freeze({
  cols: 2 * (BANK + END + 2 * FAN),
  cells: 32,
  from: -0.42,
  step: 0.12,
  density: DENSITY,
  fan: FAN,
  bank: BANK,
  end: END,
  depth: 0.12, // depth stored as full scale (square root)
})
const { cols, cells, from, step: dx } = SHORE
const RIGHT = BANK + 2 * FAN + END // first column of the right bank
// The snow bank rises where a side column ends. Only the ramps need the rest.
const bankCells = 15

const ease = (x, a, b) => {
  const t = min(1, max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/** Distance outside the waterline (negative in the pond) and the column there. */
export function shoreAt(x, s) {
  const right = x > 0
  const qx = abs(x) - W
  const qs = max(ENTRY - s, s - EXIT)
  const far = s > (ENTRY + EXIT) / 2
  if (qx > 0 && qs > 0) {
    const a = (atan2(qs, qx) / (PI / 2)) * FAN
    const start = right ? (far ? RIGHT : RIGHT + BANK) : far ? BANK : cols
    return { d: hypot(qx, qs), c: start + (far === right ? -a : a) }
  }
  const d = max(qx, qs)
  if (qx >= qs) return { d, c: right ? RIGHT + (EXIT - s) * DENSITY : (s - ENTRY) * DENSITY }
  return { d, c: far ? BANK + FAN + (x + W) * DENSITY : cols - FAN - (x + W) * DENSITY }
}

/** World position of a point `d` outside the waterline in column `c`. */
export function shorePoint(c, d) {
  c = ((c % cols) + cols) % cols
  if (c < BANK) return [-W - d, ENTRY + c / DENSITY]
  c -= BANK
  if (c < FAN) return fan(-1, 1, c, d)
  c -= FAN
  if (c < END) return [c / DENSITY - W, EXIT + d]
  c -= END
  if (c < FAN) return fan(1, 1, FAN - c, d)
  c -= FAN
  if (c < BANK) return [W + d, EXIT - c / DENSITY]
  c -= BANK
  if (c < FAN) return fan(1, -1, c, d)
  c -= FAN
  if (c < END) return [W - c / DENSITY, ENTRY - d]
  return fan(-1, -1, FAN - (c - END), d)
}
function fan(side, end, a, d) {
  const angle = (a / FAN) * (PI / 2)
  const x = side * (W + max(0, d) * cos(angle) + min(0, d))
  return [x, (end > 0 ? EXIT : ENTRY) + end * (max(0, d) * sin(angle) + min(0, d))]
}

/** Snow surface beside the course, without the shelf at the waterline. */
export function pondGround(x, s) {
  const d = abs(x)
  // Along the pond the bank steps back to leave room for the wash.
  const shelf = 0.75 * ease(s, ENTRY - 6, ENTRY - 1) * (1 - ease(s, EXIT + 2, EXIT + 7))
  const bank = ease(d - shelf, W - 0.1, W + 0.55)
  const rough = ease(d, W + 6, W + 18)
  const drift = 0.55 * sin(0.45 * x + 0.23 * s) + 0.32 * cos(0.83 * x - 0.46 * s)
  return (
    height(s) +
    bank * (0.44 + drift * 0.088) +
    rough * drift -
    max(0, d - 26) * (0.39 + 0.09 * cos(s * 0.04 + x * 0.08)) -
    max(0, s - FINISH - 34) * 0.52
  )
}

/** The whole surface: shelf, scallops and basin blended into the snow. */
export function shoreGround(x, s) {
  const { d } = shoreAt(x, s)
  if (d >= 3) return pondGround(x, s)
  return pondGround(x, s) + (shoreBed(x, s) - height(s)) * (1 - ease(d, 1, 3))
}

/**
 * Snow and basin around the waterline: a shallow shelf the wash can climb,
 * with low scallops so that the front breaks into tongues.
 */
function shoreBed(x, s) {
  const { d } = shoreAt(x, s)
  const ripple = 0.6 * sin(1.9 * x + 0.93 * s) + 0.4 * cos(3.1 * s - 1.3 * x) + 0.25 * sin(5.6 * x + 4.7 * s)
  if (d <= 0) return -0.012 - 0.13 * ease(-d, 0, 0.35) - 1.42 * ease(-d, 0.35, 2.4) + 0.006 * ripple
  const side = ease(abs(x) - W, -0.4, 0.2)
  // The skiable ramps stay just under the skis. The banks climb a little more.
  const rise = side * 0.1 * min(d, 0.9) + 0.006 * min(d, 1.6)
  return height(s) - 0.012 * (1 - ease(d, 0, 0.2)) + rise + ripple * (0.007 + 0.008 * side) * ease(d, 0, 0.5)
}

const DT = 1 / 60
const GRAVITY = 20
const DRAG = 0.011
const MOVING = 2
const DAMP = 1
const REST = 8 // steps between updates of snow that only dries
// Decay per step: foam afloat in deep and thin water, settled foam, moisture.
const DEEP = exp(-DT / 0.55)
const THIN = exp(-DT / 1.15)
const SETTLED = exp(-DT / 4.2)
const DRYING = exp(-DT / 18)
const FILM = 0.005 // thinner than this clings to the snow

/** Height, foam and moisture on the snow, advanced in step with the pond. */
export function createShoreField() {
  const size = cols * cells
  const bed = new Float32Array(size)
  const depth = new Float32Array(size)
  const speed = new Float32Array(size) // across the face towards the next cell
  const froth = new Float32Array(size)
  const stranded = new Float32Array(size)
  const wet = new Float32Array(size)
  const slide = new Float32Array(cols)
  const push = new Float32Array(cols)
  const setup = new Float32Array(cols)
  const awake = new Uint8Array(cols)
  const changed = new Uint8Array(cols)
  const probe = new Float32Array(cols * 2)
  const bytes = new Uint8Array(size * 4)
  const last = new Uint8Array(cols)
  for (let c = 0; c < cols; c++) {
    const [px, ps] = shorePoint(c + 0.5, -0.8)
    probe[2 * c] = px
    probe[2 * c + 1] = ps
    const onBank = c < BANK || (c >= RIGHT && c < RIGHT + BANK)
    last[c] = onBank ? bankCells : cells
    for (let k = 0; k < cells; k++)
      bed[c * cells + k] = shoreGround(...shorePoint(c + 0.5, from + (k + 0.5) * dx))
  }

  function column(c, level) {
    const o = c * cells
    const n = last[c]
    depth[o] = max(0, level - bed[o])
    let before = 0
    for (let k = 0; k < n - 1; k++) {
      const i = o + k
      let u = speed[i]
      const left = bed[i] + depth[i]
      const right = bed[i + 1] + depth[i + 1]
      const drop = left - right
      const upwind = u > 0 || (u === 0 && drop > 0) ? depth[i] : depth[i + 1]
      const old = u
      if (upwind < 0.0008) u = 0
      else {
        // Carry momentum up the slope, so a bore overshoots the still level.
        const next = k < n - 2 ? speed[i + 1] : 0
        const advect = u + before > 0 ? 0.5 * (u + before) * (u - before) : 0.5 * (u + next) * (next - u)
        u += (DT / dx) * (GRAVITY * drop - advect)
        u /= 1 + (DT * DRAG * abs(u)) / max(upwind, 0.004)
        u = max(-5.5, min(5.5, u))
      }
      speed[i] = u
      before = old
    }
    let inflow = 0
    let run = 0
    let wetCells = 0
    let moving = false
    let damp = false
    for (let k = 0; k < n; k++) {
      const i = o + k
      const u = k < n - 1 ? speed[i] : 0
      const donor = u > 0 ? depth[i] : k < n - 1 ? depth[i + 1] : 0
      const flow = max(-0.8, min(0.8, (u * DT) / dx)) * donor
      const h = depth[i] + inflow - flow
      inflow = flow
      // Loose snow drinks the thin sheet.
      const dry = bed[i] > 0 ? 0.0045 * DT : 0
      depth[i] = max(0, h - dry)
    }
    for (let k = 1; k < n; k++) {
      const i = o + k
      const h = depth[i]
      const u = 0.5 * (speed[i] + speed[i - 1])
      const squeeze = max(0, speed[i - 1] - speed[i])
      const from0 = u > 0 ? froth[i - 1] : k < n - 1 ? froth[i + 1] : 0
      let c0 = froth[i] + min(0.9, (abs(u) * DT) / dx) * (from0 - froth[i])
      if (h > 0.0008) {
        const churn = ease(abs(u), 0.16, 0.85) * (0.35 + 0.65 * ease(squeeze, 0.02, 0.35))
        c0 += (1 - c0) * 0.139 * churn
        run += u
        wetCells++
      }
      c0 *= h > 0.05 ? DEEP : THIN
      // The sheet slips back faster than its bubbles. They settle on the snow
      // and drain, until the next wash floats them off.
      if (bed[i] > -0.02) {
        if (h < FILM) {
          stranded[i] = max(stranded[i], 0.92 * c0)
          c0 *= 0.9
        } else if (h > 0.014) stranded[i] *= 0.85
        stranded[i] *= SETTLED
        wet[i] = h > 0.0015 ? min(1, wet[i] + 0.2) : wet[i] * DRYING
        if (h > 0.0025 || abs(u) > 0.02) moving = true
        else if (wet[i] > 0.02) damp = true
      }
      froth[i] = c0
    }
    slide[c] += wetCells ? max(-1.2, min(1.2, run / wetCells)) * DT : -slide[c] * DT
    return moving ? MOVING : damp ? DAMP : 0
  }

  // Nothing flows any more. The snow only dries, which needs few steps.
  function dry(c) {
    const o = c * cells
    let damp = 0
    for (let i = o + 1; i < o + last[c]; i++) {
      wet[i] *= DRYING ** REST
      stranded[i] *= SETTLED ** REST
      froth[i] = speed[i] = 0
      if (bed[i] > 0) depth[i] = 0
      if (wet[i] > 0.02) damp = DAMP
    }
    if (!damp) for (let i = o; i < o + last[c]; i++) wet[i] = stranded[i] = 0
    return damp
  }

  let elapsed = 0
  /**
   * One 60 Hz step at physics tick `t`, after the pond's waves have moved.
   * @param {{ level: (x: number, s: number) => number }} source wave height
   */
  function step(source, t, r) {
    const pose = r?.exitAt && t >= r.exitAt && t <= r.exitAt + 0.4 * HZ ? pondPoseAt(r, t) : null
    if (pose) {
      // The skis leave, the water they were pushing does not stop: the bow wave
      // climbs the ramp and a tongue is dragged along under the ski.
      const age = (t - r.exitAt) / HZ
      const power = 0.034 * min(1, pose.v / 11) * exp(-age * 5)
      const middle = BANK + FAN + (pose.x + W) * DENSITY
      const under = min(cells - 4, floor((pose.s - EXIT - from) / dx))
      for (let c = max(BANK, floor(middle - 16)); c <= min(RIGHT, ceil(middle + 16)); c++) {
        const q = (c + 0.5 - middle) / DENSITY
        push[c] += power * exp((-q * q) / 2.2)
        // Taper the tongue off well inside the strip.
        const drag = exp((-q * q) / 0.5) * exp(-age * 4) * (1 - ease(pose.s - EXIT, 0.9, 3))
        if (drag < 0.05) continue
        for (let k = 2; k <= under; k++) {
          const i = c * cells + k
          if (k > under - 5) depth[i] += 0.0045 * drag
          speed[i] = max(speed[i], 0.4 * pose.v * drag * (1 - ease(k * dx, 1.2, 3.4)))
          froth[i] = max(froth[i], 0.8 * drag)
        }
        awake[c] = MOVING
      }
    }
    for (let c = 0; c < cols; c++) {
      // A train of waves piles water up against the shore between its crests.
      const wave = source.level(probe[2 * c], probe[2 * c + 1])
      setup[c] = max(setup[c] * 0.95, (last[c] === bankCells ? 2.6 : 1.6) * abs(wave))
      const level = max(-0.1, min(0.16, 1.4 * wave + setup[c] + push[c]))
      push[c] *= 0.86
      const quiet = abs(level) < 0.0012
      if (quiet && awake[c] !== MOVING) {
        if (!awake[c] || (elapsed + c) % REST) continue
        awake[c] = dry(c)
        changed[c] = 1
        continue
      }
      const next = column(c, level)
      awake[c] = quiet ? next : MOVING
      changed[c] = 1
    }
    // Neighbouring tongues level out along the shore.
    for (let c = 0; c < cols; c++) {
      const d = (c + 1) % cols
      if (awake[c] !== MOVING && awake[d] !== MOVING) continue
      // Shear between columns would draw the foam out into threads.
      const shear = (slide[c] - slide[d]) * 0.2
      slide[c] -= shear
      slide[d] += shear
      const n = min(last[c], last[d])
      for (let k = 2; k < n; k++) {
        const i = c * cells + k,
          j = d * cells + k
        const slope = bed[i] + depth[i] - bed[j] - depth[j]
        const donor = slope > 0 ? depth[i] : depth[j]
        if (donor < 0.0008) continue
        const flow = max(-0.2, min(0.2, slope * 4)) * donor
        depth[i] -= flow
        depth[j] += flow
        if (abs(flow) > 0.0001) awake[c] = awake[d] = MOVING
      }
    }
    elapsed++
  }

  /** Encode the columns that changed. Returns false when none did. */
  function pack() {
    let dirty = false
    for (let c = 0; c < cols; c++) {
      if (!changed[c]) continue
      changed[c] = 0
      dirty = true
      for (let i = c * cells; i < (c + 1) * cells; i++) {
        bytes[4 * i] = min(255, 255 * sqrt(depth[i] / SHORE.depth) + 0.5)
        bytes[4 * i + 1] = 255 * wet[i] + 0.5
        bytes[4 * i + 2] = 255 * froth[i] + 0.5
        bytes[4 * i + 3] = 255 * stranded[i] + 0.5
      }
    }
    return dirty
  }
  function reset() {
    for (const a of [speed, froth, stranded, wet, slide, push, setup, awake]) a.fill(0)
    for (let i = 0; i < size; i++) depth[i] = max(0, -bed[i])
    elapsed = 0
    changed.fill(1)
  }
  reset()
  return { bytes, slide, depth, speed, bed, wet, froth, stranded, step, pack, reset }
}
