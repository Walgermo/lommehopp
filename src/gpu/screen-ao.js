/**
 * Screen-space ambient occlusion from the packed linear view-Z of the colour
 * pass (src/gpu/view-z-mrt.js). No second geometry pass and no DepthTexture
 * (Metal LOM-29): normals are reconstructed from the distance buffer.
 *
 * Frame order, per pipeline:
 *   1. `update()` — two half-resolution passes over the *previous* frame's
 *      view-Z: a scalable-AO style hemisphere estimate (falloff-weighted
 *      cosine of the angle to nearby surface points), then a 4x4 depth-aware
 *      blur that removes the 4x4 rotation pattern.
 *   2. The lit pass samples it through the renderer's `ao` context
 *      (three r188 `builtinAOContext`), so three multiplies only *indirect*
 *      light by it (hemisphere fill,
 *      irradiance probes), never the sun or emissive terms. The fragment is
 *      reprojected into the previous camera and the four nearest half-res
 *      texels are weighted by how well their distance matches the expected
 *      one: a depth-aware upsample and a disocclusion test in one.
 *
 * Unlit, transparent and non-depth-writing materials are left alone. The
 * term is scoped by a uniform (`withScreenAO`), so mirrors, shadow maps and
 * other targets that share the compiled materials see AO = 1.
 */
import * as T from 'three/webgpu'
import {
  Fn,
  If,
  Loop,
  context,
  cross,
  dot,
  exp,
  float,
  fract,
  int,
  max,
  min,
  normalize,
  positionWorld,
  select,
  sin,
  cos,
  texture,
  uniform,
  uv,
  vec2,
  vec3,
  vec4,
  abs,
  floor,
} from 'three/tsl'
import { diffuseColor } from 'three/tsl'
import { makeShaderQuad } from './shader-quad.js'
import { unpackViewZ } from './view-z-mrt.js'

/**
 * Pass and memory budget, for docs and tests.
 *
 * @param {{ directions: number, steps: number } | null} settings
 * @param {{ x: number, y: number }} size full drawing-buffer size
 */
export function screenAOBudget(settings, size) {
  if (!settings) return { passes: 0, taps: 0, bytes: 0 }
  const w = Math.ceil(size.x / 2),
    h = Math.ceil(size.y / 2)
  // Two RGBA16F half-resolution targets.
  return { passes: 2, taps: settings.directions * settings.steps * 2 + 5, bytes: 2 * w * h * 8 }
}

/**
 * Multi-bounce approximation (Jimenez et al., "Practical Real-Time
 * Strategies for Accurate Indirect Occlusion", 2016): light inter-reflected
 * by a bright surface brightens its own occlusion, so snow (albedo ~0.9)
 * keeps soft creases while dark bark and fabric get the full contact shade.
 * Scalar version on the albedo's luminance.
 */
export function multiBounceAO(visibility, albedo, occluderAlbedo = 0.6) {
  // The formula takes the receiver's albedo for the whole neighbourhood. Snow
  // next to a trunk, a boot or a crate is occluded by something far darker,
  // so the bounce is capped at a typical occluder albedo.
  const a = dot(albedo, vec3(0.2126, 0.7152, 0.0722)).clamp(0, occluderAlbedo)
  const x = visibility
  const k1 = a.mul(2.0404).sub(0.3324)
  const k2 = a.mul(-4.7951).add(0.6417)
  const k3 = a.mul(2.7552).add(0.6903)
  return max(x, x.mul(k1).add(k2).mul(x).add(k3).mul(x))
}

/**
 * Should a material's lit pass receive screen AO? Basic materials route their
 * whole colour through "indirect" light, so they are left out too.
 */
export function receivesScreenAO(material) {
  return Boolean(
    material &&
      material.lights !== false &&
      !material.isMeshBasicNodeMaterial &&
      !material.transparent &&
      material.depthWrite !== false,
  )
}

/**
 * The context AO node. three applies `context.ao` to every non-transparent lit
 * material; this resolves per material at build time so the ones that
 * `receivesScreenAO` rejects keep AO = 1, as the old `getAO` hook did.
 */
export class ScreenAOContextNode extends T.Node {
  static get type() {
    return 'ScreenAOContextNode'
  }

