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
 * - any visible shadow caster changed: its world matrix by more than a
 *   quarter of the finest shadow texel at its bounding radius (idle sway on
 *   start screens stays below that), visibility, instance matrices / count,
 *   geometry, draw range, morph weights or skeleton (the rider, ragdoll,
 *   props, streamed terrain);
 * - cascaded shadows (three's CSMShadowNode, src/gpu/sun-shadow.js) are
 *   lights owned by the cascade node, outside the scene graph: they follow
 *   the same rule, and also update when the camera they split moves;
 * - `invalidate()` was called (camera cuts, teleports, resets);
 * - a draw run through `drawOutsideLoop()` starts a new frame for Three's
 *   shadow passes, which otherwise run once per camera and animation frame;
 * - nothing of the above changed for `idleRefresh[tier]` frames, so casters
 *   animated in a vertex shader (wind sway) or by rewriting their vertices
 *   (flags) keep moving at a reduced rate on static screens.
 *
 * The map and its matrix are always rendered together, so a skipped update
 * never misaligns shadows; it only reuses identical work. Checks run in the
 * scene's onBeforeRender, after Three has updated world matrices for the
 * frame and before the lights' shadow passes.
 */

// True while a draw announced with drawOutsideLoop() runs.
let outside = false
/**
 * Run a draw outside the animation loop (the shell's `setScene`). Three's frame id only
 * advances in the loop, and its shadow pass runs once per camera and frame id, so the shadow
 * updates of such a draw get a new frame.
 * @template T
 * @param {() => T} draw
 * @returns {T}
 */
export function drawOutsideLoop(draw) {
  const before = outside
  outside = true
  try {
    return draw()
  } finally {
    outside = before
  }
}
/**
 * While a test holds the loop (the shell's `setHeld`), no loop frame runs: every draw is one
 * outside the loop, also those a mode finishes after its `setScene` has returned.
 * @param {boolean} held
 */
export function holdLoop(held) {
  outside = held
}

/** Frames between refreshes when nothing moved, by quality tier (ytelse, kvalitet, ultra). */
export const IDLE_REFRESH = [12, 6, 3]

const EPSILON = 1e-6
const drawable = (o) => o.isMesh || o.isPoints || o.isLine || o.isSprite
// matrixWorld elements: rotation/scale block and translation column.
const LINEAR = [0, 1, 2, 4, 5, 6, 8, 9, 10]
const TRANSLATION = [12, 13, 14]

/** Bounding radius of a caster's geometry (local units), cached on the geometry. */
function radiusOf(g) {
  if (!g) return 0
  if (!g.boundingSphere && g.attributes?.position) g.computeBoundingSphere()
  const sphere = g.boundingSphere
  return sphere ? sphere.radius + sphere.center.length() : 0
}

/** The cascade node's own lights (CSMShadowNode), if this light uses cascades. */
const cascadesOf = (light) => light.shadow?.shadowNode?.lights ?? null

// Instance matrices rewritten every frame with the same values (a scatter
// rebuilt per frame on a still screen) bump `version` without moving
// anything. A weighted checksum of the active matrices, recomputed only when
// the version changes, stands in for the version so unchanged content
// compares equal. Above HASH_LIMIT floats the version alone decides.
const HASH_LIMIT = 1 << 16
const WEIGHTS = Float64Array.from(
  { length: 256 },
  (_, i) => 1 + (Math.imul(i + 1, 2654435761) >>> 0) / 2 ** 32,
)
const instanceHashes = new WeakMap()
export function instanceKey(mesh) {
  const attribute = mesh.instanceMatrix,
    length = mesh.count * 16
  if (length > HASH_LIMIT) return -1 - attribute.version
  let entry = instanceHashes.get(mesh)
  if (entry && entry.version === attribute.version && entry.length === length) return entry.hash
  const array = attribute.array
  let hash = 0
  for (let i = 0; i < length; i++) hash += array[i] * WEIGHTS[i & 255]
  if (!entry) instanceHashes.set(mesh, (entry = { version: 0, length: 0, hash: 0 }))
  entry.version = attribute.version
  entry.length = length
  entry.hash = hash
  return hash
}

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
  /** @type {{ checks: number, updates: number, skipped: number, casters: number, ms: number, cause?: string, causeObject?: import('three').Object3D }} */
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
    finest = Infinity,
    exact = false,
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
      push(radiusOf(g))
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
        push(instanceKey(o))
      } else if (g?.isInstancedBufferGeometry) push(g.instanceCount)
      const morph = o.morphTargetInfluences
      if (morph) for (let i = 0; i < morph.length; i++) push(morph[i])
      if (o.isSkinnedMesh)
        for (const bone of o.skeleton.bones) for (const v of bone.matrixWorld.elements) push(v)
    }
    const children = o.children
    for (let i = 0; i < children.length; i++) sample(children[i])
  }

  // One record per light: [length, id, texel, light matrix (16), target
  // matrix (16), camera bounds, map size, angle, distance (11)] and, with
  // cascades, [count, view camera matrix (16), projection (16)].
  const LIGHT = 3,
    TARGET = 19,
    VIEW = 3 + 16 + 16 + 11 + 1
  function lightsMoved() {
    let k = 0
    const write = (v) => {
      if (k >= lightState.length) lightState = grow(lightState, k + 1)
      lightState[k++] = v
    }
    finest = Infinity
    exact = false
    for (const light of lights) {
      const { shadow } = light
      shadowCameras.add(shadow.camera)
      if (shadow.autoUpdate) {
        shadow.autoUpdate = false
        forced = true
      }
      const cam = shadow.camera
      const texel = cam.isOrthographicCamera ? (cam.right - cam.left) / shadow.mapSize.x : 0
      const cascades = cascadesOf(light)
      if (cascades) {
        for (const cascade of cascades) {
          const s = cascade.shadow
          shadowCameras.add(s.camera)
          if (s.autoUpdate) {
            s.autoUpdate = false
            forced = true
          }
          const c = s.camera
          if (c.isOrthographicCamera && c.right > c.left)
            finest = Math.min(finest, (c.right - c.left) / s.mapSize.x)
        }
      } else if (texel > 0) finest = Math.min(finest, texel)
      // Perspective maps (spot, point) have no single texel size: exact checks.
      else exact = true
      const start = k
      write(0)
      write(light.id)
      write(texel)
      for (const v of light.matrixWorld.elements) write(v)
      const target = light.target?.matrixWorld.elements
      for (let i = 0; i < 16; i++) write(target ? target[i] : 0)
      ;(write(cam.left ?? 0), write(cam.right ?? 0), write(cam.top ?? 0), write(cam.bottom ?? 0))
      ;(write(cam.near), write(cam.far), write(cam.fov ?? 0))
      ;(write(shadow.mapSize.x), write(shadow.mapSize.y))
      ;(write(light.angle ?? 0), write(light.distance ?? 0))
      // The cascades are refitted to this camera's frustum every frame.
      const view = light.shadow.shadowNode?.camera
      if (cascades && view) {
        write(cascades.length)
        for (const v of view.matrixWorld.elements) write(v)
        for (const v of view.projectionMatrix.elements) write(v)
      }
      lightState[start] = k - start
    }
    let moved = k !== previousLightCount
    for (let i = 0; i < k && !moved; i += lightState[i]) {
      // Positions (translation columns) may drift up to a quarter texel.
      const texel = lightState[i + 2]
      for (let j = i; j < i + lightState[i]; j++) {
        const off = j - i
        const light = off >= LIGHT + 12 && off < LIGHT + 15,
          target = off >= TARGET + 12 && off < TARGET + 15,
          view = off >= VIEW + 12 && off < VIEW + 15
        const tolerance =
          (light || target) && texel > 0 ? texel * 0.25 : view && finest < Infinity ? finest * 0.25 : EPSILON
        if (Math.abs(lightState[j] - previousLights[j]) > tolerance) {
          moved = true
          break
        }
      }
    }
    return { moved, length: k }
  }

  let lastFrame
  function check(camera, frame, nodeFrame) {
    // Shadow passes render the same scene; depthless sky captures see no light.
    if (shadowCameras.has(camera) || (lights.length && !lights.some((l) => l.layers.test(camera.layers))))
      return
    // Three renders a light's shadow map at most once per camera and animation frame (ShadowNode),
    // and leaves needsUpdate set when it drops one. In the loop the next frame picks that up. A draw
    // outside the loop (a held game jumping to a scene) shares the last frame's id, so its update
    // would be dropped and the frame would keep the old map: no shadows where the rider now is.
    // Every such draw is a new frame to the shadow passes.
    if (outside && nodeFrame) frame = ++nodeFrame.frameId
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
    // Casters: a rigid motion counts once some point within the bounding
    // radius may have moved a quarter of the finest texel (accumulated
    // against the last rendered map); everything else must match exactly.
    const tolerance = finest < Infinity && !exact ? finest * 0.25 : EPSILON
    for (let c = 0; c < starts.length && !changed; c++) {
      const s = starts[c],
        e = c + 1 < starts.length ? starts[c + 1] : n
      let move = 0,
        turn = 0
      for (const i of TRANSLATION) move = Math.max(move, Math.abs(casters[s + i] - previous[s + i]))
      for (const i of LINEAR) turn = Math.max(turn, Math.abs(casters[s + i] - previous[s + i]))
      // |ΔM·p| <= √3·max|ΔM_ij|·|p| for a point p within the radius.
      changed = move + 1.75 * turn * casters[s + 16] > tolerance
      for (let i = s + 15; i < e && !changed; i++)
        if (i !== s + 16 && Math.abs(casters[i] - previous[i]) > EPSILON) changed = true
      for (const i of [s + 3, s + 7, s + 11]) if (Math.abs(casters[i] - previous[i]) > EPSILON) changed = true
      // Name the caster that forced the update (debugging aid).
      if (changed) {
        stats.cause = owners[c]?.name || owners[c]?.type || 'caster'
        stats.causeObject = owners[c]
      }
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
      for (const l of lights) {
        l.shadow.needsUpdate = true
        const cascades = cascadesOf(l)
        if (cascades) for (const c of cascades) c.shadow.needsUpdate = true
      }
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
    const nodeFrame = renderer?._nodes?.nodeFrame
    check(camera, nodeFrame?.frameId ?? NaN, nodeFrame)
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
