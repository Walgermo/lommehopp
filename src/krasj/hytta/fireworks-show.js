// The fireworks crate's show, as pure data. Physics, rendering and sound
// all read the same seeded script, so a replay or a film link sets off the
// identical rockets. Times are seconds after ignition, positions are world
// metres with s pointing into the room (z = -s), like the props.
import { FIREWORKS } from './layout.js'

// Keep the run open until the last star shell has burst. Smoke and the
// burning crate carry on afterwards on the presentation clock.
export const HOLD = 6
export const BURN = 14
export const CEILING = 6.55
const WALL = 9.68
const BACK = 49.55
const HEARTH = 48.15
const FRONT = 18.25
const GRAVITY = 9.81
const STEP = 1 / 120

function random(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// Linear colour, chosen well above 1 so the lens bloom catches the stars.
export const COLOURS = {
  red: [5.2, 0.42, 0.16],
  green: [0.5, 4.4, 0.62],
  gold: [5.4, 2.6, 0.62],
  blue: [0.55, 1.15, 5.6],
  violet: [3.4, 0.75, 5.2],
  silver: [4.2, 4.3, 4.6],
}
const palette = ['red', 'gold', 'green', 'blue', 'violet', 'silver', 'gold', 'red']
const types = ['peony', 'crackle', 'peony', 'willow', 'ring', 'strobe', 'peony', 'crackle']

// Keep a point inside the timber box. Each crossing reflects the motion and
// returns how much speed the comet keeps after the knock.
function contain(p, v) {
  let bounced = false
  if (p[1] > CEILING) {
    p[1] = 2 * CEILING - p[1]
    v[1] = -Math.abs(v[1]) * 0.42
    bounced = true
  }
  if (p[1] < 0.05) {
    p[1] = 0.1 - p[1]
    v[1] = Math.abs(v[1]) * 0.36
    v[0] *= 0.8
    v[2] *= 0.8
    bounced = true
  }
  if (Math.abs(p[0]) > WALL) {
    p[0] = Math.sign(p[0]) * (2 * WALL - Math.abs(p[0]))
    v[0] *= -0.48
    bounced = true
  }
  const back = Math.abs(p[0]) < 2.7 && p[1] < 2.4 ? HEARTH : BACK
  if (p[2] > back) {
    p[2] = 2 * back - p[2]
    v[2] *= -0.48
    bounced = true
  }
  if (p[2] < FRONT) {
    p[2] = 2 * FRONT - p[2]
    v[2] *= -0.48
    bounced = true
  }
  return bounced
}

// The crate rocks over in the direction it was struck. Everything leaving
// the tubes is tilted with it, so a hard hit sends the barrage sideways.
export function tipping(event) {
  const along = Math.hypot(event.vx, event.v)
  const lean = Math.min(0.42, 0.14 + along * 0.025)
  const heading = along > 0.01 ? Math.atan2(event.vx, event.v) : 0.4
  return { lean, heading, slide: Math.min(0.55, 0.12 + along * 0.03) }
}

// Rotate a direction about the horizontal axis normal to the heading.
function tilt(d, { lean, heading }) {
  const hx = Math.sin(heading),
    hs = Math.cos(heading)
  const c = Math.cos(lean),
    s = Math.sin(lean)
  // Component along the heading picks up the vertical, and vice versa.
  const along = d[0] * hx + d[2] * hs
  const up = d[1]
  const nextAlong = along * c + up * s
  const nextUp = up * c - along * s
  return [d[0] + (nextAlong - along) * hx, nextUp, d[2] + (nextAlong - along) * hs]
}

const cache = new Map()

/**
 * The show for one ignition. Shots carry a sampled flight path (x, y, s at
 * 120 Hz) and the shell burst that ends it.
 * @param {{ tick: number, vx: number, v: number }} event
 */
export function fireworksShow(event) {
  const key = event.tick + ':' + event.vx.toFixed(3) + ':' + event.v.toFixed(3)
  if (cache.has(key)) return cache.get(key)
  const rand = random(0x5eed ^ event.tick)
  const tip = tipping(event)
  const origin = [
    FIREWORKS.x + Math.sin(tip.heading) * tip.slide,
    FIREWORKS.h * 0.9,
    FIREWORKS.s + Math.cos(tip.heading) * tip.slide,
  ]
  const shots = []
  let at = 0.16
  for (let i = 0; i < 22; i++) {
    // Two of the tubes were knocked flat. They skitter across the boards.
    const skitter = i === 4 || i === 13
    const spread = skitter ? 1.35 : 0.2 + rand() * 0.42
    const around = rand() * Math.PI * 2
    let d = [Math.sin(spread) * Math.cos(around), Math.cos(spread), Math.sin(spread) * Math.sin(around)]
    if (!skitter) d = tilt(d, tip)
    const speed = skitter ? 7 + rand() * 3 : 13.5 + rand() * 6
    const tube = [(rand() - 0.5) * 0.4, 0, (rand() - 0.5) * 0.3]
    const p = [origin[0] + tube[0], origin[1] + (skitter ? -0.3 : 0), origin[2] + tube[2]]
    const v = [d[0] * speed, d[1] * speed, d[2] * speed]
    const fuse = skitter ? 1.5 + rand() * 0.4 : 0.62 + rand() * 0.55
    const path = []
    const bounces = []
    for (let t = 0; t <= fuse; t += STEP) {
      path.push(p[0], p[1], p[2])
      // Thrust for the first half second, then coast with air drag.
      const thrust = t < 0.45 ? 9 : 0
      const len = Math.hypot(v[0], v[1], v[2]) || 1
      const drag = 0.16 * len
      for (let k = 0; k < 3; k++)
        v[k] += ((thrust / len - drag / len) * v[k] - (k === 1 ? GRAVITY : 0)) * STEP
      for (let k = 0; k < 3; k++) p[k] += v[k] * STEP
      // A flat tube scrapes along the floor, kicking up and down.
      if (skitter && p[1] < 0.12) v[1] = Math.abs(v[1]) * 0.5 + 0.6
      if (contain(p, v)) bounces.push(t)
    }
    const colour = palette[((i * 5 + rand() * 3) | 0) % palette.length]
    const type = skitter ? 'crackle' : types[((i * 3 + rand() * 2) | 0) % types.length]
    shots.push({
      at,
      fuse,
      skitter,
      path,
      bounces,
      burst: {
        x: p[0],
        y: p[1],
        s: p[2],
        vx: v[0] * 0.25,
        vy: v[1] * 0.25,
        vs: v[2] * 0.25,
      },
      colour,
      second: palette[(i * 7 + 3) % palette.length],
      type,
      size: skitter ? 0.55 : 0.8 + rand() * 0.45,
      seed: (rand() * 1e9) | 0,
    })
    // The cake fires in short volleys with a gap to reload the next row.
    at += i % 6 === 5 ? 0.5 + rand() * 0.2 : 0.11 + rand() * 0.17
  }
  // Squeeze the barrage inside the hold, so no shell bursts after the result card.
  const end = HOLD - 0.4
  const k = Math.min(1, ...shots.map((s) => (end - s.fuse) / s.at))
  for (const s of shots) s.at *= k
  // The mean heading of the shells, for the camera to look along.
  let ax = 0,
    as = 0
  for (const shot of shots) {
    ax += shot.burst.x - origin[0]
    as += shot.burst.s - origin[2]
  }
  const norm = Math.hypot(ax, as) || 1
  const show = { origin, tip, shots, aim: [ax / norm, as / norm] }
  cache.set(key, show)
  if (cache.size > 8) cache.delete(cache.keys().next().value)
  return show
}

/** Position along a sampled flight path. Writes into out = [x, y, s]. */
export function along(shot, t, out) {
  const n = shot.path.length / 3
  const f = Math.min(n - 1, Math.max(0, t / STEP))
  const i = Math.min(n - 2, Math.floor(f))
  const u = f - i
  for (let k = 0; k < 3; k++) out[k] = shot.path[i * 3 + k] * (1 - u) + shot.path[i * 3 + 3 + k] * u
  return out
}

/** The ignition event in a run, or null. */
export function ignition(r) {
  if (!r.fireworksAt) return null
  for (let i = r.events.length - 1; i >= 0; i--) if (r.events[i].id === FIREWORKS.id) return r.events[i]
  return null
}

function fold(v, lo, hi) {
  if (v > hi) return hi - (v - hi) * 0.4
  if (v < lo) return lo + (lo - v) * 0.4
  return v
}

// Clamp a free star to the room after a bounce, for the burst sparks.
// Writes into out = [x, y, s], so the per-frame star loops allocate nothing.
export function roomFold(x, y, s, out = [0, 0, 0]) {
  const back = Math.abs(x) < 2.7 && y < 2.4 ? HEARTH : BACK
  out[0] = fold(x, -WALL, WALL)
  out[1] = fold(y, 0.03, CEILING)
  out[2] = fold(s, FRONT, back)
  return out
}
