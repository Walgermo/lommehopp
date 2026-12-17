import { t as tr } from './i18n.js'
import { EDGE } from './jump.js'
import { clamp, HZ } from './physics.js'

export const cameras = { auto: 'Auto', drone: 'Drone', action: 'Action', follow: tr('Følge') }

// Cut on recorded events, never on render time. Leave the final approach to
// the broadcast camera, including a cut away from the ski before a collision.
export function replayShot(choice, r, frames, cuts, reduced) {
  if (r.status !== 'running' || choice === 'follow') return ''
  if (choice !== 'auto') return choice
  if (reduced) return ''
  const left = frames.length - r.tick
  if (r.jump) {
    if (r.s < EDGE - 12) return 'drone'
    if (!r.took) return 'action'
    return ''
  }
  if (left < HZ || frames.at(-1).s - r.s < 17) return ''
  if (cuts.some((c) => c.shot === 'macro' && r.tick > c.from && r.tick <= c.to + 1)) return 'macro'
  const phase = (r.tick / HZ) % 11
  return phase < 3.6 ? 'drone' : phase < 6.7 ? 'action' : ''
}

export function positionReplay(camera, r, height, shot, heading, bank, reduced) {
  const { x, s, y, tick, jump } = r
  const portrait = camera.aspect < 0.85
  const t = tick / HZ
  const aerial = shot === 'drone'
  const eye = camera.position
  if (aerial) {
    // Arc from a high three-quarter view to the fall line. Stay high over
    // ridges and look slightly ahead of the ski to leave space for the run.
    const sweep = reduced ? 0.5 : Math.cos(t * 0.69)
    const side = sweep * (jump ? 7 : 10)
    const back = (jump ? 7 : 10) + (portrait ? 2 : 0)
    const high = (jump ? 9 : 13) + 2 * sweep
    eye.set(x + side, y + high, -s + back)
    for (let i = 1; i <= 8; i++) {
      const u = i / 8
      eye.y = Math.max(eye.y, y + (height(x + side * u, s - back * u) - y - 0.18) / u + 2.1)
    }
    camera.lookAt(x + 1.8 * Math.sin(heading), y - 0.3, -s - (jump ? 1.1 : 2.2))
    camera.fov = portrait ? 56 : 46
  } else {
    // Offset mount just behind the binding. Track the horizon over a few
    // ski lengths instead of pitching with individual snow grains.
    const side = portrait ? 0.38 : 0.75
    const back = portrait ? 1.6 : 1.18
    const dx = Math.sin(heading),
      ds = Math.cos(heading)
    const ex = x + side * ds - back * dx,
      es = s - side * dx - back * ds
    const jolt = reduced ? 0 : clamp(r.shock) * 0.055
    eye.set(ex, Math.max(y + 0.94, height(ex, es) + 0.77) - jolt, -es)
    const ahead = 6
    const aim = height(x + dx * ahead, s + ds * ahead)
    camera.lookAt(x + dx * ahead, y + clamp(aim - y, -2.25, 0.55) + 0.62, -s - ds * ahead)
    if (!reduced) camera.rotateZ(clamp(bank, -1, 1) * 0.115 + jolt * 0.26)
    camera.fov = portrait ? 95 : 82
  }
  camera.updateProjectionMatrix()
}
