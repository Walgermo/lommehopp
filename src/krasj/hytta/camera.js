import { impactField, recentImpacts } from '../impact-field.js'
import { ROOF_CUT, ERUPT, APEX, chimneyPosition } from './chimney.js'
import { MathUtils, Vector3 } from 'three/webgpu'
import { HZ, LIP, ground } from './physics.js'
import { BODY_HEIGHT, SKI_LENGTH } from './scale.js'
import { OBJECTS } from './layout.js'
import { applyKnock, knocks, still } from '../../crash-camera.js'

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

const chain = impactField()

// Let a wave of breakage pull the lens up and back.
function revealChain(camera, r, focus, portrait, side, age, end) {
  const reveal = ease(age, 0.19, 0.68) * (1 - end) * (1 - ease(r.s, 41, 47))
  if (!reveal) return
  const { weight, x, s } = recentImpacts(r, HZ, chain)
  if (weight <= 2) return
  const open = reveal * ease(weight, 2, 18)
  const reach = ease(weight, 7, 66)
  // Look back along the banquet in portrait and across it in landscape.
  // Move towards the centre aisle on a side line, clear of the walls.
  const wide = 1.55 + 2.28 * reach
  // Turn away from the back wall before closing in on fast hearth approaches.
  const reverse = ease(age, 0.32, 0.78) * (1 - ease(age, 1.08, 2.12)) * (1 - ease(r.s, 40, 46))
  const eye = camera.position
  eye.x = MathUtils.lerp(eye.x, clamp(r.x + side * wide * (1 - 0.45 * portrait * reverse), -9.57, 9.57), open)
  eye.y = MathUtils.lerp(eye.y, min(5.78, r.y + 0.86 * wide + 0.55), open)
  eye.z = MathUtils.lerp(eye.z, -r.s - wide * ((0.94 + 0.33 * portrait) * reverse - 0.35), open)
  const bias = (0.245 - portrait * 0.105) * wide * open
  const dx = x - r.x
  const ds = s - r.s
  const scale = bias / max(wide, hypot(dx, ds))
  focus.x += dx * scale
  focus.z -= ds * scale
  focus.y += open * 0.16
  camera.fov += open * (12 + 3 * portrait)
}

