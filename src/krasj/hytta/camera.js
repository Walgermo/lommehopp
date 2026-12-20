import { MathUtils } from 'three/webgpu'
import { HZ, ground } from './physics.js'
import { OBJECTS } from './layout.js'

const { smoothstep: ease, lerp, clamp } = MathUtils
const { abs, max, min, sin, cos } = Math
const fixture = (name) => OBJECTS.find((o) => o.kind === name)
const tree = fixture('juletre')
const chandelier = fixture('chandelier')
const tv = fixture('television')
const bell = fixture('bell')

export function skid(r) {
  return r.slideAt ? ease((r.tick - r.slideAt) / HZ, 0, 0.36) : 0
}

// Sample several metres of snow. Following the exact grain of the slope
// with the lens would shake the horizon even on a perfectly straight run.
function slope(s, x) {
  return (ground(s - 1.7, x) + 2 * ground(s, x) + ground(s + 1.7, x)) / 4
}

function chase(camera, r, focus, portrait, end, replay, reduced) {
  const room = ease(r.s, 15, 24)
  const speed = reduced ? 0 : ease(r.speed, 7, 26) * (1 - room)
  const back = 4.6 + 1.1 * portrait - 0.62 * speed
  const station = r.s - back
  // Keep the live lens dead behind the skier. Replays start alongside
  // the slope and come back onto the ski axis before the jump.
  const offset = replay ? 2.8 * (1 - ease(r.s, -20, 8)) : 0
  const span = 4.2 + 4.55 * ease(station, 18.5, 22)
  const x = clamp(r.x - offset, -span, span)
  const snow = slope(r.s, r.x)
  const lip = ease(r.s, 7, 14) * (1 - room)
  const high = snow + 2.8 + room + 0.62 * max(0, r.y - snow) - end
  const h = max(slope(station, x) + 1.58 - 0.34 * speed, min(high, max(5.05, snow + 3)))
  camera.position.set(x, h, -station)
  focus.set(
    r.x,
    lerp(snow, r.y, ease(r.s, 9, 14)) + 1.16 + 0.14 * lip - 0.44 * skid(r) - 0.28 * end,
    -r.s - 1.05 + 0.9 * end,
  )
  camera.fov = 53 + portrait * 12 + 14 * speed + 7 * room - 6 * end
}

// Pull back from a side-on impact to a three-quarter view, then use a
// moving overhead shot to reveal the chain. Keep the last slide close.
function track(camera, r, focus, portrait, end, { kind, side, age }) {
  const wide = kind === 'wide'
  const impact = kind === 'impact'
  const u = ease(age, 0, impact ? 0.52 : 1.16)
  const arm = impact ? 3.4 + 0.8 * u : wide ? 5.3 : 4.6 - u * 0.84
  const angle = impact ? 1.15 - 0.52 * u : wide ? 0.65 - 0.45 * u : 0.37 + 0.59 * u
  const radius = arm + portrait * 1.55
  const x = clamp(r.x + side * radius * sin(angle), -8.52, 8.52)
  // If a wall limits the lateral dolly, spend the remaining distance
  // behind the rider instead. Keep the lens clear of the entry casements.
  const back = Math.sqrt(max(0, radius ** 2 - (x - r.x) ** 2))
  const debris = ease(abs(r.x), 1.2, 3.1)
  const station = max(19.62 + 1.19 * debris, r.s - back)
  const h = impact ? 2.22 + 1.08 * u : wide ? 5.62 : 3.09 - 1.29 * end
  camera.position.set(x, min(5.78, h + 0.6 * r.y), -station)
  const lead = (1 - end) * (1 - portrait * 0.87) * (wide ? 1.25 : 0.46)
  focus.set(r.x, r.y + 0.94 - 0.42 * skid(r) - 0.19 * end, -r.s - lead)
  camera.fov = (impact ? 51 + 5 * u : wide ? 59 : 52 - 5 * end) + portrait * 18
  // Preserve 38° of horizontal field so the full ski fits on tall phones.
  const horizontal = Math.tan(MathUtils.degToRad(19)) / camera.aspect
  camera.fov = max(camera.fov, min(95, MathUtils.radToDeg(2 * Math.atan(horizontal))))
}

// Stay clear of the pendant, hanging chandelier and the top branches.
// Taper the corrections in space so seeking a replay yields the same shot.
function clearance(position) {
  const station = -position.z
  if (station < 19) return
  const { x } = position
  const near = (cx, s, rad) => 1 - ease(Math.hypot(x - cx, station - s), rad, rad + 4.2)
  const pendant = near(0, 24, 1)
  position.y = lerp(position.y, min(position.y, 4.75), pendant)
  const overhead = near(chandelier.x, chandelier.s, 1.3)
  position.y = lerp(position.y, min(position.y, 3), overhead)
  const branches = near(tree.x, tree.s, 1.48)
  position.y = lerp(position.y, max(position.y, 4.92), branches)
  const screen = near(tv.x, tv.s, 1.6)
  position.y = lerp(position.y, max(position.y, 2.72), screen)
  const chime = near(bell.x, bell.s, 0.9)
  position.y = lerp(position.y, min(position.y, 2.25), chime)
}

export function follow({ camera, reduced }, r, phase, focus, shot) {
  const portrait = 1 - ease(camera.aspect, 0.55, 1.4)
  const end = r.finishAt ? ease((r.tick - r.finishAt) / HZ, 0.08, 0.78) : 0
  if (reduced || !shot || shot.kind === 'chase')
    chase(camera, r, focus, portrait, end, phase === 'replay' && !reduced, reduced)
  else track(camera, r, focus, portrait, end, shot)
  clearance(camera.position)
  camera.lookAt(focus)
  if (!reduced) {
    const t = r.tick / HZ
    const shock = r.shock ** 2
    camera.fov += 3.2 * shock
    camera.rotateZ(0.043 * shock * sin(57 * t) - 0.026 * r.lean)
    camera.rotateX(0.023 * shock * cos(67 * t))
    camera.rotateY(0.014 * shock * sin(39 * t))
  }
  camera.updateProjectionMatrix()
  camera.updateMatrixWorld()
}
