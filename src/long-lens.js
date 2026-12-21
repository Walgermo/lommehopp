import { MathUtils, Vector3 } from 'three'

// The chase shots are composed with a wide field so the course reads ahead.
// A model photographer gets the same framing from further back with a longer
// lens: the toy keeps its size and place in the picture while the scenery
// closes in behind it. That compression is half of the miniature look; the
// other half is the depth of field (src/gpu/bokeh.js).
//
// 70 degrees becomes 44 (about 30 mm on full frame). The slope keeps a trace
// of the speed and boost pulses that widen the original field.
export const longField = (fov) => Math.min(fov, 32 + 0.17 * fov)

const { atan, max, min, tan } = Math
const half = (fov) => tan((fov * Math.PI) / 360)
const local = new Vector3()
const ndc = new Vector3()

/** How far the lens moves back for a field, limited to `reach`. */
export const longReach = (fov, reach = 1.8) => MathUtils.clamp(half(fov) / half(longField(fov)), 1, max(1, reach))

/**
 * Move a finished shot back along its own sightline and narrow the field by
 * the same factor, holding `focus` at the same point of the film. Roll,
 * pitch and an off-centre view offset are kept.
 *
 * @param {import('three').PerspectiveCamera} camera
 * @param {import('three').Vector3} focus the centre of the toy
 * @param {object} [options]
 * @param {number} [options.reach] largest distance factor; 1 leaves the shot alone
 * @param {(eye: import('three').Vector3, focus: import('three').Vector3) => void} [options.clear]
 *   lift the moved eye over the terrain, in place
 * @returns {number} the distance factor used
 */
export function longLens(camera, focus, { reach = 1.8, clear } = {}) {
  const factor = longReach(camera.fov, reach)
  if (factor <= 1.001) return 1
  camera.updateMatrixWorld()
  camera.updateProjectionMatrix()
  local.copy(focus).applyMatrix4(camera.matrixWorldInverse)
  // A subject beside or behind the lens has no place in the picture to hold.
  if (local.z > -camera.near) return 1
  ndc.copy(local).applyMatrix4(camera.projectionMatrix)
  camera.position.sub(focus).multiplyScalar(factor).add(focus)
  clear?.(camera.position, focus)
  camera.fov = (atan(half(camera.fov) / factor) * 360) / Math.PI
  camera.updateProjectionMatrix()
  // Turn until the focus projects to the same film point. Two rounds settle
  // the small coupling between pan and tilt.
  const p = camera.projectionMatrix.elements
  for (let i = 0; i < 2; i++) {
    camera.updateMatrixWorld()
    local.copy(focus).applyMatrix4(camera.matrixWorldInverse)
    camera.rotateY(atan((ndc.x + p[8]) / p[0]) - atan(local.x / -local.z))
    camera.updateMatrixWorld()
    local.copy(focus).applyMatrix4(camera.matrixWorldInverse)
    camera.rotateX(atan(local.y / -local.z) - atan((ndc.y + p[9]) / p[5]))
  }
  camera.updateMatrixWorld()
  return factor
}

/**
 * Terrain clearance for `longLens`: raise the eye until neither it nor the
 * sightline to the toy dips below the ground.
 *
 * @param {(x: number, s: number) => number} height terrain height
 * @param {number} [margin] smallest height of the eye over the ground
 */
export function clearTerrain(height, margin = 1.1) {
  return (eye, focus) => {
    for (let i = 1; i <= 8; i++) {
      const u = i / 8
      const ground = height(focus.x + (eye.x - focus.x) * u, -(focus.z + (eye.z - focus.z) * u))
      eye.y = max(eye.y, focus.y + (ground + margin * u * min(1, u + 0.25) - focus.y) / u)
    }
  }
}
