import { cameraViewMatrix, negateOnBackSide, normalWorldGeometry, vec3 } from 'three/tsl'

// Add world-space height gradients to the mesh's existing slope. A heightfield
// normal is proportional to (-dh/dx, 1, -dh/dz), so scale by its current Y
// component before subtracting detail. Vertical cliff faces stay vertical.
// Three consumes normalNode in view space, including the sign of back faces.
// `side` is an optional gradient in all three axes, for steep faces.
export function terrainNormalView(dx, dz, side) {
  const base = normalWorldGeometry
  const flat = base.sub(vec3(dx, 0, dz).mul(base.y))
  const normal = side ? flat.sub(side) : flat
  return negateOnBackSide(normal.transformNormalByViewMatrix(cameraViewMatrix))
}
