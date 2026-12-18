import * as T from 'three/webgpu'
import { hideSkyDomeAtmosphere, restoreSkyDomeAtmosphere } from './sky-dome-pass.js'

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
 * @param {() => number} options.getLimit Max RT edge length in pixels
 * @param {() => number} options.getInterval Min seconds between captures (0 = every call)
 */
export function makePlanarMirrorPass({
  scene,
  getHide = () => [],
  clipBias = 0.025,
  getLimit,
  getInterval,
}) {
  // Internal depth + samples=0. No explicit Float DepthTexture (Mac e9fe582 fog-void).
  // Sky is hidden on first capture so depth allocates before skyDomeAtmosphere compiles.
  const target = new T.RenderTarget(1, 1, {
    depthBuffer: true,
    stencilBuffer: false,
    samples: 0,
  })
  target.texture.name = 'planarMirrorColour'
  const mirror = new T.PerspectiveCamera()
  const flip = new T.Vector3(-1, 1, 1)
  const clip = [new T.Plane(new T.Vector3(0, 1, 0), clipBias)]
  let captured = -Infinity
  let lastCamera = null
  let lastW = 0
  let lastH = 0
  const hidden = []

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
    mirror.matrix.copy(camera.matrixWorld).scale(flip)
    for (const i of [1, 5, 9, 13]) mirror.matrix.elements[i] *= -1
    mirror.updateMatrixWorld(true)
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
    try {
      renderer.clippingPlanes = clip
      if (renderer.shadowMap) renderer.shadowMap.autoUpdate = false
      // Allocate depth format before any scene NodeMaterial pipeline builds (LOM-29).
      if (typeof renderer.initRenderTarget === 'function') {
        renderer.initRenderTarget(target)
      }
      // Exclude skyDomeAtmosphere — it must not compile against this depth RT (Mac e9fe582).
      const skyHidden = hideSkyDomeAtmosphere(scene)
      try {
        renderer.setRenderTarget(target)
        renderer.render(scene, mirror)
      } finally {
        restoreSkyDomeAtmosphere(skyHidden)
      }
      captured = time
      lastCamera = camera
      planarMirrorStats.renders++
      return true
    } finally {
      renderer.setRenderTarget(prev)
      if (renderer.shadowMap) renderer.shadowMap.autoUpdate = shadows
      renderer.clippingPlanes = planes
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
