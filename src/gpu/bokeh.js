/**
 * Gathered near/far depth of field: the half-resolution "scatter as you
 * gather" bokeh of Jimenez, "Next Generation Post Processing in Call of
 * Duty: Advanced Warfare" (SIGGRAPH 2014), as in UE4/5 and Unity HDRP.
 *
 * 1. Prefilter: half resolution, scene-linear rgb + signed circle of
 *    confusion (CoC, half-resolution pixels; negative = in front of focus).
 *    Karis weights keep single bright pixels from turning into dots.
 * 2. Tiles: the largest near CoC of each tile, dilated to its neighbours, so
 *    a blurred foreground can reach over the sharp pixels next to it.
 * 3. Far gather: a disc of the pixel's own CoC. A sample counts only if its
 *    own CoC reaches the pixel, so the sharp toy never bleeds into the
 *    blurred mountain. Behind a blurred foreground the pass fills in the
 *    background instead, so the foreground's own hard edge disappears.
 * 4. Near gather: a disc of the tile's CoC, with coverage in alpha.
 * 5. `resolve()`, inline in the caller's final pass: far over the sharp
 *    frame by the pixel's CoC, then near by its coverage.
 *
 * The passes read packed view-Z colour only, never a DepthTexture (Metal
 * LOM-29). At 1280×720: 5 small passes, 3 half-resolution RGBA16F targets.
 */
