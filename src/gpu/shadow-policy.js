import { realNow } from './real-clock.js'

/**
 * Shared shadow-map update policy.
 *
 * Three re-renders every shadow map on every frame (and again for each extra
 * camera: mirrors, SSR captures, split-screen) while `shadow.autoUpdate` is
 * on. The main game's sun map is up to 3072² on ultra. This policy turns
 * autoUpdate off for every shadow-casting light in a scene and sets
 * `shadow.needsUpdate` only when the map would actually change:
 *
 * - the light, its target (the shadow frustum centre) or the shadow camera
 *   bounds / map size changed since the last update (position tolerance a
 *   quarter shadow texel, so a slow drift still accumulates into an update);
 * - any visible shadow caster changed: its world matrix, visibility,
 *   instance matrices / count, geometry, draw range, morph weights or
 *   skeleton (the rider, ragdoll, props, streamed terrain);
 * - `invalidate()` was called (camera cuts, teleports, resets);
 * - nothing of the above changed for `idleRefresh[tier]` frames, so casters
 *   animated in a vertex shader (wind sway) or by rewriting their vertices
 *   (flags) keep moving at a reduced rate on static screens.
 *
 * The map and its matrix are always rendered together, so a skipped update
 * never misaligns shadows; it only reuses identical work. Checks run in the
 * scene's onBeforeRender, after Three has updated world matrices for the
 * frame and before the lights' shadow passes.
 */

/** Frames between refreshes when nothing moved, by quality tier (ytelse, kvalitet, ultra). */
export const IDLE_REFRESH = [12, 6, 3]

const EPSILON = 1e-6
const drawable = (o) => o.isMesh || o.isPoints || o.isLine || o.isSprite

function grow(array, n) {
  if (array.length >= n) return array
  const next = new Float64Array(Math.max(n, array.length * 2, 256))
  next.set(array)
  return next
}

/**
 * @param {import('three').Scene} scene
 * @param {object} [options]
 * @param {() => number} [options.tier] Current quality tier index (0-2).
 * @param {number[]} [options.idleRefresh]
 * @param {(object: import('three').Object3D) => boolean} [options.ignore] Casters whose motion never needs a refresh.
 */
