import * as T from 'three/webgpu'
import { forEachSkyDomeMesh, hideSkyDomeAtmosphere } from './atmosphere-pass.js'
import { primeDepthAttachment } from './metal-depth-stencil.js'

/**
 * Shared planar Y≈0 reflection camera pass for pond / Fjordrush water.
 *
 * Avoids a second full-resolution shadowed scene draw by:
 * - disabling shadowMap.autoUpdate for the mirror camera
 * - hiding water/FX objects that must not recurse into the reflection
 * - optional temporal throttle (reuses the last colour buffer between captures)
 * - skipping RenderTarget.setSize when dimensions are unchanged
 *
 * Stats are exposed for tools/bench-render-passes.mjs.
 */
export const planarMirrorStats = {
  attempts: 0,
  renders: 0,
  skippedWeight: 0,
  skippedThrottle: 0,
  lastRtWidth: 0,
  lastRtHeight: 0,
}

export function resetPlanarMirrorStats() {
  planarMirrorStats.attempts = 0
  planarMirrorStats.renders = 0
  planarMirrorStats.skippedWeight = 0
  planarMirrorStats.skippedThrottle = 0
  planarMirrorStats.lastRtWidth = 0
  planarMirrorStats.lastRtHeight = 0
}

/** Opt-out for A/B benches: `?mirror=off` or localStorage.mirror=off */
export function mirrorsDisabled() {
  try {
    if (typeof location !== 'undefined' && new URLSearchParams(location.search).get('mirror') === 'off')
      return true
    if (typeof localStorage !== 'undefined' && localStorage.getItem('mirror') === 'off') return true
  } catch {
    /* ignore */
  }
  return false
}

/**
 * @param {object} options
 * @param {import('three').Scene} options.scene
 * @param {() => import('three').Object3D[]} [options.getHide] Extra objects to hide for this capture
 * @param {number} [options.clipBias=0.025]
 * @param {boolean} [options.openSnow=false] Pond snow is a heightfield. From the
 *   mirror camera its FrontSide faces hide the banks, so the pond capture draws
 *   the underside and leaves the reflected course visible.
 * @param {() => number} options.getLimit Max RT edge length in pixels
 * @param {() => number} options.getInterval Min seconds between captures (0 = every call)
 */
