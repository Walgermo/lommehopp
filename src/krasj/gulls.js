import { MathUtils } from 'three/webgpu'
import { flockRig } from '../gi/flock.js'
import { height, SEA_LEVEL } from './layout.js'
import { HZ } from './physics.js'

const { sin, cos, exp, max, atan2 } = Math
const { smoothstep } = MathUtils

export function gulls(scene, { evening, reduced, mobile, tier }) {
  const compact = mobile || tier === 0
  const deck = height(344, -10)
  // Post tops, timber edge and snow beyond the bell. Leave the playing
  // surface before the skier arrives, even if the first target is missed.
  const roost = [
    [16.4, 348, deck + 1.09, 0.3],
    [7.45, 342, height(342, 11) + 0.03, -0.73],
    [-14, 356, height(356, -14), -0.69],
    [-5.2, 359, height(359, -5.2), 0.52],
    [16.4, 357.5, deck + 1.09, 0.81],
    [15.3, 354, height(354, 11) + 0.03, -0.32],
  ]
  const count = roost.length + (compact ? 3 : 6)
  const { flock, pose, position } = flockRig(scene, count, evening, 'Brygga • gulls')
  const alarm = (e) => e.kind === 'bell' || (e.zone === 'pier' && (e.kind === 'fish' || e.kind === 'sled'))
  return (r, time) => {
    flock.visible = r.s >= 226
    if (!flock.visible) return
    const hit = r.events.find(alarm)
    const age = hit ? time - hit.tick / HZ : 0
    const extra = r.done ? max(0, time - r.tick / HZ) : 0
    const still = reduced.matches
    const t = still ? 0 : time
    for (let i = 0; i < count; i++) {
      if (i < roost.length) {
        const [x, s, base, bearing] = roost[i]
        // Distance drives the flush on a clean pass. Noise from the first
        // crash startles even the birds on the opposite side of the bay.
        // Derive both from the replay frame so a backwards seek restores
        // the perches without retaining any render-time state.
        const proximity = (r.s - s + 9) / 26 + extra
        const noise = still ? 0 : max(0, age - 0.035 * i)
        const dt = still ? 0 : max(0, proximity, noise)
        const burst = smoothstep(noise, 0, 0.22)
        const open = smoothstep(dt, 0, 0.135)
        const distance = dt * (8 + i * 0.53) * smoothstep(dt, 0, 0.28)
        const rise = (3.8 + i * 0.35) * (1 - exp(-1.44 * dt)) + 0.66 * burst
        const phase = 17 * dt + 0.9 * i + burst * 1.2
        pose(
          i,
          x + distance * sin(bearing),
          base + 0.255 + rise - open * 0.085 * cos(phase),
          s + distance * cos(bearing),
          bearing + (1 - open) * (i % 2 ? 1.16 : -1.35),
          0.21 * open * sin(dt * 2 + i),
          open,
          phase,
          1,
        )
      } else {
        const j = i - roost.length
        const a = t * 0.39 - j * 0.19 + 1.42
        const x = 24 * sin(a) + sin(j * 3.3) * 3.7
        const s = 379 + 10 * cos(a) + (j % 2) * 5
        pose(
          i,
          x,
          SEA_LEVEL + 3.7 + j * 0.47 + 1.55 * sin(a * 2 - j),
          s,
          atan2(24 * cos(a), -10 * sin(a)),
          0.32 * cos(a),
          1,
          t * 14 + j * 1.9,
          0.1 + 0.67 * smoothstep(sin(t * 2.1 + i), -0.3, 0.5),
        )
      }
    }
    position.needsUpdate = true
  }
}
