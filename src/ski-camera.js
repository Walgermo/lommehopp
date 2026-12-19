import { storage } from './storage.js'

const modes = ['near', 'wide', 'first']
export const cameraLabels = { near: 'Nært', wide: 'Oversikt', first: 'Førsteperson' }

export function readCamera() {
  const mode = storage.getItem('camera')
  return modes.includes(mode) ? mode : 'wide'
}

export function cycleCamera(mode) {
  const next = modes[(modes.indexOf(mode) + 1) % modes.length]
  storage.setItem('camera', next)
  return next
}

// Offset from the binding in the ski's local frame. The eye follows the
// slope, but only a little of the ski's pitch and edging reaches the horizon.
export function skiView(camera, x, y, s, yaw, pitch, slope, heading, bank, speed, reduced) {
  const tilt = Math.max(-0.92, Math.min(0.35, pitch))
  const forward = -1.32 * Math.sin(tilt) + 0.33 * Math.cos(tilt)
  const up = 1.32 * Math.cos(tilt) + 0.33 * Math.sin(tilt)
  camera.position.set(x + forward * Math.sin(yaw), y + up, -s - forward * Math.cos(yaw))
  const gaze = slope + (tilt - slope) * 0.38
  const roll = reduced ? 0 : bank * speed * 0.055
  camera.rotation.set(gaze - 0.21, -heading, roll, 'YXZ')
  camera.fov = 78 + 12 * Math.max(0, Math.min(1, 1.4 - camera.aspect)) + (reduced ? 2 : speed * 4)
}
