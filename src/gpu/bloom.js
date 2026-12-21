/**
 * Physically based (threshold-free, energy-conserving) bloom: the
 * downsample/upsample mip chain of Jimenez, "Next Generation Post
 * Processing in Call of Duty: Advanced Warfare" (SIGGRAPH 2014), as shipped
 * in UE4/5, Unity HDRP and Godot.
 *
 * - Downsample: 13-tap filter (five overlapping 2×2 box groups), with a
 *   Karis average (1 / (1 + luma) weights) on the first level so single
 *   bright pixels (sun glints, firework sparks) do not flicker.
 * - Upsample: 3×3 tent, each level adds the next-lower one, then divided by
 *   the level count: every mip contributes equally and the result is a
 *   normalised blur of the scene (no energy added).
 * - Composite (the caller's final pass): `mix(scene, bloom, strength)` with
 *   a small strength (2–5 %), before exposure and the tone curve. Nothing is
 *   thresholded: everything scatters a little, the HDR values above 1 are
 *   what make it visible.
 *
 * Cost at 1280×720 with 6 levels: 11 small passes (the first at half
 * resolution), 6 RGBA16F targets ≈ 2.45 MB.
 */
import * as T from 'three/webgpu'
import { dot, float, max, texture, uniform, uv, vec2, vec3, vec4 } from 'three/tsl'
import { makeShaderQuad } from './shader-quad.js'

/**
 * Pass and memory budget, for docs and tests.
 *
 * @param {number} levels
 * @param {{ x: number, y: number }} size full drawing-buffer size
 */
export function bloomBudget(levels, size) {
  if (!levels) return { passes: 0, bytes: 0 }
  let bytes = 0,
    w = size.x,
    h = size.y
  for (let i = 0; i < levels; i++) {
    w = Math.max(1, Math.ceil(w / 2))
    h = Math.max(1, Math.ceil(h / 2))
    bytes += w * h * 8
  }
  return { passes: levels * 2 - 1, bytes }
}

const luma = (c) => dot(c, vec3(0.2126, 0.7152, 0.0722))

// 13-tap downsample. `read(st)` returns rgb; `texel` is the source texel size.
function downsample(read, st, texel, karis) {
  const at = (x, y) => read(st.add(texel.mul(vec2(x, y))))
  const a = at(-2, -2),
    b = at(0, -2),
    c = at(2, -2)
  const d = at(-1, -1),
    e = at(1, -1)
  const f = at(-2, 0),
    g = at(0, 0),
    h = at(2, 0)
  const i = at(-1, 1),
    j = at(1, 1)
  const k = at(-2, 2),
    l = at(0, 2),
    m = at(2, 2)
  const groups = [
    [d.add(e).add(i).add(j).mul(0.25), 0.5],
    [a.add(b).add(f).add(g).mul(0.25), 0.125],
    [b.add(c).add(g).add(h).mul(0.25), 0.125],
    [f.add(g).add(k).add(l).mul(0.25), 0.125],
    [g.add(h).add(l).add(m).mul(0.25), 0.125],
  ]
  if (!karis) return groups.reduce((sum, [v, w]) => sum.add(v.mul(w)), vec3(0))
  let sum = vec3(0),
    weight = float(0)
  for (const [v, w] of groups) {
    const k = float(w).div(luma(v).add(1))
    sum = sum.add(v.mul(k))
    weight = weight.add(k)
  }
  return sum.div(max(weight, 1e-4))
}

// 3×3 tent upsample of the lower level.
function tent(map, st, texel) {
  let sum = vec3(0)
  for (const [x, y, w] of [
    [-1, -1, 1],
    [0, -1, 2],
    [1, -1, 1],
    [-1, 0, 2],
    [0, 0, 4],
    [1, 0, 2],
    [-1, 1, 1],
    [0, 1, 2],
    [1, 1, 1],
  ])
    sum = sum.add(map.sample(st.add(texel.mul(vec2(x, y)))).rgb.mul(w / 16))
  return sum
}

