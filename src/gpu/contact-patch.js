import { Vector3 } from 'three/webgpu'
const n = new Vector3(),
  t = new Vector3(),
  b = new Vector3()

// The patch mesh is already in XZ. Keep a right-handed frame, even on
// vertical receivers where world X cannot serve as the tangent.
export function contactPatch(out, x, y, z, nx, ny, nz, width, depth, bias = 0.006) {
  n.set(nx, ny, nz).normalize()
  if (Math.abs(n.x) > 0.98) t.set(0, 0, 1)
  else t.set(1, 0, 0)
  b.crossVectors(t, n).normalize()
  t.crossVectors(n, b).multiplyScalar(width)
  return out
    .makeBasis(t, n, b.multiplyScalar(depth))
    .setPosition(x + n.x * bias, y + n.y * bias, z + n.z * bias)
}

// Fit the opacity disc (UV radius .5) to an oriented rectangular receiver.
// A patch beyond the edge falls through to the next support.
export function fitContact(matrix, receiver) {
  const e = matrix.elements
  const c = Math.cos(receiver.angle),
    s = Math.sin(receiver.angle)
  const dx = e[12] - receiver.x,
    dz = e[14] + receiver.s
  const x = receiver.w / 2 - Math.abs(c * dx - s * dz),
    z = receiver.d / 2 - Math.abs(s * dx + c * dz)
  if (x <= 0 || z <= 0) return false
  const scale = Math.min(
    1,
    (2 * x) / Math.hypot(c * e[0] - s * e[2], c * e[8] - s * e[10]),
    (2 * z) / Math.hypot(s * e[0] + c * e[2], s * e[8] + c * e[10]),
  )
  matrix.scale(t.set(scale, 1, scale))
  return true
}
