import { styleMarks } from './jump.js'
// Hagehoppet uses decipoints throughout, including rankings and challenges.
// The K line is the red 300 cm marker. A 10 cm gain earns 3 points.
export const K_CM = 300
export const distancePoints = (cm) => 600 + (cm - K_CM) * 3
export const formatPoints = (value, separator = ',') => (value / 10).toFixed(1).replace('.', separator)

// The five virtual judges emphasise different phases of the same jump.
// Each column triplet sums to 20. There is no random judging noise.
const panel = [
  [5, 5, 10],
  [4, 6, 10],
  [6, 4, 10],
  [5, 6, 9],
  [5, 4, 11],
]
export function judgeStyle({ takeoff, flight, landing }) {
  const marks = panel.map(
    ([a, b, c]) => 5 * Math.round(2 * ((a * takeoff) / 5 + (b * flight) / 5 + (c * landing) / 10)),
  )
  const order = marks.map((_, i) => i).sort((a, b) => marks[a] - marks[b])
  const dropped = [order[0], order[4]]
  const style = marks[order[1]] + marks[order[2]] + marks[order[3]]
  return { marks, dropped, style }
}

// Integrate only the along-hill component over the actual time aloft.
// Headwind costs 1.8 points per m/s, tailwind earns 2.4. Apply the
// factors before averaging so a reversal doesn't erase both effects.
export const windRate = (along) => along * (along < 0 ? 18 : 24)
export function jumpScore(run) {
  if (run.status !== 'finished') return null
  const { marks, dropped, style } = judgeStyle(styleMarks(run))
  const distance =
    run.hill?.id === 'short'
      ? Math.max(0, 600 - Math.abs(run.cm - run.hill.k) * 6)
      : run.hill?.id === 'ridge'
        ? 600 + (run.cm - run.hill.k) * 3
        : distancePoints(run.cm)
  const wind = Math.round((windRate(run.headwind) + windRate(run.tailwind)) / run.airSteps) || 0
  return { cm: run.cm, distance, style, wind, total: distance + style + wind, marks, dropped }
}
