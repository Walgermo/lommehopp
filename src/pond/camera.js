import { MathUtils, Vector3 } from 'three'
import { HZ, ENTRY, EXIT, FINISH, HALF_WIDTH, height } from './physics.js'

const { sin, cos, max } = Math
const { smoothstep: ease, lerp, clamp } = MathUtils

// Lobby / start keep the 17° lift that parks the winter sun in the ridge notch.
// Wide play sits farther back and opens the field so the helmet, body, and
// ski stay on a 1440×900 film with margin. The 16° chase plus this field
// still keeps the winter sun on that film. Compact already has a taller
// portrait field; 10° keeps that skier and sun. Replay and result use the
// same chase.
export const POND_LOBBY_PITCH_DEG = 17
export const POND_CHASE_PITCH_DEG = 16
export const POND_COMPACT_CHASE_PITCH_DEG = 10
export const POND_CHASE_FOV_BOOST = 20
export const POND_CHASE_RANGE = 16

export function pondChasePitchDeg(s, portrait = 0) {
  const start = 1 - ease(s, 0, 14)
  const chase = lerp(POND_CHASE_PITCH_DEG, POND_COMPACT_CHASE_PITCH_DEG, portrait)
  return start * POND_LOBBY_PITCH_DEG + (1 - start) * chase
}

// Derive the shot from the run itself so pausing or seeking a replay doesn't
// change where the camera is. Measure lens height from the slope at the eye,
// never from the sinking ski or the rapidly changing pitch at the shore.
export function framePondCamera(camera, target, r, mode, reduced, width, heightPx, photo) {
  const { x, s, tick } = r
  const portrait = 1 - ease(width / heightPx, 0.52, 1.16)
  const stacked = width < 760 && heightPx > width
  const start = 1 - ease(s, 0, 14)
  const finish = ease(s, EXIT + 2, FINISH)
  const fall = r.crashAt ? ease((tick - r.crashAt) / HZ, 0, 1.35) : 0
  const panel = mode === 'replay' ? 0 : mode === 'result' || mode === 'ready' ? 1 : start
  const speed = ease(r.v, 9, 21)
  const water = ease(s, ENTRY - 18, ENTRY + 2)
  // Ease closer on the flat water so the wake and lean read above the
  // balance bar. Leave the wide ramp shot and compact framing intact.
  const skim = photo ? 0 : ease(s, ENTRY - 6, ENTRY + 18) * (1 - portrait)
  const restRange = lerp(6.65, 7.2, portrait)
  const chaseRange = lerp(POND_CHASE_RANGE, restRange, portrait)
  let range = lerp(chaseRange, restRange, start) - lerp(3.15, 2.45, portrait) * start - 1.65 * fall - 0.7 * finish
  range -= 6 * skim
  let azimuth = lerp(0.14, -0.09, portrait) * start + 0.025 * x - 0.4 * r.yaw
  let lift = lerp(2.11 + 0.78 * portrait + 0.6 * water, 1.1, start) - 1.18 * finish - fall
  // Move onto one shoulder to separate the curved tip from the boots.
  // Keep the narrow chase centred so both buoys stay on the phone.
  const planing = (1 - portrait) * (1 - fall) * (1 - finish)
  lift += 0.45 * planing * ease(s, ENTRY - 4, ENTRY + 6)
  // Clear the first pair vertically before moving sideways. Otherwise
  // parallax can make a straight miss look aligned with the first gate.
  if (!reduced) azimuth += planing * ease(s, ENTRY + 5, ENTRY + 19) * (0.154 + 0.31 * r.yaw)
  let bank = reduced ? 0 : 0.09 * r.roll
  let fov = lerp(47 + 11 * start, 71, portrait) + (reduced ? 0 : speed * 4)
  if (!reduced) {
    azimuth += 0.51 * finish - 0.57 * fall
    if (r.entryAt) {
      const t = (tick - r.entryAt) / HZ
      lift += 0.14 * sin(25 * t) * Math.exp(-7 * t)
    }
  }
  if (photo) {
    const d = max(4.6, (2.4 * heightPx) / width) / photo.zoom
    range = d * cos(photo.elevation)
    azimuth = photo.azimuth
    lift = max(0.18, height(s) + 0.76 + d * sin(photo.elevation) - height(s - range * cos(azimuth)))
    fov = 46
    bank = 0
  }
  const eye = camera.position
  // Keep a constant viewing distance even when a carve against the
  // bank prevents the lens from completing the full lateral sweep.
  const limit = HALF_WIDTH - 0.65
  eye.x = clamp(x + range * sin(azimuth), -limit, limit)
  eye.z = -s + Math.sign(cos(azimuth)) * Math.sqrt(range * range - (eye.x - x) ** 2)
  eye.y = height(-eye.z) + lift
  target.set(x, height(s) + 0.76 - fall * 0.51, -s)
  camera.lookAt(target)
  // Original chase looks down the pitch. Lift enough that the world sun sits
  // in the sky band on lobby / approach and stays on-film through mid-run.
  if (!photo) camera.rotateX(((pondChasePitchDeg(s, portrait) - 5 * skim) * Math.PI) / 180)
  camera.rotateZ(bank)
  camera.fov = fov
  // Wide chase, including replay and result. Lobby keeps the start field,
  // compact already has a taller portrait field, and photo keeps its own lens.
  if (!photo) {
    camera.fov += POND_CHASE_FOV_BOOST * (1 - start) * (1 - portrait) - 8 * skim
  }
  // Shift the optical centre independently of the pose to make room
  // for the side sheet, touch controls or a stacked mobile scorecard.
  const cx = stacked || photo ? 0 : 0.16 * panel
  const resultOffset = mode !== 'result' ? 0.16 : r.success ? 0.26 : 0.34
  const cy = photo
    ? 0
    : lerp(lerp(-0.105, -0.03, portrait), stacked ? resultOffset : -0.015, panel) + 0.08 * skim
  camera.setViewOffset(width, heightPx, cx * width, cy * heightPx, width, heightPx)
  camera.updateMatrixWorld()
}

export function pondChaseFilmY(camera, x, y, z, heightPx) {
  const projected = new Vector3(x, y, z).project(camera)
  return (1 - projected.y) * 0.5 * heightPx
}
