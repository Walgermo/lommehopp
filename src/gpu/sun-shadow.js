/**
 * Cascaded sun shadows (three r187 CSMShadowNode) for scenes with one key
 * directional light.
 *
 * One fixed ortho box either covers too little of a long descent or spends
 * its texels far from the rider. Cascades split the view frustum: a tight
 * near cascade gives contact-sharp shadows at the rider's feet, wider ones
 * reach further down the hill. CSMShadowNode snaps each cascade to its own
 * texel grid, so the shadows do not shimmer as the camera moves.
 *
 * The cascades are clones of the light's shadow taken when attached; `sync`
 * carries later map-size, softness and bias changes over. The node binds to
 * the camera given here (not to whichever camera first compiles a lit
 * material, as CSMShadowNode does by default).
 *
 * Nothing samples the sun's shadow map outside the lit pass: the lens light
 * shafts march an analytic volume, and the planar mirrors render with the
 * same shadow nodes. Cascades work on the WebGL and WebGPU backends alike.
 */
import { CSMShadowNode } from 'three/addons/csm/CSMShadowNode.js'

/**
 * Cascade layout for `renderFeatures(tier)`. Pure, for tests and docs.
 *
 * @param {{ sunCascades: number, sunMapSize?: number }} features
 */
export function sunShadowPlan(features) {
  const cascades = features?.sunCascades ?? 0
  if (cascades < 2) return null
  // Fractions of maxFar. The first cascade ends ~13–16 units out: the rider,
  // the nearest trees and the track around them.
  const ultra = cascades >= 3
  const maxFar = ultra ? 110 : 72
  const splits = ultra ? [0.12, 0.38, 1] : [0.22, 1]
  return {
    cascades: splits.length,
    splits,
    maxFar,
    mapSize: features.sunMapSize || 2048,
    // Casters up to this far behind a cascade still land in it.
    lightMargin: 90,
    near: 0.5,
    far: 90 + maxFar * 2.2,
  }
}

/**
 * Memory for the plan's depth maps (32-bit depth), in bytes.
 *
 * @param {ReturnType<typeof sunShadowPlan>} plan
 */
export function sunShadowBytes(plan) {
  return plan ? plan.cascades * plan.mapSize * plan.mapSize * 4 : 0
}

/**
 * Attach cascades to `light` for `camera`. Returns null without a plan.
 *
 * @param {import('three/webgpu').DirectionalLight} light
 * @param {import('three/webgpu').Camera} camera
 * @param {import('three/webgpu').Renderer} renderer
 * @param {ReturnType<typeof sunShadowPlan>} plan
 */
export function attachSunCascades(light, camera, renderer, plan) {
  if (!plan) return null
  const shadow = light.shadow
  // The cascades clone these: depth range for the light margin, and the
  // single-map bias rescaled to the longer range (same world offset).
  const bias = (shadow.bias * (shadow.camera.far - shadow.camera.near)) / (plan.far - plan.near)
  shadow.camera.near = plan.near
  shadow.camera.far = plan.far
  shadow.bias = bias
  shadow.mapSize.setScalar(plan.mapSize)
  shadow.map?.dispose()
  shadow.map = null
  const csm = new CSMShadowNode(light, {
    cascades: plan.cascades,
    maxFar: plan.maxFar,
    mode: 'custom',
    lightMargin: plan.lightMargin,
    customSplitsCallback(amount, near, far, target) {
      for (const split of plan.splits) target.push(split)
    },
  })
  csm.fade = true
  // Bind to the main camera now; see the module comment.
  csm._init({ camera, renderer })
  shadow.shadowNode = csm
  let fov = camera.fov,
    aspect = camera.aspect,
    near = camera.near,
    zoom = camera.zoom
  return {
    node: csm,
    plan,
    /** Re-split after the camera's projection changed. Cheap when it did not. */
    update() {
      if (camera.fov === fov && camera.aspect === aspect && camera.near === near && camera.zoom === zoom) return
      fov = camera.fov
      aspect = camera.aspect
      near = camera.near
      zoom = camera.zoom
      csm.updateFrustums()
    },
    /** Carry map size and softness from the light's own shadow over. */
    sync(mapSize = plan.mapSize) {
      for (const [i, { shadow: s }] of csm.lights.entries()) {
        s.radius = shadow.radius
        s.bias = shadow.bias * (i + 1)
        s.normalBias = shadow.normalBias
        if (s.mapSize.x !== mapSize) {
          s.map?.dispose()
          s.map = null
          s.mapSize.setScalar(mapSize)
        }
      }
    },
    dispose() {
      if (shadow.shadowNode === csm) shadow.shadowNode = undefined
      csm.dispose()
    },
  }
}
