// Map world points to (u * d, v * d, d, 1), where d is positive view
// distance along -Z. The lens already stores this linear distance in R.
// Use only the X/Y rows of the perspective projection, including view
// offsets. This avoids backend depth ranges, reversed Z and cancellation
// near the far plane. Texture coordinates start at the top left.
export function worldToFilm(camera, out) {
  const e = camera.projectionMatrix.elements
  return out
    .set(
      e[0] * 0.5, e[4] * 0.5, (e[8] - 1) * 0.5, e[12] * 0.5,
      -e[1] * 0.5, -e[5] * 0.5, -(e[9] + 1) * 0.5, -e[13] * 0.5,
      0, 0, -1, 0,
      0, 0, 0, 1,
    )
    .multiply(camera.matrixWorldInverse)
}