/**
 * @param {import('three/webgpu').Renderer} renderer
 * @param {(st: object) => object} source scene-linear rgb at film UV
 * @param {{ name?: string, levels?: number }} [options]
 */
export function makeBloom(renderer, source, { name = 'bloom', levels = 6 } = {}) {
  const make = (i, kind) => {
    const t = new T.RenderTarget(1, 1, { depthBuffer: false, stencilBuffer: false, type: T.HalfFloatType })
    t.texture.name = `${name}${kind}${i}`
    t.texture.minFilter = t.texture.magFilter = T.LinearFilter
    t.texture.generateMipmaps = false
    return t
  }
  const down = Array.from({ length: levels }, (_, i) => make(i, 'Down'))
  // up[i] holds level i after adding everything below it; up[levels-1] is down[levels-1].
  const up = Array.from({ length: levels - 1 }, (_, i) => make(i, 'Up'))
  const passes = []
  const fullTexel = uniform(new T.Vector2(1, 1))
  // Level 0 reads the scene through `source` (Karis-weighted).
  {
    const fragment = vec4(downsample(source, uv(), fullTexel, true), 1)
    passes.push({ quad: makeShaderQuad({ fragmentNode: fragment }), target: down[0], texel: fullTexel })
  }
  for (let i = 1; i < levels; i++) {
    const map = texture(down[i - 1].texture)
    const texel = uniform(new T.Vector2(1, 1))
    const fragment = vec4(downsample((st) => map.sample(st).rgb, uv(), texel, false), 1)
    passes.push({ quad: makeShaderQuad({ fragmentNode: fragment }), target: down[i], texel, from: down[i - 1] })
  }
  for (let i = levels - 2; i >= 0; i--) {
    const lower = texture(i === levels - 2 ? down[levels - 1].texture : up[i + 1].texture)
    const same = texture(down[i].texture)
    const texel = uniform(new T.Vector2(1, 1))
    // The last (finest) level normalises the sum of all `levels` mips.
    const sum = same.sample(uv()).rgb.add(tent(lower, uv(), texel))
    const fragment = vec4(i === 0 ? sum.div(levels) : sum, 1)
    const from = i === levels - 2 ? down[levels - 1] : up[i + 1]
    passes.push({ quad: makeShaderQuad({ fragmentNode: fragment }), target: up[i], texel, from })
  }
  passes.forEach(({ quad }, i) => (quad.material.name = `${name}${i}`))
  const size = new T.Vector2()
  const result = texture(up[0].texture)
  return {
    levels,
    /** The bloom (scene-linear, normalised) at film UV. */
    sample: (st) => result.sample(st).rgb,
    texture: up[0].texture,
    /** Rebuild the chain from the current `source`. */
    render() {
      renderer.getDrawingBufferSize(size)
      let w = size.x,
        h = size.y
      for (const t of down) {
        w = Math.max(1, Math.ceil(w / 2))
        h = Math.max(1, Math.ceil(h / 2))
        if (t.width !== w || t.height !== h) t.setSize(w, h)
      }
      for (let i = 0; i < up.length; i++)
        if (up[i].width !== down[i].width || up[i].height !== down[i].height)
          up[i].setSize(down[i].width, down[i].height)
      fullTexel.value.set(1 / size.x, 1 / size.y)
      const previous = renderer.getRenderTarget()
      const autoClear = renderer.autoClear
      renderer.autoClear = false
      try {
        for (const { quad, target, texel, from } of passes) {
          if (from) texel.value.set(1 / from.width, 1 / from.height)
          renderer.setRenderTarget(target)
          quad.render(renderer)
        }
      } finally {
        renderer.setRenderTarget(previous)
        renderer.autoClear = autoClear
      }
    },
    dispose() {
      for (const t of [...down, ...up]) t.dispose()
      for (const { quad } of passes) quad.dispose()
    },
  }
}
