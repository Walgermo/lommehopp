import { roofLine } from './bridge.js'

// A common, reproducible forecast for every lane, spectator and replay.
// A passing snow shower on one course in four. Keep the gates visible.
export function raceForecast(course) {
  if ((course.seed & 3) !== 3) return { snow: 0, cloud: 0.04, dusk: 0.11 }
  const roofs = course.glades
    .filter((g) => g.covered)
    .map((g) => {
      const { angle, eave } = roofLine(g, course.height)
      return {
        x: g.x,
        s: g.s,
        width: 2 * g.halfWidth + 2.4,
        depth: g.exit - g.entry + 2.4,
        y: eave(g.s) + 2.4,
        grade: Math.tan(angle),
      }
    })
  return { snow: 1, cloud: 0.84, dusk: 0, roofs }
}
