import { OBJECTS, routeX } from './layout.js'

// The two approaches reward lining up on either route, even in the air.
// The finale still requires a direct collision. Keep the HUD and scoring
// on the same coordinates and contact widths.
function approach(s, points) {
  return { s, points, left: routeX(s, -1), right: routeX(s, 1), radius: 3 }
}

const bell = OBJECTS.find((o) => o.kind === 'bell')
const sled = OBJECTS.find((o) => o.zone === 'pier' && o.kind === 'sled')
export const targets = [
  approach(90, 20),
  approach(232, 30),
  { s: bell.s, points: 50, left: bell.x, right: sled.x },
]

export function markApproach(run, gate, beforeS, beforeX) {
  const x = beforeX + ((run.x - beforeX) * (gate.s - beforeS)) / (run.s - beforeS)
  const miss = Math.min(Math.abs(x - gate.left), Math.abs(x - gate.right))
  record(run, Math.max(0, Math.round(gate.points * (1 - miss / gate.radius))))
}

export function markFinale(run, object, offset) {
  if (object === bell || object === sled)
    record(run, Math.max(1, Math.round(targets[2].points * (1 - Math.abs(offset)))))
}

function record(run, points) {
  run.precision += points
  run.precisionMarks.push(points)
  run.markTick = run.tick
}

// Resolve a missed direct strike only after both hitboxes have passed.
export const finaleEnd = bell.s + Math.max(bell.d, sled.d) / 2 + 0.56
export function missedFinale(run) {
  if (run.precisionMarks.length === 2) record(run, 0)
}

// Wait for the skier to leave the central run before suggesting a lane.
export function aimOffset(gate, x) {
  if (Math.abs(x) < 4) return null
  const radius = gate.radius ?? (x < 0 ? bell.w : sled.w) / 2 + 0.37
  return (x - (x < 0 ? gate.left : gate.right)) / radius
}
