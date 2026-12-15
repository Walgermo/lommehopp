// Reserve extra columns for the moving imprint. Unrelated vertices on the
// hillside keep the same world coordinates, even when a track starts or ends.
import { span, dx } from './flow.js'
export const extraColumns = 2 * (span - 1)
export function column(i, nx, jump) {
  const v = i - nx / 2,
    sign = Math.sign(v),
    d = Math.abs(v)
  if (d <= span) return v * dx
  const n = nx - extraColumns
  const step = (jump ? 52 : 84) / (n - 16)
  if (d < span + 3) return sign * (span * dx + ((4 * step - span * dx) * (d - span)) / 3)
  const a = d - extraColumns * 0.5
  return sign * (a * step + Math.max(0, a - n * 0.5 + 8) ** 2 * 1.5)
}
// Adjacent strips do not generally share the same column distribution.
// Advance whichever diagonal keeps the next triangle shorter. This preserves
// winding and exactly 2*nx triangles per pair of rows for the impact patch.
export function stitch(geo, nx, j) {
  const pos = geo.attributes.position,
    idx = geo.index
  let a = j * (nx + 1),
    b = a + nx + 1,
    k = j * nx * 6
  const endA = a + nx,
    endB = b + nx
  // Keep both ski edges connected if both rows carry a track. World-x
  // matching alone creates a staircase across diagonal turns and skids.
  const marked = geo.userData.trackRows
  const u = marked?.get(j),
    v = marked?.get(j + 1)
  const pair = u != null && v != null
  const startA = a + u - span,
    startB = b + v - span
  while (a < endA || b < endB) {
    let first =
      b === endB ||
      (a < endA && Math.abs(pos.getX(a + 1) - pos.getX(b)) <= Math.abs(pos.getX(b + 1) - pos.getX(a)))
    if (pair && a <= startA + span * 2 && b <= startB + span * 2) {
      if (a === startA && b < startB) first = false
      else if (b === startB && a < startA) first = true
      else if (a >= startA && b >= startB && (a < startA + 2 * span || b < startB + 2 * span))
        first = a - startA <= b - startB
    }
    idx.array[k++] = a
    idx.array[k++] = first ? ++a : b + 1
    idx.array[k++] = b
    if (!first) b++
  }
  idx.addUpdateRange(j * nx * 6, nx * 6)
  idx.needsUpdate = true
}
