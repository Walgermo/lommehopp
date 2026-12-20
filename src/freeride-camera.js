import { clamp, HZ } from './physics.js'

// Anchor the binding in the lower third. Looking only at the terrain ahead
// loses the rider when the ground drops out from under the chase camera.
// Keep some anticipation, with a soft limit even over a sharp ridge.
export function frameFreeride(eye, target, x, y, s, fov, close, air) {
  // When the lip drops behind the camera, keep the eye high enough to
  // see the penumbra on the landing instead of diving after the rider.
  eye.y = Math.max(eye.y, y + 1.5 + Math.min(6.5, 0.81 * air))
  const back = Math.hypot(eye.x - x, eye.z + s)
  const distance = Math.hypot(target.x - eye.x, target.z - eye.z)
  const slope = Math.atan2(eye.y - y, back)
  const look = Math.atan2(eye.y - target.y, distance)
  const half = Math.tan((fov * Math.PI) / 360)
  // Leave the receiving slope in frame on high drops as well as the ski.
  const anchor = (close ? 0.43 : 0.49) - 0.105 * clamp(air / 2) - 0.23 * clamp((air - 2) / 4)
  const angle = slope - Math.atan(half * anchor)
  const pitch = angle + 0.065 * Math.tanh((look - angle) * 4)
  target.y = eye.y - distance * Math.tan(pitch)
}

// Ease onto one shoulder over the lip. Derive the offset from the recorded
// flight so scrubbing back through touchdown reproduces the same path.
export function crestOffset(frames, tick, reduced, close) {
  if (reduced) return 0
  let lift = 0
  for (let k = 36; k >= 0; k -= 3) {
    const air = frames[tick - 1 - k]?.air ?? 0
    const t = clamp(air / 4)
    lift += 0.19 * (t * t * (3 - 2 * t) - lift)
  }
  return (close ? 1.74 : 2.72) * lift
}

// Show both edges of the mono-ski and a sliver of the upturned tip. Move
// on an arc around the binding so changing angle never pulls the toy away.
// Return to the fall line during deep carving and on very narrow screens.
export function chaseAngle(frames, tick, s, bank, close, portrait, reduced) {
  if (reduced || s <= 2) return 0
  const t = clamp((s - 2) / 13)
  const settled = t * t * (3 - 2 * t)
  const lift = crestOffset(frames, tick, reduced, close) * (close ? 0.14 : 0.1)
  return -(0.22 + lift) * settled * (1 - 0.66 * clamp(Math.abs(bank))) * (portrait ? 0.58 : 1)
}

// Sample recorded contacts, never render cadence. A pause, seek, or skipped
// draw produces the same short spring and the same melting snow on the lens.
export function freerideImpact(out, frames, tick) {
  out.left = out.right = out.pitch = out.roll = out.age = 0
  for (let i = Math.max(1, tick - 1.5 * HZ); i < tick; i++) {
    const r = frames[i]
    if (!r?.snowContact || r.v <= 6) continue
    const landing = r.snowContact === 'landing'
    if (landing && r.shock <= 0.18) continue
    const side = Math.sign(r.lean)
    const speed = clamp((r.v - 6) / 15)
    const force = landing ? r.shock * (0.55 + 0.45 * speed) : 0.48 * speed
    const age = (tick - i - 1) / HZ
    const spring = force * Math.exp(-9 * age)
    out.pitch += 0.037 * spring * Math.sin(43 * age)
    out.roll += 0.023 * spring * Math.sin(31 * age) * (side || Math.sign(r.vx))
    const powder = (1 - r.hard) * (0.68 + 0.32 * r.deep)
    const deposit = force * powder * clamp(age * 16) * (1 - clamp(age / 1.5)) ** 2
    if (deposit > 0.001) {
      out.left += deposit * (landing || side > 0 ? 1 : 0.09)
      out.right += deposit * (landing || side < 0 ? 1 : 0.09)
      out.age = age
    }
  }
  out.left = clamp(out.left)
  out.right = clamp(out.right)
  return out
}