import * as T from 'three/webgpu'
import {
  Fn,
  If,
  Loop,
  abs,
  clamp,
  dot,
  float,
  int,
  mat2,
  max,
  min,
  mix,
  select,
  smoothstep,
  sqrt,
  texture,
  uniform,
  uv,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { makeShaderQuad } from './shader-quad.js'

/** Gather samples per pass, by quality tier (0 = a paused ytelse frame). */
export const BOKEH_TAPS = Object.freeze([28, 36, 60])
/** The same for a solo course in a chase shot: a wider tent hides the difference. */
export const BOKEH_TAPS_LIVE = Object.freeze([18, 18, 44])

/** Tile edge in half-resolution pixels: a one-tile dilation covers the largest near CoC. */
export const bokehTile = (radius) => Math.max(8, Math.ceil(radius / 2))

/**
 * Pass and memory budget, for docs and tests.
 *
 * @param {{ x: number, y: number }} size full drawing-buffer size
 * @param {number} radius largest CoC in full-resolution pixels
 */
export function bokehBudget(size, radius) {
  const w = Math.ceil(size.x / 2),
    h = Math.ceil(size.y / 2),
    tile = bokehTile(radius)
  return { passes: 5, bytes: (w * h * 3 + Math.ceil(w / tile) * Math.ceil(h / tile) * 2) * 8 }
}

// Behind the focus a CoC below half a pixel is sharp, and above one and a half
// it is all blur. In front of it the near layer fades in over the same range,
// and the sharp pixel below is replaced only once that layer is opaque.
const blurAmount = (coc) => select(coc.lessThan(0), smoothstep(1.3, 2.3, coc.negate()), smoothstep(0.5, 1.5, coc))
// Highlights above this no longer grow: one glint would show the sample pattern.
const PEAK = 6
// Golden-angle spiral: equal area per sample, so coverage sums are exact.
const TURN = 2.399963229728653
const RING = [-1, 0, 1].flatMap((y) => [-1, 0, 1].map((x) => [x, y])).filter(([x, y]) => x || y)

/**
 * @param {import('three/webgpu').Renderer} renderer
 * @param {object} options
 * @param {(st: object) => object} options.scene scene-linear rgb at film UV
 * @param {(st: object) => object} options.distance view distance at film UV (background = far)
 * @param {(st: object) => object[]} [options.read] scene and distance together, when they share a texture read
 * @param {(distance: object, st: object) => object} options.coc signed CoC radius in full-resolution pixels
 * @param {number} [options.taps]
 * @param {string} [options.name]
 */
export function makeBokeh(renderer, options) {
  const { scene, distance, coc, taps = BOKEH_TAPS[1], name = 'bokeh' } = options
  const read = options.read ?? ((st) => [scene(st), distance(st)])
  const target = (kind, filter = T.LinearFilter) => {
    const t = new T.RenderTarget(1, 1, { depthBuffer: false, stencilBuffer: false, type: T.HalfFloatType })
    t.texture.name = name + kind
    t.texture.minFilter = t.texture.magFilter = filter
    t.texture.generateMipmaps = false
    return t
  }
  const half = target('Half')
  const tiles = target('Tiles', T.NearestFilter)
  const dilated = target('Dilated')
  const farTarget = target('Far')
  const nearTarget = target('Near')
  const halfMap = texture(half.texture)
  const tileMap = texture(tiles.texture)
  const reachMap = texture(dilated.texture)
  const farMap = texture(farTarget.texture)
  const nearMap = texture(nearTarget.texture)
  const texel = uniform(new T.Vector2(1, 1)) // full resolution
  const halfTexel = uniform(new T.Vector2(1, 1))
  const tileTexel = uniform(new T.Vector2(1, 1))
  const count = uniform(taps)

  const prefilter = Fn(() => {
    const st = uv()
    const four = [
      [-0.5, -0.5],
      [0.5, -0.5],
      [-0.5, 0.5],
      [0.5, 0.5],
    ].map(([x, y]) => {
      const p = st.add(texel.mul(vec2(x, y)))
      const [colour, z] = read(p)
      return vec4(min(colour, vec3(PEAK)), coc(z, p).mul(0.5)).toVar()
    })
    // The nearest of the four owns the texel: the focused toy keeps its
    // edge texels out of the far layer, a near post keeps its own.
    const own = min(min(four[0].w, four[1].w), min(four[2].w, four[3].w))
    const sum = vec4(0).toVar()
    for (const s of four) {
      const w = float(1)
        .div(dot(s.rgb, vec3(0.2126, 0.7152, 0.0722)).add(1))
        .mul(float(1).sub(clamp(s.w.sub(own), 0, 0.95)))
      sum.addAssign(vec4(s.rgb, 1).mul(w))
    }
    return vec4(max(sum.rgb.div(sum.w), 0), own)
  })()

  const tileMax = Fn(() => {
    const corner = uv().sub(tileTexel.mul(0.5))
    const reach = float(0).toVar()
    Loop({ start: int(0), end: int(64), type: 'int', condition: '<' }, ({ i }) => {
      const cell = vec2(float(i.mod(int(8))), float(i.div(int(8)))).add(0.5).div(8)
      reach.assign(max(reach, halfMap.sample(corner.add(cell.mul(tileTexel))).w.negate()))
    })
    return vec4(reach, 0, 0, 1)
  })()

  const dilate = Fn(() => {
    const reach = float(0).toVar()
    for (let y = -1; y <= 1; y++)
      for (let x = -1; x <= 1; x++)
        reach.assign(max(reach, tileMap.sample(uv().add(tileTexel.mul(vec2(x, y)))).x))
    return vec4(reach, 0, 0, 1)
  })()

  // Sum `add(sample, distance from the centre)` over a disc of `radius`.
  // A small disc needs few samples: never more than one for each texel it covers.
  function gather(st, radius, n, add) {
    const turn = mat2(Math.cos(TURN), Math.sin(TURN), -Math.sin(TURN), Math.cos(TURN))
    const direction = vec2(1, 0).toVar()
    Loop({ start: int(0), end: int(n), type: 'int', condition: '<' }, ({ i }) => {
      direction.assign(turn.mul(direction))
      const away = sqrt(float(i).add(0.5).div(n)).mul(radius)
      add(halfMap.sample(st.add(direction.mul(away).mul(halfTexel))), away)
    })
  }

  const enough = (radius) => min(count, radius.mul(radius).mul(3.2).add(4).floor())

  const far = Fn(() => {
    const st = uv()
    const centre = halfMap.sample(st).toVar()
    const result = vec4(0).toVar()
    // In focus: nothing here, so bilinear reads next to the toy skip it.
    If(abs(centre.w).greaterThan(0.2), () => {
      const near = centre.w.lessThan(0)
      const radius = select(near, max(reachMap.sample(st).x, 1), centre.w)
      const sum = vec4(centre.rgb, 1).mul(select(near, float(0.001), float(1))).toVar()
      gather(st, radius, enough(radius).toVar(), (tap, away) => {
        const reaches = clamp(tap.w.sub(away).add(1), 0, 1).mul(smoothstep(0.05, 0.3, tap.w))
        const behind = smoothstep(-0.5, 0.25, tap.w)
        sum.addAssign(vec4(tap.rgb, 1).mul(select(near, behind, reaches)))
      })
      result.assign(vec4(sum.rgb.div(sum.w), 1))
    })
    return result
  })()

  const near = Fn(() => {
    const st = uv()
    const radius = reachMap.sample(st).x.toVar()
    const result = vec4(0).toVar()
    If(radius.greaterThan(0.2), () => {
      radius.assign(max(radius, 1))
      const sum = vec4(0).toVar()
      const n = enough(radius).toVar()
      gather(st, radius, n, (tap, away) => {
        const own = max(tap.w.negate(), 0)
        // One sample's light spreads over its own disc: the smaller the
        // disc, the more of it lands on each pixel inside.
        const spread = max(own, 1)
        const w = clamp(own.sub(away).add(1), 0, 1)
          .mul(smoothstep(0.28, 0.65, own))
          .mul(radius.mul(radius).div(spread.mul(spread)))
        sum.addAssign(vec4(tap.rgb, 1).mul(w))
      })
      const alpha = clamp(sum.w.div(n).mul(1.15), 0, 1)
      result.assign(vec4(sum.rgb.div(max(sum.w, 1e-4)).mul(alpha), alpha))
    })
    return result
  })()

  const passes = [
    [prefilter, half, 'Prefilter'],
    [tileMax, tiles, 'TileMax'],
    [dilate, dilated, 'Dilate'],
    [far, farTarget, 'FarGather'],
    [near, nearTarget, 'NearGather'],
  ].map(([fragmentNode, to, kind]) => {
    const quad = makeShaderQuad({ fragmentNode })
    quad.material.name = name + kind
    return { quad, to }
  })

  const compose = (sharp, amount, back, front) =>
    mix(sharp, back.rgb.div(max(back.a, 1e-3)), amount.mul(clamp(back.a.mul(4), 0, 1)))
      .mul(float(1).sub(front.a))
      .add(front.rgb)

  const size = new T.Vector2()
  return {
    /**
     * The focused picture at film UV, given the sharp colour there. The
     * silhouette of the toy is anti-aliased in the resolved distance too:
     * a pixel half covered by it lies between its neighbours, and takes the
     * same share of their blur.
     */
    resolve(sharp, st) {
      const z = distance(st).toVar()
      const front = z.toVar()
      const rear = z.toVar()
      const reach = reachMap.sample(st).x.toVar()
      // The half-resolution CoC is the nearest of four texels, so it leaves this
      // pixel's own beside any silhouette. Elsewhere the neighbours say nothing new.
      const step = abs(halfMap.sample(st).w.mul(2).sub(coc(z, st)))
      If(reach.greaterThan(0).or(step.greaterThan(0.25)), () => {
        for (const [x, y] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ]) {
          const next = distance(st.add(texel.mul(vec2(x, y)))).toVar()
          front.assign(min(front, next))
          rear.assign(max(rear, next))
        }
      })
      // A stippled cutout (the sightline through a near tree) alternates near
      // and far texel by texel, too fine for the half-resolution layers.
      // Average the steps of anything in front of the focus; the toy's own
      // edges stay crisp.
      const picture = vec3(sharp).toVar()
      If(coc(front, st).lessThan(-0.5).and(rear.sub(front).greaterThan(front.mul(0.12))), () => {
        for (const [x, y] of RING) picture.addAssign(scene(st.add(texel.mul(vec2(x, y)))))
        picture.divAssign(RING.length + 1)
      })
      const share = z.sub(front).div(max(rear.sub(front), 1e-3))
      const radius = coc(rear, st).toVar()
      const amount = mix(blurAmount(coc(front, st)), blurAmount(radius), share).toVar()
      // Close the gaps between the gather's samples with a small tent.
      const spacing = (r) => halfTexel.mul(clamp(r.div(sqrt(count)).mul(0.9), 0.5, 3))
      const tent = (map, step) =>
        map
          .sample(st.add(step))
          .add(map.sample(st.sub(step)))
          .add(map.sample(st.add(step.mul(vec2(1, -1)))))
          .add(map.sample(st.sub(step.mul(vec2(1, -1)))))
          .mul(0.25)
      const back = vec4(0).toVar()
      const cover = vec4(0).toVar()
      If(amount.greaterThan(0), () => {
        back.assign(tent(farMap, spacing(abs(radius).mul(0.5)).toVar()))
      })
      If(reach.greaterThan(0), () => {
        cover.assign(tent(nearMap, spacing(reach).toVar()))
      })
      return compose(picture, amount, back, cover)
    },
    /** The blurred layers at one point, to share between the taps of a pass. */
    layers: (st) => [farMap.sample(st).toVar(), nearMap.sample(st).toVar()],
    /**
     * One tap of the focused picture, for passes that average many (motion
     * blur). The layers are already smooth: read once, at the centre.
     */
    tap: (sharp, st, z, [back, front]) => compose(sharp, blurAmount(coc(z, st)), back, front),
    /**
     * Rebuild the blurred layers from the current frame.
     *
     * @param {number} radius largest CoC in full-resolution pixels
     * @param {number} [samples]
     */
    render(radius, samples = taps) {
      renderer.getDrawingBufferSize(size)
      const w = Math.max(1, Math.ceil(size.x / 2)),
        h = Math.max(1, Math.ceil(size.y / 2))
      const tile = bokehTile(radius)
      const tw = Math.ceil(w / tile),
        th = Math.ceil(h / tile)
      for (const t of [half, farTarget, nearTarget]) if (t.width !== w || t.height !== h) t.setSize(w, h)
      for (const t of [tiles, dilated]) if (t.width !== tw || t.height !== th) t.setSize(tw, th)
      texel.value.set(1 / size.x, 1 / size.y)
      halfTexel.value.set(1 / w, 1 / h)
      tileTexel.value.set(1 / tw, 1 / th)
      count.value = samples
      const previous = renderer.getRenderTarget()
      const autoClear = renderer.autoClear
      // Every pass covers its whole target. Clearing is free on a tile-based GPU;
      // keeping the old contents would read them back from memory first.
      renderer.autoClear = true
      try {
        for (const { quad, to } of passes) {
          renderer.setRenderTarget(to)
          quad.render(renderer)
        }
      } finally {
        renderer.setRenderTarget(previous)
        renderer.autoClear = autoClear
      }
    },
    dispose() {
      for (const t of [half, tiles, dilated, farTarget, nearTarget]) t.dispose()
      for (const { quad } of passes) quad.dispose()
    },
  }
}
