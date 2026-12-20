import { ROOF_CUT, ERUPT, APEX, chimneyPosition } from './chimney.js'
import { expanded } from './profile.js'
import { MathUtils } from 'three/webgpu'
import { HZ, LIP, ground } from './physics.js'
import { BODY_HEIGHT, SKI_LENGTH } from './scale.js'

const { smoothstep: ease, clamp } = MathUtils
const { max, min, sin, cos, hypot } = Math

export function skid(r) {
  return r.slideAt ? ease((r.tick - r.slideAt) / HZ, 0, 0.36) : 0
}

// The sled carrying the lens rides with the toy, but its pitch follows a
// long chord of the slope. A ski-length sample would amplify every ripple.
function chase(camera, r, focus, portrait, end, replay, reduced) {
  const room = ease(r.s, LIP + 1, 20)
  const speed = reduced ? 0 : ease(r.speed, 7, 26) * (1 - room)
  const grade =
    r.s > LIP ? 0 : max(0, (ground(r.s - 4, 0) - ground(r.s + 5, 0)) / 9) * (1 - ease(r.s, LIP - 4, LIP))
  const back = (SKI_LENGTH * (2.24 - 0.36 * speed + 0.2 * portrait + 0.75 * room)) / hypot(1, grade)
  const station = r.s - back
  // Keep the live lens on the ski axis. A replay sweeps in from the side.
  const offset = replay ? SKI_LENGTH * (1 - ease(r.s, -20, 8)) : 0
  // Drop close to the binding in the compression to keep the sill in view.
  const tuck = ease(r.s, -10, 7) * (1 - room)
  const eye = BODY_HEIGHT * (1.9 + 1.1 * room - tuck - 0.6 * end)
  camera.position.set(
    r.x - offset,
    max(ground(station, r.x - offset) + 0.052, r.y + grade * back + eye),
    -station,
  )
  focus.set(
    r.x,
    r.y + BODY_HEIGHT * (0.81 - 0.48 * skid(r)),
    -r.s - SKI_LENGTH * (0.22 + 0.28 * grade) * (1 - end),
  )
  camera.fov = (reduced ? 55 : 46 + 12 * speed + 8 * room - 5 * end) + portrait * 11
}

// Track from the side at place-setting height. Pull out to see the
// spreading chain, then settle at floor level beside the fallen toy.
function track(camera, r, focus, portrait, end, { kind, side, age }) {
  const wide = kind === 'wide'
  const impact = kind === 'impact'
  const u = ease(age, 0, impact ? 0.52 : 1.16)
  // The toy is faster than the tumbling platters. Cross the line on a
  // cut, then track backwards so the wreckage stays behind the helmet.
  if (expanded && wide) {
    const radius = SKI_LENGTH * (5.5 + 1.8 * u)
    const arc = 0.79 - 0.55 * u
    const x = clamp(r.x + side * radius * sin(arc), -9.57, 9.57)
    camera.position.set(x, min(5.7, r.y + 0.65 + 0.42 * u), -min(47.85, r.s + radius * cos(arc)))
    focus.set(r.x, r.y + BODY_HEIGHT * 0.68, -r.s + 0.18)
    camera.fov = 48 + portrait * 16
    return
  }
  const arm = impact ? 2.73 + 1.28 * u : wide ? 5.7 : 3.95 - 1.52 * end
  const angle = impact ? 1.21 - 0.54 * u : wide ? 0.67 - 0.45 * u : 0.43 + 0.59 * u
  const radius = SKI_LENGTH * (arm + portrait * 0.52)
  const x = clamp(r.x + side * radius * sin(angle), -9.57, 9.57)
  // Spend any lateral distance lost at a wall behind the toy instead.
  const back = Math.sqrt(max(0, radius ** 2 - (x - r.x) ** 2))
  const station = max(18.33, r.s - back)
  const height = impact ? 1.34 + 1.26 * u : wide ? 5.4 : 2.44 - 1.58 * end
  camera.position.set(x, min(5.78, r.y + SKI_LENGTH * height), -station)
  const lead = SKI_LENGTH * (1 - end) * (1 - portrait * 0.87) * (wide ? 0.97 : 0.37)
  focus.set(r.x, r.y + BODY_HEIGHT * (0.54 - 0.29 * skid(r)), -r.s - lead)
  camera.fov = (impact ? 44 + 5 * u : wide ? 47 : 47 - 7 * end) + portrait * 12
  // Preserve horizontal space for the spinning ski on tall screens.
  const horizontal = Math.tan(MathUtils.degToRad(17)) / camera.aspect
  camera.fov = max(camera.fov, min(95, MathUtils.radToDeg(2 * Math.atan(horizontal))))
}

function chimneyShot(camera, r, focus, portrait, reduced) {
  const t = (r.tick - r.chimneyAt) / HZ
  if (t < ROOF_CUT) {
    const rise = ease(t, 0.12, ROOF_CUT)
    camera.position.set(r.x - 0.31, max(0.59, r.y + 0.19), -47.48)
    focus.set(r.x * (1 - 0.27 * rise), r.y + 0.105 + 1.38 * rise, -48.55)
    camera.fov = 43 + 11 * portrait
  } else {
    const u = ease(t, ERUPT, APEX - 0.25)
    const arc = reduced ? 0.72 : 0.78 + 0.55 * u
    const radius = (1.71 - 1.23 * u) * (1 + portrait * 0.16)
    chimneyPosition(t, focus)
    // Let the skier break clear of the rim before the camera catches up.
    // Offset the arc so the first sparks read against the mountains.
    const rise = max(0, focus.y - 11.08)
    focus.y = 11.08 + rise * (0.51 + 0.49 * ease(t, ERUPT, ERUPT + 0.31))
    camera.position.set(focus.x - radius * sin(arc), focus.y + 0.29 - 0.401 * u, focus.z + radius * cos(arc))
    focus.y += 0.09 - 0.065 * u
    camera.fov = 48 - 6 * u + 15 * portrait
  }
  camera.near = 0.015
  camera.lookAt(focus)
  // Leave room below the rider for the portrait score card.
  camera.rotateX(-0.32 * (1 - ease(camera.aspect, 0.74, 0.8)) * ease(t, APEX, APEX + 0.42))
  camera.updateProjectionMatrix()
  camera.updateMatrixWorld()
}

export function follow({ camera, reduced }, r, phase, focus, shot) {
  const portrait = 1 - ease(camera.aspect, 0.55, 1.4)
  if (r.chimneyAt) return chimneyShot(camera, r, focus, portrait, reduced)
  const end = r.finishAt ? ease((r.tick - r.finishAt) / HZ, 0.08, 0.78) : 0
  if (reduced || !shot || shot.kind === 'chase')
    chase(camera, r, focus, portrait, end, phase === 'replay' && !reduced, reduced)
  else track(camera, r, focus, portrait, end, shot)
  // When a chair back passes the lens, clip it before it fills the frame.
  // Keep a full ski length of foreground even in the shortest finish shot.
  const margin = min(camera.position.y * 0.6, camera.position.distanceTo(focus) * 0.5)
  camera.near = max(0.015, ease(r.s, 16, 19) * margin)
  camera.lookAt(focus)
  if (!reduced) {
    const t = r.tick / HZ
    const shock = r.shock ** 2
    camera.fov += 2.4 * shock
    camera.rotateZ(0.032 * shock * sin(57 * t) - 0.022 * r.lean)
    camera.rotateX(0.014 * shock * cos(67 * t))
    camera.rotateY(0.01 * shock * sin(39 * t))
  }
  camera.updateProjectionMatrix()
  camera.updateMatrixWorld()
}
