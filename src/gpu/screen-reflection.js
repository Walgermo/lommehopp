import * as T from 'three/webgpu'
import {
  Fn,
  Loop,
  If,
  Break,
  float,
  int,
  bool,
  vec2,
  vec3,
  vec4,
  max,
  min,
  abs,
  all,
  any,
  lessThan,
  greaterThanEqual,
  smoothstep,
  pow,
  positionView,
  texture,
  uv,
  uniform,
} from 'three/tsl'
import { mirrorsDisabled } from './planar-mirror.js'
import { makeShaderQuad } from './shader-quad.js'
import { hideSkyDomeAtmosphere } from './atmosphere-pass.js'
import { primeDepthAttachment } from './metal-depth-stencil.js'
import {
  createReflectionPolicy,
  opaqueScale,
  estimatePondCoverage,
  pondRoughnessProxy,
  reflectionPolicyStats,
} from './reflection-policy.js'

export const opaqueSceneStats = {
  captures: 0,
  reuses: 0,
}

export function resetOpaqueSceneStats() {
  opaqueSceneStats.captures = 0
  opaqueSceneStats.reuses = 0
}

/**
 * Pond uses opaque+SSR for kvalitet/ultra (tier > 0). Same path for everyone —
 * no feature flag. Lav keeps the cheap sky/peaks fallback (no secondary draw).
 * `?mirror=off` still disables reflection capture for A/B benches.
 */
export function screenReflectionEnabled(tier = 1) {
  return !mirrorsDisabled() && tier > 0
}

/**
 * Growing-step screen-space reflection against an opaque colour + linear view-Z buffer.
 * Depth is a packed R32F colour texture (positive camera distance), never a DepthTexture —
 * sampling DepthTexture from NodeMaterials left depthStencil.format undefined on Metal.
 *
 * @returns {import('three/tsl').Node} vec4(rgb, confidence)
 */
export function screenReflectionSample({
  colour,
  depth,
  viewProj,
  nearFar,
  origin,
  direction,
  noise,
  first = 0.08,
  reach = 48,
  ceiling = 80,
  steps = 22,
  flipY = false,
}) {
  return Fn(() => {
    const c0 = viewProj.mul(vec4(origin, 1))
    const cd = viewProj.mul(vec4(direction, 0))
    // WebGPU colour targets use v=0 at the top. NDC y=+1 is the top of the film.
    const sampleUV = (clip) => {
      const ndc = clip.xy.div(clip.w)
      const v = flipY ? float(0.5).sub(ndc.y.mul(0.5)) : ndc.y.mul(0.5).add(0.5)
      return vec2(ndc.x.mul(0.5).add(0.5), v)
    }
    const t = float(first).mul(float(1).add(noise)).toVar()
    const grow = max(float(1.26), pow(max(float(reach).div(max(t, 0.02)), 1), float(1).div(steps)))
    const last = float(0).toVar()
    const front = bool(true).toVar()
    const hitRgb = vec3(0).toVar()
    const hitA = float(0).toVar()
    const done = bool(false).toVar()

    Loop({ start: int(0), end: int(steps), type: 'int', condition: '<' }, () => {
      If(done, () => {
        Break()
      })
      If(origin.y.add(direction.y.mul(t)).greaterThan(ceiling), () => {
        done.assign(true)
        Break()
      })
      const c = c0.add(cd.mul(t))
      If(c.w.lessThan(nearFar.x), () => {
        done.assign(true)
        Break()
      })
      const at = sampleUV(c).toVar()
      If(any(lessThan(at, vec2(0))).or(any(greaterThanEqual(at, vec2(1)))), () => {
        done.assign(true)
        Break()
      })
      // Packed linear view distance (R32F colour). Cleared texels stay ~0.
      const sceneDist = depth.sample(at).x
      const background = sceneDist.lessThan(0.001)
      const gap = c.w.sub(sceneDist)
      If(
        background
          .not()
          .and(gap.greaterThan(0))
          .and(gap.lessThan(float(0.35).add(t.mul(0.35)))),
        () => {
          If(front, () => {
            const a = last.toVar()
            const b = t.toVar()
            Loop({ start: int(0), end: int(5), type: 'int', condition: '<' }, () => {
              const m = a.add(b).mul(0.5)
              const cm = c0.add(cd.mul(m))
              const am = sampleUV(cm)
              const md = depth.sample(am).x
              If(cm.w.greaterThan(md), () => {
                b.assign(m)
              }).Else(() => {
                a.assign(m)
              })
            })
            const ch = c0.add(cd.mul(b))
            const ah = sampleUV(ch)
            const behind = ch.w.sub(depth.sample(ah).x)
            const thickness = float(0.1).add(ch.w.mul(0.02)).add(abs(cd.w).mul(b.sub(a)).mul(2))
            If(
              behind.lessThan(thickness).and(all(greaterThanEqual(ah, vec2(0)))).and(all(lessThan(ah, vec2(1)))),
              () => {
                const e = min(min(ah.x, float(1).sub(ah.x)), min(ah.y, float(1).sub(ah.y)))
                hitRgb.assign(colour.sample(ah).rgb)
                hitA.assign(smoothstep(0, 0.06, e))
                done.assign(true)
              },
            )
          })
          front.assign(false)
        },
      ).Else(() => {
        front.assign(background.or(gap.lessThanEqual(0)))
      })
      last.assign(t)
      t.mulAssign(grow)
    })

    return vec4(hitRgb, hitA)
  })()
}