  constructor(sample) {
    super('float')
    this.sample = sample
  }

  setup(builder) {
    const { material } = builder
    if (!receivesScreenAO(material)) return float(1)
    // r188's physical lighting model (standard and physical materials) applies
    // multi-bounce occlusion to the AO itself; doing it here as well would
    // lift creases twice. Lambert and Phong get ours.
    if (material.isMeshStandardNodeMaterial) return this.sample
    return multiBounceAO(this.sample, diffuseColor.rgb)
  }
}

export function makeScreenAO(renderer, { name = 'screenAO' } = {}) {
  const half = () => new T.RenderTarget(1, 1, { type: T.HalfFloatType, depthBuffer: false })
  const raw = half(),
    blurred = half()
  raw.texture.name = name + 'Raw'
  blurred.texture.name = name
  for (const t of [raw.texture, blurred.texture]) {
    t.minFilter = t.magFilter = T.NearestFilter
    t.generateMipmaps = false
  }
  const empty = new T.DataTexture(new Float32Array([0, 0, 0, 1]), 1, 1, T.RGBAFormat, T.FloatType)
  empty.needsUpdate = true

  const u = {
    viewZ: texture(empty),
    raw: texture(raw.texture),
    ao: texture(blurred.texture),
    full: uniform(new T.Vector2(1, 1)),
    half: uniform(new T.Vector2(1, 1)),
    // Projection scale (P[0], P[5]) of the frame that wrote viewZ.
    proj: uniform(new T.Vector2(1, 1)),
    radius: uniform(0.62),
    strength: uniform(1),
    directions: uniform(3, 'int'),
    steps: uniform(2, 'int'),
    reach: uniform(45),
    // Previous-frame camera for the lit pass's reprojection.
    prevView: uniform(new T.Matrix4()),
    prevProj: uniform(new T.Matrix4()),
    // 1 only while a pipeline draws the frame the AO belongs to.
    active: uniform(0),
  }

  const viewPos = (st, z) =>
    vec3(
      st.x.mul(2).sub(1).mul(z).div(u.proj.x),
      float(1).sub(st.y.mul(2)).mul(z).div(u.proj.y),
      z.negate(),
    )
  const distanceAt = (st) => unpackViewZ(u.viewZ.sample(st).level(0))

  const estimate = Fn(() => {
    const st = uv()
    const z = distanceAt(st)
    const out = vec4(1, 0, 0, 1).toVar()
    If(z.greaterThan(0.001).and(z.lessThan(u.reach)), () => {
      const p = viewPos(st, z)
      // Normal from the flatter neighbour on each axis, so silhouettes
      // do not bend the plane towards the background.
      // Two-texel baseline: half-float distance steps (~0.05 %) would tilt a
      // one-texel normal on grazing snow and stripe the estimate.
      const tx = vec2(float(2).div(u.full.x), 0)
      const ty = vec2(0, float(2).div(u.full.y))
      const zr = distanceAt(st.add(tx)),
        zl = distanceAt(st.sub(tx))
      const zd = distanceAt(st.add(ty)),
        zu = distanceAt(st.sub(ty))
      const dx = select(
        abs(zr.sub(z)).lessThan(abs(zl.sub(z))),
        viewPos(st.add(tx), zr).sub(p),
        p.sub(viewPos(st.sub(tx), zl)),
      )
      const dy = select(
        abs(zd.sub(z)).lessThan(abs(zu.sub(z))),
        viewPos(st.add(ty), zd).sub(p),
        p.sub(viewPos(st.sub(ty), zu)),
      )
      const n = normalize(cross(dy, dx)).toVar()
      If(dot(n, p).greaterThan(0), () => {
        n.assign(n.negate())
      })
      // 4x4 interleaved rotation and step offset; the blur spans one tile.
      const cell = floor(st.mul(u.half)).mod(4)
      const spin = fract(dot(cell, vec2(0.25, 0.0625)).add(0.03125)).mul(6.2831853)
      const offset = fract(dot(cell, vec2(0.5625, 0.3125)))
      const r2 = u.radius.mul(u.radius)
      const sum = float(0).toVar()
      const count = float(0).toVar()
      // Pixels per unit length at this distance, in UV.
      const scale = vec2(u.proj.x, u.proj.y).mul(0.5).div(z)
      Loop({ start: int(0), end: int(4), type: 'int', condition: '<' }, ({ i }) => {
        If(i.lessThan(u.directions), () => {
          const a = spin.add(float(i).mul(6.2831853).div(float(u.directions)))
          const dir = vec2(cos(a), sin(a))
          Loop({ start: int(0), end: int(3), type: 'int', condition: '<' }, ({ i: j }) => {
            If(j.lessThan(u.steps), () => {
              const t = float(j).add(offset).add(0.25).div(float(u.steps))
              // Reach at least ~1.5 half-res texels so close-ups are not all self-hits.
              const reach = max(u.radius.mul(t), t.mul(3).div(u.full.y.mul(scale.y)))
              const step = dir.mul(scale).mul(reach)
              const q = st.add(vec2(step.x, step.y.negate()))
              const qz = distanceAt(q)
              const v = viewPos(q, qz).sub(p)
              const vv = dot(v, v)
              const onScreen = q.x.greaterThan(0).and(q.x.lessThan(1)).and(q.y.greaterThan(0)).and(q.y.lessThan(1))
              const hit = qz.greaterThan(0.001).and(onScreen)
              // Half-float distance steps tilt reconstructed normals at range;
              // the bias grows with distance so flat snow stays unoccluded.
              const cosine = max(0, dot(v, n).mul(vv.max(1e-6).inverseSqrt()).sub(z.mul(0.007).add(0.04)))
              // Range falloff: no occluder past the radius (no halos round
              // near silhouettes), full weight at contact.
              const fall = max(0, float(1).sub(vv.div(r2)))
              sum.addAssign(select(hit, cosine.mul(fall), float(0)))
              count.addAssign(1)
            })
          })
        })
      })
      // Cosine-weighted obscurance; the power keeps open snow at 1 and
      // deepens creases and contact (Jimenez et al. 2016 use the same shape).
      const visibility = float(1).sub(sum.div(count.max(1)).mul(u.strength).mul(3.2)).clamp(0, 1).pow(2)
      out.assign(vec4(visibility, z, 0, 1))
    })
    return out
  })()

  const blur = Fn(() => {
    const st = uv()
    const centre = u.raw.sample(st).level(0)
    const z = centre.y
    const total = float(0).toVar()
    const weight = float(0).toVar()
    Loop({ start: int(0), end: int(16), type: 'int', condition: '<' }, ({ i }) => {
      const o = vec2(float(i.mod(4)).sub(1.5), float(i.div(4)).sub(1.5)).div(u.half)
      const tap = u.raw.sample(st.add(o)).level(0)
      const w = exp(abs(tap.y.sub(z)).div(z.mul(0.03).add(0.02)).negate()).mul(select(tap.y.greaterThan(0), 1, 0))
      total.addAssign(tap.x.mul(w))
      weight.addAssign(w)
    })
    return vec4(select(weight.greaterThan(1e-3), total.div(weight), centre.x), z, 0, 1)
  })()

  const estimatePass = makeShaderQuad({ fragmentNode: estimate })
  estimatePass.material.name = name + 'Estimate'
  const blurPass = makeShaderQuad({ fragmentNode: blur })
  blurPass.material.name = name + 'Blur'

  /**
   * Occlusion for the fragment being shaded, 1 outside the AO's frame. A
   * plain expression (no inline Fn): it is spliced into every lit material.
   */
  const sampleNode = (() => {
    const view = u.prevView.mul(vec4(positionWorld, 1))
    const clip = u.prevProj.mul(view)
    const ndc = clip.xy.div(clip.w.max(1e-4))
    const st = vec2(ndc.x.mul(0.5).add(0.5), float(0.5).sub(ndc.y.mul(0.5)))
    const expected = view.z.negate()
    const base = st.mul(u.half).sub(0.5)
    const f = fract(base)
    const origin = floor(base)
    let total = float(0),
      weight = float(0)
    for (const [x, y] of [
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1],
    ]) {
      const tap = u.ao.sample(origin.add(vec2(x, y)).add(0.5).div(u.half)).level(0)
      const bilinear = (x ? f.x : f.x.oneMinus()).mul(y ? f.y : f.y.oneMinus())
      const w = bilinear
        .mul(exp(abs(tap.y.sub(expected)).div(expected.mul(0.04).add(0.03)).negate()))
        .mul(select(tap.y.greaterThan(0), float(1), float(0)))
      total = total.add(tap.x.mul(w))
      weight = weight.add(w)
    }
    const inside = st.x
      .greaterThan(0)
      .and(st.x.lessThan(1))
      .and(st.y.greaterThan(0))
      .and(st.y.lessThan(1))
      .and(clip.w.greaterThan(0))
    const ao = select(weight.greaterThan(0.02).and(inside), total.div(weight.max(1e-4)), float(1))
    // Fade with distance so the edge of the AO range does not draw a line.
    const fade = min(1, max(0, u.reach.sub(expected).div(u.reach.mul(0.25))))
    return float(1).sub(float(1).sub(ao).mul(fade).mul(u.active))
  })()

  let valid = false
  const size = new T.Vector2()

  return {
    uniforms: u,
    /** AO factor node for materials (used by `contextValue`). */
    node: sampleNode,
    /**
     * Merge the AO into a renderer context value as r188's `ao` context
     * (what `builtinAOContext` sets). three r188 removed the `getAO` hook.
     */
    contextValue(value = {}) {
      const own = new ScreenAOContextNode(sampleNode)
      return { ...value, ao: value.ao ? value.ao.mul(own) : own }
    },
    /**
     * Estimate AO for the frame whose view-Z, view matrix (world to camera)
     * and projection are given; the next lit pass samples it.
     */
    update(viewZTexture, view, projection, settings) {
      renderer.getDrawingBufferSize(size)
      const w = Math.max(1, Math.ceil(size.x / 2)),
        h = Math.max(1, Math.ceil(size.y / 2))
      if (raw.width !== w || raw.height !== h) {
        raw.setSize(w, h)
        blurred.setSize(w, h)
        valid = false
      }
      u.viewZ.value = viewZTexture
      u.full.value.copy(size)
      u.half.value.set(w, h)
      u.proj.value.set(projection.elements[0], projection.elements[5])
      u.radius.value = settings.radius
      u.strength.value = settings.strength
      u.directions.value = settings.directions
      u.steps.value = settings.steps
      const previous = renderer.getRenderTarget()
      renderer.setRenderTarget(raw)
      estimatePass.render(renderer)
      renderer.setRenderTarget(blurred)
      blurPass.render(renderer)
      renderer.setRenderTarget(previous)
      u.prevView.value.copy(view)
      u.prevProj.value.copy(projection)
      valid = true
    },
    /** Forget the last estimate (cuts, resizes, tier changes). */
    invalidate() {
      valid = false
    },
    get valid() {
      return valid
    },
    /** Switch the AO on (if an estimate exists) or off for the draws that follow. */
    setActive(on) {
      u.active.value = on && valid ? 1 : 0
    },
    /** Run a lit draw with the AO switched on (if an estimate exists). */
    scope(draw) {
      u.active.value = valid ? 1 : 0
      try {
        return draw()
      } finally {
        u.active.value = 0
      }
    },
    dispose() {
      raw.dispose()
      blurred.dispose()
      empty.dispose()
      estimatePass.dispose()
      blurPass.dispose()
    },
  }
}

const cutScratch = new T.Matrix4()
/** Did the camera jump since `view` (world-to-camera) was recorded? A cut leaves nothing to reproject. */
export function cameraCut(view, camera, distance = 2.5, cosine = 0.94) {
  camera.updateMatrixWorld()
  const m = cutScratch.multiplyMatrices(view, camera.matrixWorld).elements
  // m maps the current camera frame into the previous one.
  return Math.hypot(m[12], m[13], m[14]) > distance || m[10] < cosine
}

/** Install `ao`'s AO context on the renderer; returns an uninstall function. */
export function installScreenAO(renderer, ao) {
  const previous = renderer.contextNode
  renderer.contextNode = context(ao.contextValue(previous?.value ?? {}))
  return () => {
    renderer.contextNode = previous
  }
}