export function makePlanarMirrorPass({
  scene,
  getHide = () => [],
  clipBias = 0.025,
  openSnow = false,
  trueMirror = false,
  getLimit,
  getInterval,
}) {
  const flip = new T.Vector3(-1, 1, 1)
  // Internal depth + samples=0. No explicit Float DepthTexture (Mac e9fe582 fog-void).
  // Sky is hidden on first capture so depth allocates before skyDomeAtmosphere compiles.
  const target = new T.RenderTarget(1, 1, {
    depthBuffer: true,
    stencilBuffer: false,
    samples: 0,
  })
  target.texture.name = 'planarMirrorColour'
  const mirror = new T.PerspectiveCamera()
  const clip = [new T.Plane(new T.Vector3(0, 1, 0), clipBias)]
  // WebGPURenderer ignores renderer.clippingPlanes. ClippingGroup is the r187 path
  // that keeps the submerged bed and underside out of the planar capture.
  const clipGroup = new T.ClippingGroup()
  clipGroup.clippingPlanes = clip
  let captured = -Infinity
  let lastCamera = null
  let lastW = 0
  let lastH = 0
  const hidden = []
  const reparented = []

  function beginWebGPUClip(renderer) {
    if (!renderer?.backend?.isWebGPUBackend && renderer?.isWebGPURenderer !== true) return false
    reparented.length = 0
    const kids = scene.children.slice()
    for (const kid of kids) {
      reparented.push(kid)
      clipGroup.add(kid)
    }
    scene.add(clipGroup)
    return true
  }

  function endWebGPUClip(usedGroup) {
    if (!usedGroup) return
    scene.remove(clipGroup)
    for (const kid of reparented) scene.add(kid)
    reparented.length = 0
  }

  // Mirror camera sits under the water. FrontSide banks cull away and leave
  // black holes; DoubleSide keeps those faces in the planar capture.
  // A true y=0 reflection reverses winding, and the pond snow heightfield
  // otherwise hides the reflected houses and mountains.
  const mirroredSides = []
  function revealMirrorFaces() {
    mirroredSides.length = 0
    scene.traverse((object) => {
      const material = object.material
      if (!material) return
      const list = Array.isArray(material) ? material : [material]
      for (const mat of list) {
        if (!mat || mat.side !== T.FrontSide) continue
        mirroredSides.push(mat, mat.side)
        mat.side = openSnow && object.name === 'pondSnow' ? T.BackSide : T.DoubleSide
        mat.needsUpdate = true
      }
    })
  }

  function restoreMirrorFaces() {
    for (let i = 0; i < mirroredSides.length; i += 2) {
      const mat = mirroredSides[i]
      mat.side = mirroredSides[i + 1]
      mat.needsUpdate = true
    }
    mirroredSides.length = 0
  }

  const skyDepthTest = []
  const skySides = []
  function showSkyDome() {
    skyDepthTest.length = 0
    skySides.length = 0
    forEachSkyDomeMesh(scene, (object) => {
      const material = object.material
      if (material && material.depthTest === false) {
        skyDepthTest.push(material)
        // Main film keeps the dome depthless; the mirror RT needs geometry to win.
        material.depthTest = true
      }
      // A true y=0 reflection reverses winding. The dome is BackSide for the
      // main camera, so the pond capture draws the opposite face or the sky
      // stays the clear colour and still water reads as a dark sheet.
      if (trueMirror && material && material.side === T.BackSide) {
        skySides.push(material, material.side)
        material.side = T.FrontSide
        material.needsUpdate = true
      }
      object.visible = true
    })
  }

  function hideSkyDome() {
    hideSkyDomeAtmosphere(scene)
    for (const material of skyDepthTest) material.depthTest = false
    skyDepthTest.length = 0
    for (let i = 0; i < skySides.length; i += 2) {
      const material = skySides[i]
      material.side = skySides[i + 1]
      material.needsUpdate = true
    }
    skySides.length = 0
  }

  /**
   * @param {import('three').WebGPURenderer|import('three').WebGLRenderer} renderer
   * @param {import('three').Camera} camera
   * @param {number} time Seconds (same clock as the game loop)
   * @param {object} bind
   * @param {number} bind.weight 0…1 blend into the water shader
   * @param {import('three').Matrix4} bind.projectionMatrix Written with mirror VP
   * @param {{ value: import('three').Texture }} [bind.textureUniform] Optional texture() node / uniform to assign
   * @returns {boolean} Whether a new reflection was captured
   */
  function update(renderer, camera, time, { weight, projectionMatrix, textureUniform }) {
    planarMirrorStats.attempts++
    if (mirrorsDisabled() || !(weight > 0) || !camera) {
      planarMirrorStats.skippedWeight++
      return false
    }
    // Shared water uniforms: split-screen alternates cameras each draw. Reusing a
    // capture from the other viewport leaves the wrong mirrorMatrix / colour on screen.
    // Only throttle when the same camera asks again within the interval.
    const interval = getInterval()
    if (
      interval > 0 &&
      camera === lastCamera &&
      time > captured &&
      time - captured < interval
    ) {
      planarMirrorStats.skippedThrottle++
      return false
    }

    const limit = getLimit()
    const w = Math.max(1, Math.round(limit * Math.min(camera.aspect, 1)))
    const h = Math.max(1, Math.round(limit * Math.min(1 / camera.aspect, 1)))
    if (w !== lastW || h !== lastH) {
      target.setSize(w, h)
      lastW = w
      lastH = h
    }
    planarMirrorStats.lastRtWidth = lastW
    planarMirrorStats.lastRtHeight = lastH

    camera.updateMatrixWorld()
    mirror.copy(camera)
    mirror.matrixAutoUpdate = false
    // Keep the reflected view matrix explicit. updateMatrixWorld rebuilds the
    // inverse from decomposed TRS, which is the wrong path for a mirror scale.
    mirror.matrixWorldAutoUpdate = false
    // Pond water needs the true y=0 reflection so plane UVs match the view.
    // Fjordrush keeps the previous X flip; its bank sample was tuned to that.
    if (trueMirror) mirror.matrix.copy(camera.matrixWorld)
    else mirror.matrix.copy(camera.matrixWorld).scale(flip)
    for (const i of [1, 5, 9, 13]) mirror.matrix.elements[i] *= -1
    mirror.matrixWorld.copy(mirror.matrix)
    mirror.matrixWorldInverse.copy(mirror.matrixWorld).invert()
    projectionMatrix.multiplyMatrices(mirror.projectionMatrix, mirror.matrixWorldInverse)
    if (textureUniform) textureUniform.value = target.texture

    const prev = renderer.getRenderTarget()
    const planes = renderer.clippingPlanes
    const shadows = renderer.shadowMap?.autoUpdate
    hidden.length = 0
    for (const object of getHide()) {
      if (!object || object.visible === false) continue
      hidden.push(object)
      object.visible = false
    }
    let usedGroup = false
    try {
      usedGroup = beginWebGPUClip(renderer)
      if (!usedGroup) renderer.clippingPlanes = clip
      if (renderer.shadowMap) renderer.shadowMap.autoUpdate = false
      // Allocate depth format before any scene NodeMaterial pipeline builds (LOM-29).
      if (typeof renderer.initRenderTarget === 'function') {
        renderer.initRenderTarget(target)
      }
      hideSkyDomeAtmosphere(scene)
      primeDepthAttachment(renderer, target)
      revealMirrorFaces()
      // Depth is primed; the depthless sky dome can fill mirror misses with sky.
      showSkyDome()
      renderer.setRenderTarget(target)
      renderer.render(scene, mirror)
      captured = time
      lastCamera = camera
      planarMirrorStats.renders++
      return true
    } finally {
      renderer.setRenderTarget(prev)
      if (renderer.shadowMap) renderer.shadowMap.autoUpdate = shadows
      if (!usedGroup) renderer.clippingPlanes = planes
      endWebGPUClip(usedGroup)
      hideSkyDome()
      restoreMirrorFaces()
      for (const object of hidden) object.visible = true
      hidden.length = 0
    }
  }

  return {
    target,
    update,
    reset() {
      captured = -Infinity
      lastCamera = null
    },
    dispose() {
      target.dispose()
    },
  }
}

if (typeof window !== 'undefined') {
  window.__LOMMEHOPP_MIRROR__ = {
    stats: planarMirrorStats,
    reset: resetPlanarMirrorStats,
    disabled: mirrorsDisabled,
  }
}
