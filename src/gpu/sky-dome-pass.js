/**
 * Helpers so skyDomeAtmosphere never compiles against a depth-bearing Metal RT
 * (skyDomeAtmosphere_359 / LOM-29). Depthless RTs omit depthStencil entirely.
 */

/** @param {import('three').Object3D} scene */
export function hideSkyDomeAtmosphere(scene) {
  const hidden = []
  if (!scene?.traverse) return hidden
  scene.traverse((object) => {
    if (!object?.isMesh || object.visible === false) return
    if (object.material?.name === 'skyDomeAtmosphere') {
      object.visible = false
      hidden.push(object)
    }
  })
  return hidden
}

/** Restore meshes previously hidden by hideSkyDomeAtmosphere / hideNonSkyDomeAtmosphere. */
export function restoreSkyDomeAtmosphere(hidden) {
  for (const object of hidden) object.visible = true
  hidden.length = 0
}

/**
 * Hide every mesh except skyDomeAtmosphere (for a depthless sky-only capture).
 * @param {import('three').Object3D} scene
 */
export function hideNonSkyDomeAtmosphere(scene) {
  const hidden = []
  if (!scene?.traverse) return hidden
  scene.traverse((object) => {
    if (!object?.isMesh || object.visible === false) return
    if (object.material?.name !== 'skyDomeAtmosphere') {
      object.visible = false
      hidden.push(object)
    }
  })
  return hidden
}
