/**
 * skyDomeAtmosphere must only ever draw into a depthless RT (depthStencil omitted).
 * Metal LOM-29: any depth-bearing / canvas context left depthStencil.format undefined
 * (skyDomeAtmosphere_359). Keep the mesh invisible except during depthless capture.
 */

function isSkyDomeMesh(object) {
  return object?.isMesh && object.material?.name === 'skyDomeAtmosphere'
}

/** @param {import('three').Object3D} scene */
export function forEachSkyDomeMesh(scene, fn) {
  if (!scene?.traverse) return
  scene.traverse((object) => {
    if (isSkyDomeMesh(object)) fn(object)
  })
}

/** Force every skyDomeAtmosphere mesh off the render list. */
export function hideSkyDomeAtmosphere(scene) {
  forEachSkyDomeMesh(scene, (object) => {
    object.visible = false
  })
}

/**
 * Depthless sky-only capture: reveal sky, hide everything else.
 * Always leaves sky hidden after endDepthlessSkyCapture (never restore to scene).
 * @param {import('three').Object3D} scene
 */
export function beginDepthlessSkyCapture(scene) {
  const hiddenOthers = []
  const skyMeshes = []
  if (!scene?.traverse) return { hiddenOthers, skyMeshes }
  scene.traverse((object) => {
    if (!object?.isMesh) return
    if (isSkyDomeMesh(object)) {
      skyMeshes.push(object)
      object.visible = true
      return
    }
    if (object.visible) {
      object.visible = false
      hiddenOthers.push(object)
    }
  })
  return { hiddenOthers, skyMeshes }
}

/** @param {{ hiddenOthers: import('three').Object3D[], skyMeshes: import('three').Object3D[] }} token */
export function endDepthlessSkyCapture(token) {
  if (!token) return
  for (const object of token.hiddenOthers) object.visible = true
  token.hiddenOthers.length = 0
  // Sky stays off — never compile against canvas / depth RTs again this frame.
  for (const object of token.skyMeshes) object.visible = false
  token.skyMeshes.length = 0
}
