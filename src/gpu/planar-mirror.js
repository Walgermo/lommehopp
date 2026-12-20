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

// The planar and SSR colour targets share an attachment format. r187
// otherwise reuses the same render objects and rebuilds their shaders
// every time the mirror clipping plane appears or disappears.
function drawMirror(object, scene, camera, geometry, material, group, lights, clipping) {
  this.renderObject(object, scene, camera, geometry, material, group, lights, clipping, 'planarMirror')
}

export const planarMirrorStats = {
  attempts: 0,
  renders: 0,
  resizes: 0,
  skippedWeight: 0,
  skippedThrottle: 0,
  lastRtWidth: 0,
  lastRtHeight: 0,
}

export function resetPlanarMirrorStats() {
  planarMirrorStats.attempts = 0
  planarMirrorStats.renders = 0
  planarMirrorStats.resizes = 0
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
 * @param {boolean} [options.trueMirror=false] Pond uses a true y=0 reflection.
 *   Fjordrush keeps the previous X-flipped camera.
 * @param {number} [options.sizeStep=0] Quantize a changing target limit in pixels
 * @param {() => number} options.getLimit Max RT edge length in pixels
 * @param {() => number} options.getInterval Min seconds between captures (0 = every call)
 */
export function makePlanarMirrorPass({
  scene,
  getHide = () => [],
  clipBias = 0.025,
  trueMirror = false,
  getLimit,
  getInterval,
  sizeStep = 0,
}) {
  const flip = new T.Vector3(-1, 1, 1)
  // Internal depth + samples=0. No explicit Float DepthTexture (Mac e9fe582 fog-void).
  // Sky is hidden on first capture so depth allocates before skyDomeAtmosphere compiles.
  const primary = new T.RenderTarget(1, 1, {
    depthBuffer: true,
    stencilBuffer: false,
    samples: 0,
  })
  primary.texture.name = 'planarMirrorColour'
  const mirror = new T.PerspectiveCamera()
  // Share one clipping context across cameras. In r187, changing the
  // ClippingGroup between halves invalidates every clipped render object.
  const views = new Map()
  let lastCapture = -Infinity
  const clip = [new T.Plane(new T.Vector3(0, 1, 0), clipBias)]
  // WebGPURenderer ignores renderer.clippingPlanes. ClippingGroup is the r187 path
  // that keeps the submerged bed and underside out of the planar capture.
  const clipGroup = new T.ClippingGroup()
  clipGroup.clippingPlanes = clip
  const hidden = []
  const reparented = []
  const cloneList = []
  const doubleSideClones = new WeakMap()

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

  // Mirror camera sits under the water. FrontSide banks can cull away and
  // leave black holes; DoubleSide keeps those faces in the planar capture.
  // The true y=0 pond camera keeps bank-snow winding front-facing, so the
  // heightfield stays on that same DoubleSide path. BackSide would cull it.
  // Swap cached DoubleSide clones instead of rewriting live materials: changing
  // `side` + needsUpdate every capture rebuilt pipelines on each mirror frame.
  const mirroredMeshes = []
  function doubleSideClone(mat) {
    let clone = doubleSideClones.get(mat)
    if (!clone) {
      clone = mat.clone()
      clone.side = T.DoubleSide
      clone.needsUpdate = true
      doubleSideClones.set(mat, clone)
      cloneList.push(clone)
    }
    return clone
  }

  function revealMirrorFaces() {
    mirroredMeshes.length = 0
    scene.traverse((object) => {
      const material = object.material
      if (!material) return
      if (Array.isArray(material)) {
        let swapped = false
        const next = material.map((mat) => {
          if (!mat || mat.side !== T.FrontSide) return mat
          swapped = true
          return doubleSideClone(mat)
        })
        if (!swapped) return
        mirroredMeshes.push(object, material)
        object.material = next
        return
      }
      if (material.side !== T.FrontSide) return
      mirroredMeshes.push(object, material)
      object.material = doubleSideClone(material)
    })
  }

  function restoreMirrorFaces() {
    for (let i = 0; i < mirroredMeshes.length; i += 2) {
      mirroredMeshes[i].material = mirroredMeshes[i + 1]
    }
    mirroredMeshes.length = 0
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
    let view = views.get(camera)
    if (!view) {
      view = {
        target: views.size ? primary.clone() : primary,
        capturedVP: new T.Matrix4(),
        captured: -Infinity,
        stagger: false,
        aspect: 0,
        limit: 0,
        pending: 0,
      }
      views.set(camera, view)
    }
    const { target, capturedVP, captured } = view
    // After simultaneous captures, renew the second view half a period
    // early so 30 Hz reflections alternate on a 60 Hz display.
    const interval = getInterval() * (view.stagger ? 0.5 : 1)
    if (camera.aspect === view.aspect && time > captured && time - captured < interval) {
      // Both views write to the same water material. Restore the matrix and
      // texture together even when reusing the last capture.
      projectionMatrix.copy(capturedVP)
      if (textureUniform) textureUniform.value = target.texture
      planarMirrorStats.skippedThrottle++
      return false
    }

    const desired = getLimit()
    if (sizeStep) {
      // Require two consecutive requests beyond a dead band. Bobbing on
      // either side of a rounding boundary should not resize a texture.
      const next = sizeStep * Math.round(desired / sizeStep)
      const outside = Math.abs(desired - view.limit) > sizeStep * 0.75
      if (!view.limit || (outside && view.pending === next)) view.limit = next
      view.pending = outside && view.limit !== next ? next : 0
    } else view.limit = desired
    const w = Math.max(1, Math.round(view.limit * Math.min(camera.aspect, 1)))
    const h = Math.max(1, Math.round(view.limit * Math.min(1 / camera.aspect, 1)))
    if (w !== target.width || h !== target.height) {
      if (view.aspect) planarMirrorStats.resizes++
      target.setSize(w, h)
    }
    planarMirrorStats.lastRtWidth = w
    planarMirrorStats.lastRtHeight = h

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

    const prev = renderer.getRenderTarget()
    const previousDraw = renderer.getRenderObjectFunction?.()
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
      // Pond true-mirror needs DoubleSide banks and the sky dome in the RT.
      // Fjordrush keeps the previous FrontSide / hidden-sky capture.
      if (trueMirror) {
        revealMirrorFaces()
        // Depth is primed; the depthless sky dome can fill mirror misses with sky.
        showSkyDome()
      }
      renderer.setRenderTarget(target)
      if (!previousDraw) renderer.setRenderObjectFunction?.(drawMirror)
      renderer.render(scene, mirror)
      capturedVP.multiplyMatrices(mirror.projectionMatrix, mirror.matrixWorldInverse)
      projectionMatrix.copy(capturedVP)
      if (textureUniform) textureUniform.value = target.texture
      view.stagger = views.size > 1 && lastCapture === time
      lastCapture = time
      view.captured = time
      view.aspect = camera.aspect
      planarMirrorStats.renders++
      return true
    } finally {
      if (!previousDraw) renderer.setRenderObjectFunction?.(previousDraw)
      renderer.setRenderTarget(prev)
      if (renderer.shadowMap) renderer.shadowMap.autoUpdate = shadows
      if (!usedGroup) renderer.clippingPlanes = planes
      endWebGPUClip(usedGroup)
      if (trueMirror) {
        hideSkyDome()
        restoreMirrorFaces()
      }
      for (const object of hidden) object.visible = true
      hidden.length = 0
    }
  }

  function releaseViews() {
    for (const view of views.values()) view.target.dispose()
    views.clear()
  }

  return {
    target: primary,
    update,
    releaseViews,
    reset() {
      for (const view of views.values()) view.captured = -Infinity
    },
    dispose() {
      releaseViews()
      for (const clone of cloneList) clone.dispose()
      cloneList.length = 0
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
