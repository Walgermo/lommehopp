import { clamp, controls, createRun, step } from './physics.js'
import { dropFrame } from './drop.js'
import { recordSnowFrame } from './edge-spray.js'

// Seconds on the title screen → simulation ticks. Slow the two jumps,
// leaving every snow contact on the same fixed step as a playable run.
const release = 5.4
const shots = [
  [release, 0],
  [9.4, 555],
  [13.6, 790],
  [17.9, 1390],
  [20.6, 1700],
  [24.6, 1920],
  [27, 2320],
]
const duration = shots.at(-1)[0]
const ease = (t) => clamp(t) ** 2 * (3 - 2 * clamp(t))

export function createShowcase() {
  const skier = createRun()
  const gate = { ...skier }
  const frames = []
  return (seconds) => {
    const time = seconds % duration
    const cycle = Math.floor(seconds / duration)
    const shot = shots.findIndex(([end]) => time < end)
    const [end, to] = shots[shot]
    const [start, from] = shots[shot - 1] ?? [0, 0]
    const t = (time - start) / (end - start)
    const cursor = from + (to - from) * t
    const tick = Math.floor(cursor)
    // Grow one bounded replay on demand. Never start a round, request a
    // score ticket, or put these frames in the player's recording.
    while (frames.length < cursor) {
      const n = frames.length
      const steer = n < 1400 || n >= 1640 ? 0 : n < 1460 || n >= 1580 ? 1 : -1
      step(skier, controls(steer, 0, n === 584))
      frames.push(recordSnowFrame(skier, frames.at(-1)))
    }
    // Sub-tick motion keeps the slow passes fluid on high-refresh displays.
    const frame = { ...(frames[tick - 1] ?? gate) }
    if (cursor > tick) {
      for (const field of ['x', 's', 'y', 'pitch', 'yaw', 'roll', 'lean']) {
        frame[field] += (frames[tick][field] - frame[field]) * (cursor - tick)
      }
    }
    return {
      shot,
      t,
      frames,
      frame,
      launch: shot === 0 ? dropFrame(time, release, false, true) : null,
      sky: ['morgen', 'sol', 'blaatime'][cycle % 3],
      fade: ease(1 - (duration - time) / 0.7) + (cycle ? ease(1 - time / 0.65) : 0),
    }
  }
}

export function frameShowcase(camera, focus, height, { shot, t }) {
  const phone = clamp((1 - camera.aspect) / 0.55)
  const { x, y, z } = focus
  // Orbit relative to the binding. Keep both tips inside the portrait crop.
  function track(angle, distance, rise, aim, fov, lead = 0) {
    const radius = distance * (1 + phone * 0.32)
    const cx = x + Math.sin(angle) * radius
    const cz = z + Math.cos(angle) * radius
    // Keep the sightline to the skis clear as the camera crosses a crest.
    let eye = y + rise
    for (let i = 1; i <= 6; i++) {
      const k = i / 6
      const floor = height(x + k * (cx - x), -z - k * (cz - z))
      eye = Math.max(eye, y + (floor - y) / k + 0.9)
    }
    camera.position.set(cx, eye, cz)
    camera.lookAt(x, y + aim, z - lead * (1 - phone * 0.8))
    camera.fov = fov + phone * 6
    camera.updateProjectionMatrix()
  }
  switch (shot) {
    case 0: {
      // Glide alongside the cabin, then follow the opening ski rests.
      const drop = ease((t - 0.76) / 0.24)
      track(0.62 - 0.92 * t, 10.3 - 1.4 * t - 3.1 * drop, 0.25 + 3.75 * t, 2.22 - 1.47 * drop, 50 + 7 * t)
      break
    }
    case 1:
      track(-0.3 - 0.22 * t, 5.8 + 1.4 * t, 4 + 1.1 * t, 0.75, 57, 1.6 * t)
      break
    case 2: // First kicker in profile, looking back into the powder.
      track(1.19 + 0.91 * t, 5.7 - 1.2 * t, 1.55 - 1.7 * t, 0.77, 45, 0.62)
      break
    case 3: // Lift above the trees and sweep back into the fall line.
      track(-0.68 + 0.73 * t, 9 - 4.5 * t, 7 + 5 * Math.sin(t * Math.PI) - 4 * t, 0.55, 56, 1.2)
      break
    case 4:
      track(2.68 - 0.62 * t, 5.2 + t, 0.8, 0.88, 46)
      break
    default: {
      const pull = shot === 6 ? ease(t) : 0
      const sweep = shot === 6 ? 1 : ease(t)
      track(1.35 * (1 - sweep), 6 + pull * 5, 1.1 + 3.3 * sweep + pull * 9, 0.8, 50, 0.65 + pull * 2)
    }
  }
}