/**
 * Opaque colour capture + a second override pass that packs linear view-Z into an
 * R32F colour target. No DepthTexture is created or sampled — Metal LOM-29 left
 * depthStencil.format undefined whenever a NodeMaterial touched DepthTexture
 * (NodeMaterial_359), including the prior depth→colour blit that still sampled it.
 *
 * Callers composite water into the same RT with the pad camera, then blit the
 * cropped centre to the screen.
 */
export function makeOpaqueScenePass({ scene, getHide, getGuard = () => 0.08, getScale = () => 1 }) {
  // Cleared view-Z stand-in (0 = background). Materials never sample a DepthTexture.
  const depthPlaceholder = new T.DataTexture(new Float32Array([0]), 1, 1, T.RedFormat, T.FloatType)
  depthPlaceholder.needsUpdate = true
  depthPlaceholder.name = 'opaqueSceneDepthPlaceholder'

  // Internal depth for opaque order. samples=0. No explicit Float DepthTexture —
  // that washed vannsklie fog-void (Mac e9fe582). Sky is hidden on first capture
  // so depth allocates before skyDomeAtmosphere compiles.
  const target = new T.RenderTarget(1, 1, {
    colorSpace: T.SRGBColorSpace,
    depthBuffer: true,
    stencilBuffer: false,
    samples: 0,
  })
  target.texture.name = 'opaqueSceneColour'
  target.texture.minFilter = T.LinearFilter
  target.texture.magFilter = T.LinearFilter

  // View-Z pack is colour-only (no depth attachment) so opaqueViewZPack never needs
  // a depthStencil state. RGBA + NoBlending stays Metal-legal (Mac 56a4d69).
  const depthColor = new T.RenderTarget(1, 1, {
    type: T.FloatType,
    format: T.RGBAFormat,
    colorSpace: T.NoColorSpace,
    depthBuffer: false,
    stencilBuffer: false,
  })
  depthColor.texture.name = 'opaqueSceneViewZ'
  // Packed view-Z must stay nearest: linear filtering blends sky (0) with
  // mountain depth and reprints the silhouette as a gray torn fringe.
  depthColor.texture.minFilter = T.NearestFilter
  depthColor.texture.magFilter = T.NearestFilter

  const depthMaterial = new T.NodeMaterial()
  depthMaterial.name = 'opaqueViewZPack'
  depthMaterial.fog = false
  depthMaterial.transparent = false
  depthMaterial.blending = T.NoBlending
  depthMaterial.depthTest = false
  depthMaterial.depthWrite = false
  depthMaterial.toneMapped = false
  // Positive camera distance — matches clip.w comparisons in SSR / soft-occlude.
  depthMaterial.fragmentNode = Fn(() => vec4(positionView.z.negate(), 0, 0, 1))()

  const pad = new T.PerspectiveCamera()
  const size = new T.Vector2()
  const viewProj = new T.Matrix4()
  const nearFar = new T.Vector2()
  const clearScratch = new T.Color()
  let lastW = 0
  let lastH = 0
  let lastGuard = 0
  let hasCapture = false
  let depthPacked = false
  const hidden = []

  function bindPackedDepth(bind) {
    if (!bind?.depth) return
    bind.depth.value = depthPacked ? depthColor.texture : depthPlaceholder
  }

  function syncPad(camera, guard) {
    pad.copy(camera)
    pad.near = camera.near
    pad.far = camera.far
    pad.aspect = camera.aspect
    pad.fov = camera.fov
    pad.clearViewOffset?.()
    if (camera.view) {
      const v = camera.view
      const gx = Math.round(v.width * guard)
      const gy = Math.round(v.height * guard)
      pad.setViewOffset(
        v.fullWidth,
        v.fullHeight,
        v.offsetX - gx,
        v.offsetY - gy,
        v.width + 2 * gx,
        v.height + 2 * gy,
      )
    } else {
      pad.fov = camera.fov * (1 + 2 * guard)
    }
    pad.updateProjectionMatrix()
    pad.updateMatrixWorld(true)
    viewProj.multiplyMatrices(pad.projectionMatrix, pad.matrixWorldInverse)
    nearFar.set(pad.near, pad.far)
    lastGuard = guard
  }

  function hideForCapture() {
    hidden.length = 0
    for (const object of getHide()) {
      if (!object || object.visible === false) continue
      hidden.push(object)
      object.visible = false
    }
  }

  function restoreHidden() {
    for (const object of hidden) object.visible = true
    hidden.length = 0
  }

  /** Second scene pass: override materials write linear view-Z into a colour RT. */
  function packViewZ(renderer) {
    if (depthColor.width !== lastW || depthColor.height !== lastH) {
      depthColor.setSize(lastW, lastH)
    }
    // Allocate internal depth format before opaqueViewZPack compiles (Metal LOM-29).
    if (typeof renderer.initRenderTarget === 'function') {
      renderer.initRenderTarget(depthColor)
    }
    const prev = renderer.getRenderTarget()
    const prevOverride = scene.overrideMaterial
    const prevAutoClear = renderer.autoClear
    const hadClearColor = typeof renderer.getClearColor === 'function'
    const prevAlpha = hadClearColor && typeof renderer.getClearAlpha === 'function' ? renderer.getClearAlpha() : 1
    if (hadClearColor) renderer.getClearColor(clearScratch)
    try {
      scene.overrideMaterial = depthMaterial
      // Cleared texels stay 0 → background in SSR / soft-occlude.
      if (typeof renderer.setClearColor === 'function') renderer.setClearColor(0x000000, 1)
      renderer.autoClear = true
      renderer.setRenderTarget(depthColor)
      renderer.render(scene, pad)
      depthPacked = true
    } finally {
      scene.overrideMaterial = prevOverride
      renderer.autoClear = prevAutoClear
      if (hadClearColor && typeof renderer.setClearColor === 'function') {
        renderer.setClearColor(clearScratch, prevAlpha)
      }
      renderer.setRenderTarget(prev)
    }
  }

  /** Hold last colour/depth + viewProj (no scene redraw). */
  function rebind(bind) {
    if (!hasCapture || !bind || !depthPacked) return false
    if (bind.viewProj) bind.viewProj.copy(viewProj)
    if (bind.nearFar) bind.nearFar.copy(nearFar)
    if (bind.colour) bind.colour.value = target.texture
    bindPackedDepth(bind)
    opaqueSceneStats.reuses++
    return true
  }

  /**
   * @param {import('three').WebGPURenderer|import('three').WebGLRenderer} renderer
   * @param {import('three').Camera} camera
   * @param {object} bind
   * @returns {boolean}
   */
  function capture(renderer, camera, bind) {
    if (!camera) return false
    const guard = Math.max(0, getGuard())
    const scale = Math.max(0.25, getScale())
    renderer.getDrawingBufferSize(size)
    const w = Math.max(1, Math.round(size.x * scale * (1 + 2 * guard)))
    const h = Math.max(1, Math.round(size.y * scale * (1 + 2 * guard)))
    if (w !== lastW || h !== lastH) {
      depthPacked = false
      bindPackedDepth(bind)
      target.setSize(w, h)
      lastW = w
      lastH = h
    }

    syncPad(camera, guard)
    bind.viewProj.copy(viewProj)
    bind.nearFar.set(pad.near, pad.far)
    if (bind.colour) bind.colour.value = target.texture
    bindPackedDepth(bind)

    const prev = renderer.getRenderTarget()
    const shadows = renderer.shadowMap?.autoUpdate
    hideForCapture()
    hideSkyDomeAtmosphere(scene)
    try {
      if (renderer.shadowMap) renderer.shadowMap.autoUpdate = false
      if (typeof renderer.initRenderTarget === 'function') {
        renderer.initRenderTarget(target)
        renderer.initRenderTarget(depthColor)
      }
      primeDepthAttachment(renderer, target)
      renderer.setRenderTarget(target)
      renderer.render(scene, pad)
      hasCapture = true
      packViewZ(renderer)
      bindPackedDepth(bind)
      opaqueSceneStats.captures++
      return true
    } finally {
      renderer.setRenderTarget(prev)
      if (renderer.shadowMap) renderer.shadowMap.autoUpdate = shadows
      restoreHidden()
    }
  }

  /**
   * Capture or reuse per `decision.capture` from `createReflectionPolicy().decide()`.
   * @returns {'captured'|'reused'|false}
   */
  function captureOrReuse(renderer, camera, bind, decision) {
    if (!decision || !(decision.scale > 0)) return false
    if (decision.reuse && !decision.capture && hasCapture) {
      return rebind(bind) ? 'reused' : false
    }
    return capture(renderer, camera, bind) ? 'captured' : false
  }

  return {
    target,
    pad,
    get guard() {
      return lastGuard
    },
    get hasCapture() {
      return hasCapture
    },
    capture,
    rebind,
    captureOrReuse,
    dispose() {
      target.dispose()
      depthPlaceholder.dispose()
      depthColor.dispose()
      depthMaterial.dispose()
      hasCapture = false
      depthPacked = false
    },
  }
}

