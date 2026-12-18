// All listeners and cameras (including replay) use the simulation clock.
export const villageLift = { s: 814, span: 72, spacing: 36 }
export const forestLift = { s: 116, span: 36, spacing: 24 }

export function cabinX(line, seconds, index) {
  const width = 2 * line.span
  const offset = seconds * 5.5 + index * line.spacing
  return offset - width * Math.floor(offset / width) - line.span
}

export function nearestCar(line, x, seconds) {
  let dx = Infinity
  for (let i = 0; i < (2 * line.span) / line.spacing; i++) {
    const d = cabinX(line, seconds, i) - x
    if (Math.abs(d) < Math.abs(dx)) dx = d
  }
  return dx
}