export function shadowPolicy(scene, { tier = () => 1, idleRefresh = IDLE_REFRESH, ignore } = {}) {
  const stats = { checks: 0, updates: 0, skipped: 0, casters: 0, ms: 0 }
  const lights = []
  const shadowCameras = new Set()
  const owners = [],
    starts = []
  let casters = new Float64Array(1024),
    previous = new Float64Array(1024),
    previousLength = -1,
    lightState = new Float64Array(64),
    previousLights = new Float64Array(64),
    previousLightCount = -1,
    idle = 0,
    forced = true,
    n = 0

  const push = (v) => {
    if (n >= casters.length) casters = grow(casters, n + 1)
    casters[n++] = v
  }
  function sample(o) {
    if (!o.visible) return
    if (o.isLight) {
      if (o.castShadow && o.shadow) lights.push(o)
      return
    }
    if (o.castShadow && drawable(o) && !ignore?.(o)) {
      stats.casters++
      owners.push(o)
      starts.push(n)
      const m = o.matrixWorld.elements
      for (let i = 0; i < 16; i++) push(m[i])
      const g = o.geometry
      if (g) {
        // Vertex animation (flags, cloth) is left to the idle refresh, like
        // shader-animated casters: a fluttering flag would otherwise
        // re-render the whole map every frame on static screens.
        push(g.id)
        push(g.drawRange.start)
        push(g.drawRange.count)
      }
      if (o.isInstancedMesh) {
        push(o.count)
        push(o.instanceMatrix.version)
      } else if (g?.isInstancedBufferGeometry) push(g.instanceCount)
      const morph = o.morphTargetInfluences
      if (morph) for (let i = 0; i < morph.length; i++) push(morph[i])
      if (o.isSkinnedMesh)
        for (const bone of o.skeleton.bones) for (const v of bone.matrixWorld.elements) push(v)
    }
    const children = o.children
    for (let i = 0; i < children.length; i++) sample(children[i])
  }

  function lightsMoved() {
    let k = 0
    const write = (v) => {
      if (k >= lightState.length) lightState = grow(lightState, k + 1)
      lightState[k++] = v
    }
    for (const light of lights) {
      const { shadow } = light
      shadowCameras.add(shadow.camera)
      if (shadow.autoUpdate) {
        shadow.autoUpdate = false
        forced = true
      }
      const cam = shadow.camera
      const texel = cam.isOrthographicCamera ? (cam.right - cam.left) / shadow.mapSize.x : 0
      write(light.id)
      write(texel)
      for (const v of light.matrixWorld.elements) write(v)
      const target = light.target?.matrixWorld.elements
      for (let i = 0; i < 16; i++) write(target ? target[i] : 0)
      ;(write(cam.left ?? 0), write(cam.right ?? 0), write(cam.top ?? 0), write(cam.bottom ?? 0))
      ;(write(cam.near), write(cam.far), write(cam.fov ?? 0))
      ;(write(shadow.mapSize.x), write(shadow.mapSize.y))
      ;(write(light.angle ?? 0), write(light.distance ?? 0))
    }
    let moved = k !== previousLightCount
    for (let i = 0; i < k && !moved;) {
      // Positions (translation columns) may drift up to a quarter texel.
      const texel = lightState[i + 1]
      const end = i + 2 + 16 + 16 + 11
      for (let j = i; j < end && j < k; j++) {
        const column = (j - i - 2) % 16
        const translation = j >= i + 2 && j < i + 34 && column >= 12 && column <= 14
        const tolerance = translation && texel > 0 ? texel * 0.25 : EPSILON
        if (Math.abs(lightState[j] - previousLights[j]) > tolerance) {
          moved = true
          break
        }
      }
      i = end
    }
    return { moved, length: k }
  }

  let lastFrame
  function check(camera, frame) {
    // Shadow passes render the same scene; depthless sky captures see no light.
    if (shadowCameras.has(camera) || (lights.length && !lights.some((l) => l.layers.test(camera.layers))))
      return
    const start = realNow()
    stats.checks++
    lights.length = owners.length = starts.length = 0
    n = 0
    stats.casters = 0
    const children = scene.children
    for (let i = 0; i < children.length; i++) sample(children[i])
    if (!lights.length) {
      stats.ms += realNow() - start
      return
    }
    const light = lightsMoved()
    let changed = forced || light.moved || n !== previousLength
    if (changed) stats.cause = forced ? 'forced' : light.moved ? 'light' : 'casters'
    for (let i = 0; i < n && !changed; i++)
      if (Math.abs(casters[i] - previous[i]) > EPSILON) {
        changed = true
        // Name the caster that forced the update (debugging aid).
        let k = starts.length - 1
        while (k > 0 && starts[k] > i) k--
        stats.cause = owners[k]?.name || owners[k]?.type || 'caster'
      }
    // Several renders of one frame (sky capture, scene pass, mirror) check
    // again; only a new frame counts toward the idle refresh.
    if (!changed && frame !== lastFrame) {
      lastFrame = frame
      idle++
      if (idle >= (idleRefresh[tier()] ?? idleRefresh[1])) {
        changed = true
        stats.cause = 'idle'
      }
    }
    if (changed) {
      for (const l of lights) l.shadow.needsUpdate = true
      ;[casters, previous] = [previous, casters]
      if (previous.length < n) previous = grow(previous, n)
      previousLength = n
      ;[lightState, previousLights] = [previousLights, lightState]
      if (previousLights.length < light.length) previousLights = grow(previousLights, light.length)
      previousLightCount = light.length
      // The swap left the newest values in `previous`/`previousLights`.
      idle = 0
      forced = false
      stats.updates++
    } else stats.skipped++
    stats.ms += realNow() - start
  }
  const chained = scene.onBeforeRender
  scene.onBeforeRender = function (renderer, s, camera, target) {
    // Three advances frameId once per animation frame; NaN counts every check.
    check(camera, renderer?._nodes?.nodeFrame?.frameId ?? NaN)
    return chained.call(this, renderer, s, camera, target)
  }

  const api = {
    stats,
    /** Force an update on the next render (cuts, teleports, resets). */
    invalidate() {
      forced = true
    },
  }
  if (typeof window !== 'undefined') {
    const hooks = (window.__LOMMEHOPP_SHADOW__ ??= { policies: [] })
    hooks.policies.push(stats)
    hooks.stats = stats
  }
  return api
}
