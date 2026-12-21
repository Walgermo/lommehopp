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
  // Fractions of maxFar. The first cascade ends ~10–13 units out: the rider,
  // the nearest trees and the track around them. Kvalitet's three cascades
  // stop at 64 units (the old single map reached ~60 down the fall line) so
  // its middle cascade (≈2.7 cm texels, 10–29 units) is sharper than the
  // old 3.7 cm map; ultra reaches further.
  const reach = (features.sunMapSize ?? 2048) >= 2048 && features.sunReach === 'far'
  const plans = {
    2: { splits: [0.22, 1], maxFar: 72 },
    3: reach ? { splits: [0.12, 0.38, 1], maxFar: 110 } : { splits: [0.16, 0.45, 1], maxFar: 64 },
  }
  const { splits, maxFar } = plans[Math.min(3, cascades)]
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
 * PCF radius (texels) per cascade for one world-space filter width: the
 * blur the light's own single map had (`radius` texels of `texel` metres).
 * Standard practice for cascades: the penumbra should not widen with the
 * cascade's texel size. Clamped to the soft-shadow filter's useful range.
 *
 * @param {number} radius single-map radius in texels
 * @param {number} texel single-map texel size in world units
 * @param {number} cascadeTexel the cascade's texel size in world units
 */
export function cascadeRadius(radius, texel, cascadeTexel, min = 1.05, max = 4.2) {
  if (!(cascadeTexel > 0)) return radius
  return Math.min(max, Math.max(min, (radius * texel) / cascadeTexel))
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
  // World width of the single map's texels, for the per-cascade filter width.
  const singleWidth = Math.abs((shadow.camera.right ?? 25) - (shadow.camera.left ?? -25))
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
  const filter = () => {
    const texel = singleWidth / shadow.mapSize.x
    for (const { shadow: s } of csm.lights) {
      const cam = s.camera
      s.radius = cascadeRadius(shadow.radius, texel, Math.abs(cam.right - cam.left) / s.mapSize.x)
    }
  }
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
      filter()
    },
    /** Carry map size and softness from the light's own shadow over. */
    sync(mapSize = plan.mapSize) {
      for (const [i, { shadow: s }] of csm.lights.entries()) {
        s.bias = shadow.bias * (i + 1)
        s.normalBias = shadow.normalBias
        if (s.mapSize.x !== mapSize) {
          s.map?.dispose()
          s.map = null
          s.mapSize.setScalar(mapSize)
        }
      }
      filter()
    },
    dispose() {
      if (shadow.shadowNode === csm) shadow.shadowNode = undefined
      csm.dispose()
    },
  }
}
