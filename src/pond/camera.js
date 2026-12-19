import { MathUtils, Vector3 } from 'three'
import { HZ, ENTRY, EXIT, FINISH, GATES, HALF_WIDTH, height } from './physics.js'

const { sin, cos, max, abs } = Math
const { smoothstep: ease, lerp, clamp } = MathUtils

// Lobby / start keep the 17° lift that parks the winter sun in the ridge notch.
// The old 22° in-run lift looked so far up that a wide chase cropped the skier
// to a helmet at the bottom edge. 16° keeps the third-person body on a wide
// film. Pitch alone cannot also drop the winter sun below the practice banner
// on the ramp, so the wide chase opens the vertical field after the start blend.
// Compact already has a taller portrait field; 10° keeps that skier and sun.
export const POND_LOBBY_PITCH_DEG = 17
export const POND_CHASE_PITCH_DEG = 16
export const POND_COMPACT_CHASE_PITCH_DEG = 10
export const POND_CHASE_FOV_BOOST = 12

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
  const film = mode === 'replay' && !reduced
  const start = 1 - ease(s, 0, 14)
  const finish = ease(s, EXIT + 2, FINISH)
  const fall = r.crashAt ? ease((tick - r.crashAt) / HZ, 0, 1.35) : 0
  const panel = mode === 'replay' ? 0 : mode === 'result' || mode === 'ready' ? 1 : start
  const speed = ease(r.v, 9, 21)
  const water = ease(s, ENTRY - 18, ENTRY + 2)
  let range = lerp(6.65, 7.2, portrait) - lerp(3.15, 2.45, portrait) * start - 1.65 * fall - 0.7 * finish
  let azimuth = lerp(0.14, -0.09, portrait) * start + 0.025 * x - 0.4 * r.yaw
  let lift = lerp(2.11 + 0.78 * portrait + 0.6 * water, 1.1, start) - 1.18 * finish - fall
  let bank = reduced ? 0 : 0.09 * r.roll
  let fov = lerp(47 + 11 * start, 71, portrait) + (reduced ? 0 : speed * 4)
  if (film) {
    // Swoop in from high over the ramp. Skim the wake, then crane
    // over each buoy pair as it passes between the rider and the lens.
    const dive = ease(s, 8, ENTRY)
    let crane = 0
    for (const gate of GATES) {
      const d = abs(s - gate.s - 3)
      crane = max(crane, (1 - ease(d, 3, 9)) * (1 - ease(abs(x - gate.x), 3, 6)))
    }
    range = 7.8 - 4.1 * dive + 0.84 * portrait + 0.94 * crane
    azimuth = 0.63 * cos(s * 0.072) - 0.18 * r.yaw
    lift = 4.8 - 3.64 * dive + 1.45 * crane + 0.48 * sin(0.105 * s) + fall * 0.68
    bank = 0.086 * r.roll + 0.035 * sin(s * 0.072)
    fov = lerp(51, 67, portrait)
  }
  if (!reduced) {
    azimuth += 0.51 * finish - 0.57 * fall
    if (r.entryAt) {
      const t = (tick - r.entryAt) / HZ
      lift += 0.14 * sin(25 * t) * Math.exp(-7 * t)
    }
  }
  if (mode === 'result' && r.success) {
    range = 3.96 + 0.82 * portrait
    azimuth = Math.PI - 0.29
    lift = 1.27
    fov = lerp(45, 67, portrait)
    bank = 0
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
  if (!photo) camera.rotateX((pondChasePitchDeg(s, portrait) * Math.PI) / 180)
  camera.rotateZ(bank)
  camera.fov = fov
  // Wide chase only. Lobby keeps the start field, compact already has a taller
  // portrait field, and photo / replay / result keep their own lenses.
  if (!photo && !film && mode !== 'result') {
    camera.fov += POND_CHASE_FOV_BOOST * (1 - start) * (1 - portrait)
  }
  // Shift the optical centre independently of the pose to make room
  // for the side sheet, touch controls or a stacked mobile scorecard.
  const cx = stacked || photo ? 0 : 0.16 * panel
  const resultOffset = mode !== 'result' ? 0.16 : r.success ? 0.26 : 0.34
  const cy = photo
    ? 0
    : lerp(film ? -0.035 : lerp(-0.105, -0.03, portrait), stacked ? resultOffset : -0.015, panel)
  camera.setViewOffset(width, heightPx, cx * width, cy * heightPx, width, heightPx)
  camera.updateMatrixWorld()
}

export function pondChaseFilmY(camera, x, y, z, heightPx) {
  const projected = new Vector3(x, y, z).project(camera)
  return (1 - projected.y) * 0.5 * heightPx
}