// A continuous dolly from the bindings out to the spreading chain and back
// to the toy. Anchor the arc to the first impact so a ricochet can't flip
// the camera across the skier. Derive inertia from the fixed-step trail,
// keeping the same composition at any refresh rate and when seeking.
function track(camera, r, focus, portrait, end, { side, age }) {
  const arc = ease(age, 0, 0.24)
  const reveal = ease(age, 0.16, 0.76)
  const coast = ease(age, 1.05, 2.65)
  const slide = skid(r)
  // The trail already contains the next tick during sub-frame playback.
  // Interpolate both ends of the chord so the lens never steps during slow motion.
  const a = r.trail.at(-10)
  const b = r.trail.at(-9)
  const mix = clamp(r.tick - a.tick - 8, 0, 1)
  const speed = ease(hypot(r.v, r.vx), 0, 14)
  const lateral = clamp((r.x - MathUtils.lerp(a.x, b.x, mix)) * 0.75, -0.55, 0.55)
  const lag = clamp((MathUtils.lerp(a.y, b.y, mix) - r.y) * 0.25, -0.07, 0.085)
  // Sweep alongside the skier to see the chain spreading behind them.
  // Ease back to the rear quarter before reaching the hearth.
  const crane = reveal * (1 - coast) * (1 - ease(r.s, 42, 47))
  const angle = (side * (0.86 + 1.29 * crane) - lateral * 0.42) * arc
  const distance =
    SKI_LENGTH * (2.99 - 0.57 * arc + 2.95 * crane + 1.04 * coast - 1.05 * end + portrait * 0.28)
  const x = clamp(r.x + distance * sin(angle), -9.57, 9.57)
  const back = distance * cos(angle)
  const height = BODY_HEIGHT * (3 - 0.95 * arc + 4.35 * crane + 0.74 * coast - 1.61 * end)
  // Start at the exact chase pose, even when a hit happens in the sill.
  const blend = ease(age, 0, 0.095)
  if (blend < 1) chase(camera, r, focus, portrait, end, false, false)
  const eye = camera.position
  eye.set(
    MathUtils.lerp(eye.x, x, blend),
    MathUtils.lerp(eye.y, min(5.78, r.y + height + lag * arc), blend),
    MathUtils.lerp(eye.z, -max(18.03, r.s - back), blend),
  )
  const lead = SKI_LENGTH * (0.22 - 0.55 * crane) * speed * (1 - portrait * 0.72)
  focus.set(
    MathUtils.lerp(focus.x, r.x + lateral * 0.055 * speed, blend),
    MathUtils.lerp(focus.y, r.y + BODY_HEIGHT * (0.81 - 0.24 * arc - 0.31 * slide), blend),
    MathUtils.lerp(focus.z, -r.s - lead, blend),
  )
  const fov = 54 - 11 * arc + 6 * reveal - 7 * end + 12 * portrait
  // Preserve horizontal space for the spinning ski on tall screens.
  const horizontal = Math.tan(MathUtils.degToRad(17)) / camera.aspect
  camera.fov = MathUtils.lerp(
    camera.fov,
    max(fov, min(95, MathUtils.radToDeg(2 * Math.atan(horizontal)))),
    blend,
  )
  revealChain(camera, r, focus, portrait, side, age, end)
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

// Back away from the rider towards the room while the crate fires, keeping
// the barrage and the ceiling where the shells burst in the frame.
const barrage = new Vector3()
function watchFireworks(camera, focus, show, portrait) {
  const w = show?.weight ?? 0
  if (w <= 0) return
  const o = show.focus
  const aim = show.aim
  // Watch from the side of the barrage: the burning crate at one edge of
  // the frame, the shells bursting under the rafters across the room.
  const reach = 5.2 + 1.6 * portrait
  let side = 1
  const cx = o.x + aim.x * 2.4,
    cz = o.z + aim.z * 2.4
  // Pick the side with more room between the barrage and the log walls.
  if (Math.abs(cx + aim.z * reach) > Math.abs(cx - aim.z * reach)) side = -1
  barrage.set(
    clamp(cx + side * aim.z * reach - aim.x * 1.6, -9.2, 9.2),
    1.6 + 0.6 * portrait,
    clamp(cz - side * aim.x * reach - aim.z * 1.6, -48.6, -18.8),
  )
  if (Math.abs(barrage.x) < 2.9) barrage.z = Math.max(barrage.z, -47.9)
  camera.position.lerp(barrage, w)
  barrage.set(cx, 2.3, cz)
  focus.lerp(barrage, w)
  camera.fov = MathUtils.lerp(camera.fov, 66 + 12 * portrait, w)
}

// A campaign delivery can be claimed while the chain is still running.
// Keep the skier in the foreground as the camera pulls back to the fireworks.
function watchDelivery(camera, focus, show, portrait, r) {
  if (!show?.weight) return
  const dx = show.focus.x - r.x
  const dz = show.focus.z + r.s
  // A glancing blow can send the skier behind the crate or against a wall.
  // Stay on the tracking shot until both subjects are ahead of the lens.
  const w = show.weight * ease(-dz - Math.abs(dx), 0, 3)
  if (!w) return
  const length = hypot(dx, dz)
  const back = 1.1 + 0.36 * portrait
  barrage.set(
    clamp(r.x - (dx / length) * back, -9.2, 9.2),
    r.y + 0.58,
    clamp(-r.s - (dz / length) * back, -47.9, -18.8),
  )
  camera.position.lerp(barrage, w)
  barrage.set(r.x + (dx / length) * 0.4, r.y + 0.3, -r.s + (dz / length) * 0.4)
  focus.lerp(barrage, w)
  camera.fov = MathUtils.lerp(camera.fov, 61 + 14 * portrait, w)
}

const blow = still()
const MATERIAL = { wood: 'wood', metal: 'metal', glass: 'glass', ceramic: 'glass', food: 'soft', fabric: 'cloth' }
const felt = { material: 'wood', force: 0, side: 1 }
// Chain reactions across the room do not reach the lens.
function describe(event) {
  if (event.source >= 0) return null
  const object = OBJECTS[event.id]
  felt.material = MATERIAL[object.material] ?? 'wood'
  felt.force = min(1, 0.3 + object.points / 600)
  felt.side = event.vx < 0 ? 1 : -1
  return felt
}

export function follow({ camera, reduced, fireworks, keepRider }, r, phase, focus, shot) {
  const portrait = 1 - ease(camera.aspect, 0.55, 1.4)
  if (r.chimneyAt) return chimneyShot(camera, r, focus, portrait, reduced)
  const end = r.finishAt ? ease((r.tick - r.finishAt) / HZ, 0.08, 0.78) : 0
  if (reduced || !shot || shot.kind === 'chase')
    chase(camera, r, focus, portrait, end, phase === 'replay' && !reduced, reduced)
  else track(camera, r, focus, portrait, end, shot)
  if (keepRider) watchDelivery(camera, focus, fireworks, portrait, r)
  else watchFireworks(camera, focus, fireworks, portrait)
  // When a chair back passes the lens, clip it before it fills the frame.
  // Keep a full ski length of foreground even in the shortest finish shot.
  const margin = min(camera.position.y * 0.6, camera.position.distanceTo(focus) * 0.5)
  camera.near = max(0.015, ease(r.s, 16, 19) * margin)
  camera.lookAt(focus)
  if (!reduced) {
    camera.rotateZ(-0.022 * r.lean)
    // What the toy runs into sets how the lens shakes. A landing or
    // a bare wall has no object and keeps the plain jolt.
    if (knocks(blow, r, HZ, describe)) applyKnock(camera, blow, BODY_HEIGHT / 1.55)
    else {
      const t = r.tick / HZ
      const shock = r.shock ** 2
      camera.fov += 2.4 * shock
      camera.rotateZ(0.032 * shock * sin(57 * t))
      camera.rotateX(0.014 * shock * cos(67 * t))
      camera.rotateY(0.01 * shock * sin(39 * t))
    }
  }
  camera.updateProjectionMatrix()
  camera.updateMatrixWorld()
}
