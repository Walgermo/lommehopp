import { HZ, height, slope } from './physics.js'

const { sin, cos, max, min, atan } = Math

// Each rig is a function of the recorded tick, so a paused frame can be
// viewed from all three positions and a backwards seek reproduces the shot.
export function positionReplay(cam, target, r, camera, shock, reduced) {
  const { y, s, tick, air } = r
  const t = tick / HZ
  const portrait = min(1, max(0, (1.1 - cam.aspect) * 1.6))
  const arc = reduced ? 0 : sin(t * 1.11 - 1.9)
  const lift = min(1, air / 4)
  const eye = cam.position
  let bank = 0
  if (camera === 'drone') {
    // Sweep from the fall line to a broadside tracking shot. Drop to
    // shoulder level as the jumper rises above the slope.
    const azimuth = 0.72 + arc * 0.67
    const range = 10 + 1.3 * portrait - 3.1 * lift
    eye.set(range * sin(azimuth), y + 8.1 - 5.4 * lift + 1.3 * arc, -s + range * cos(azimuth))
    target.set(0, y + 0.49, -s - (1.45 - portrait) * (1 - lift))
    bank = reduced ? 0 : 0.086 * cos(t * 1.11 - 1.9)
    cam.fov = 42 + 9 * portrait
  } else if (camera === 'action') {
    // Wide chase mount at the outside boot. A damped roll follows the
    // angular velocity rather than flipping the viewer upside down.
    const back = 2.32 + 0.52 * portrait + 0.45 * lift
    // Level out before impact instead of snapping the lens on contact.
    const descending = r.vy < 0 ? min(1, air / 4) : 1
    const pitch = atan((r.vy * descending) / r.v + slope(s) * (1 - descending))
    const vibration = reduced ? 0 : shock * sin(t * 51) * 0.11
    eye.set(1.12 + 0.21 * arc, y + 0.78 - back * sin(pitch) + vibration, -s + back)
    target.set(-0.25, y + 0.78 + sin(pitch) * 0.55, -s - 0.62)
    bank = reduced ? 0 : 0.125 * r.spinRate + 0.065 * r.flipRate + vibration * 0.5
    cam.fov = 76 + 17 * portrait
  } else {
    // Low dolly alongside the runout, accelerating past the rider.
    const angle = arc * 0.54
    const range = 5.4 + 2.2 * portrait
    eye.set(range * cos(angle), y + 1.28 - 1.67 * lift, -s - range * sin(angle))
    target.set(0, y + 0.82, -s - 0.39 * (1 - lift))
    cam.fov = 43 + 12 * portrait
  }
  eye.y = max(eye.y, height(-eye.z) + 0.54)
  cam.lookAt(target)
  cam.rotateZ(bank)
  cam.updateProjectionMatrix()
}
