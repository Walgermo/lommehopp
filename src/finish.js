// The ranked simulation ends at the beam. Keep its last sample immutable.
// Only the presentation extends into the level snow apron beyond the gate.
import { EDGE, HILL } from './jump.js'
import * as hill from './physics.js'
const { LENGTH, HZ, clamp, gate } = hill
const { cos, sin, hypot, atan2, abs, max, min } = Math
const smooth = (t) => clamp(t) ** 2 * (3 - 2 * clamp(t))
export const SLOW_AT = LENGTH - 11
export const finishZoom = (s) => smooth((s - SLOW_AT) / (LENGTH - SLOW_AT))
const level = hill.height(gate, LENGTH + 12)
function height(x, s) {
  const d = s - LENGTH - 1.6
  if (d <= 0) return hill.height(x, s)
  const flat = smooth(d / 23)
  return hill.height(x, LENGTH + 1.6 + 10 * Math.tanh(d / 10)) * (1 - flat) + level * flat
}
function slope(x, s) {
  if (s <= LENGTH + 1.5) return hill.slope(x, s)
  const e = 0.05
  return [(height(x + e, s) - height(x - e, s)) / (2 * e), (height(x, s + e) - height(x, s - e)) / (2 * e)]
}
export const raceTerrain = { ...hill, height, slope }
// Start at the same 1/8 SI time as the crossing, then ease out of slow motion.
export function skateTime(seconds) {
  const delta = 1.14 - 0.125 / hill.SECOND
  return seconds * 1.14 - delta * 0.64 * (1 - Math.exp(-seconds / 0.64))
}
export function runoutTime(seconds) {
  // From landing slow motion to the regular half-speed presentation.
  const rate = 0.5 / hill.SECOND
  return seconds * rate - (rate - 0.25) * 0.52 * (1 - Math.exp(-seconds / 0.52))
}
const cache = new WeakMap()
function build(f, { height, slope, gate }) {
  const side = f.x > (gate ?? 0) ? -1 : 1
  let x = f.x,
    s = f.s,
    speed = hypot(f.v, f.vx),
    heading = atan2(f.vx, f.v)
  const states = [f]
  let stopped,
    brake = f.jump ? Infinity : 0
  for (let i = 1; i <= (f.jump ? 10 : 4) * HZ; i++) {
    const t = i / HZ
    if (s >= EDGE + 136 * HILL && brake === Infinity) brake = t
    const turn = smooth((t - brake - 0.075) / 0.88)
    const yaw = f.yaw + (side * 1.5 - f.yaw) * turn
    const [dx, ds] = slope(x, s)
    // A skidding ski has far more resistance across the edge than along it.
    // Project gravity along the run and dissipate speed through snow ploughing.
    const slip = abs(sin(yaw - heading))
    const load = 9.81 / Math.hypot(1, dx, ds)
    const grade = dx * sin(heading) + ds * cos(heading)
    const decel = load * (0.095 + 2.36 * slip + grade) + (f.jump ? 0.006 * speed * speed : 0)
    const next = max(0, speed - decel / HZ)
    heading += (side * slip * min(1, speed / 8) * 0.335) / HZ
    x += (0.5 * (speed + next) * sin(heading)) / HZ
    s += (0.5 * (speed + next) * cos(heading)) / HZ
    speed = next
    if (speed === 0) stopped ??= t
    const vx = speed ? speed * sin(heading) : 0,
      v = speed * cos(heading)
    const force = slip * clamp(speed / 12)
    const release = stopped === undefined ? 0 : smooth((t - stopped) / 0.29)
    const lean = f.lean * (1 - turn) + side * (0.64 * force + 0.11 * turn * (1 - release))
    const pitch = Math.atan(dx * sin(yaw) + ds * cos(yaw))
    const bank = Math.atan(dx * cos(yaw) - ds * sin(yaw))
    const sink =
      (1 - turn) * (f.jump ? 0.012 + (f.sink - 0.012) * Math.exp(-3 * t) : f.sink) +
      turn * 0.022 +
      0.046 * force
    const cut = sink * (0.44 + 1.26 * force)
    states.push({
      ...f,
      x,
      s,
      y: height(x, s),
      v,
      vx,
      vy: speed ? dx * vx + ds * v : 0,
      air: 0,
      trim: 0,
      heading,
      yaw,
      pitch,
      lean,
      roll: f.roll * (1 - turn) + bank * turn - side * 0.17 * force,
      shock: f.shock * Math.exp(-9 * t) + 0.31 * force,
      bed: null,
      edgeDepth: -side * 0.043 * force,
      throwL: cut * (1 + side * 0.83),
      throwR: cut * (1 - side * 0.83),
      sink,
      skid: force,
      spread: slip,
      side,
      stoppedFor: stopped === undefined ? 0 : t - stopped,
    })
    if (stopped !== undefined && t - stopped > 0.63) break
  }
  return states
}
export function slideAt(f, t, terrain = raceTerrain) {
  let states = cache.get(f)
  if (!states) {
    states = build(f, terrain)
    cache.set(f, states)
  }
  return states[min(states.length - 1, Math.round(t * HZ))]
}