/**
 * Integration helper for pond/rush once LOM-12 releases `pond/water.js`.
 * Owns policy + opaque pass; caller supplies hide list / guard / bind uniforms.
 *
 * Wire sketch (in pond drawPicture, after release):
 *   const scheduled = createScheduledOpaqueReflection({ scene, tier, getHide, getGuard })
 *   const result = scheduled.update(renderer, camera, time, bind, { weight, run })
 *
 * Optional: multiply SSR hit confidence by LOM-12 `optics.js` fresnelDielectric /
 * specularGGX when those land — do not invent optics here.
 *
 * @param {object} options
 * @param {import('three').Scene} options.scene
 * @param {number} [options.tier=1]
 * @param {() => import('three').Object3D[]} [options.getHide]
 * @param {() => number} [options.getGuard]
 */
export function createScheduledOpaqueReflection({
  scene,
  tier = 1,
  getHide = () => [],
  getGuard = () => (tier === 2 ? 0.1 : 0.08),
}) {
  const policy = createReflectionPolicy({ tier })
  let plannedScale = opaqueScale({
    tier,
    coverage: 1,
    roughness: 0.28,
    weight: 1,
  })
  const opaque = makeOpaqueScenePass({
    scene,
    getHide,
    getGuard,
    getScale: () => plannedScale || 0.55,
  })

  return {
    opaque,
    policy,
    /**
     * @param {import('three').WebGPURenderer|import('three').WebGLRenderer} renderer
     * @param {import('three').Camera} camera
     * @param {number} time
     * @param {object} bind colour/depth/viewProj/nearFar
     * @param {{ weight: number, run?: object, coverage?: number, roughness?: number }} ctx
     */
    update(renderer, camera, time, bind, ctx) {
      const weight = ctx?.weight ?? 0
      const roughness = ctx?.roughness ?? pondRoughnessProxy(ctx?.run)
      const coverage = ctx?.coverage ?? estimatePondCoverage(camera)
      const decision = policy.decide({
        time,
        camera,
        weight,
        run: ctx?.run,
        coverage,
        roughness,
      })
      plannedScale = decision.scale
      if (!(decision.scale > 0)) return { ...decision, result: false }
      const result = opaque.captureOrReuse(renderer, camera, bind, decision)
      if (result === 'captured') policy.markCaptured(time, camera)
      return { ...decision, result }
    },
    invalidate(reason) {
      policy.invalidate(reason)
    },
    reset() {
      policy.reset()
    },
    dispose() {
      opaque.dispose()
    },
  }
}

/** Fullscreen blit that crops the guard band back to the main film gate. */
export function makeGuardBlit() {
  const map = texture(new T.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1))
  const guard = uniform(0)
  const quad = makeShaderQuad({
    fragmentNode: Fn(() => {
      const g = guard
      const st = uv().mul(float(1).sub(g.mul(2))).add(g)
      return vec4(map.sample(st).rgb, 1)
    })(),
  })
  return {
    /**
     * @param {import('three').WebGPURenderer|import('three').WebGLRenderer} renderer
     * @param {import('three').Texture} colour
     * @param {number} g
     */
    render(renderer, colour, g = 0) {
      map.value = colour
      guard.value = g
      const prev = renderer.autoClear
      renderer.autoClear = true
      quad.render(renderer)
      renderer.autoClear = prev
    },
    dispose() {
      quad.dispose()
    },
  }
}

if (typeof window !== 'undefined') {
  window.__LOMMEHOPP_SSR__ = {
    enabled: screenReflectionEnabled,
    opaqueStats: opaqueSceneStats,
    resetOpaque: resetOpaqueSceneStats,
    policyStats: reflectionPolicyStats,
  }
}
