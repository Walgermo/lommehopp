import * as T from 'three/webgpu'
import {
  abs,
  atan,
  cameraPosition,
  clamp,
  dot,
  exp,
  float,
  fract,
  fwidth,
  length,
  max,
  min,
  mix,
  normalize,
  positionLocal,
  pow,
  reflect,
  select,
  sign,
  smoothstep,
  texture,
  vec2,
  vec3,
} from 'three/tsl'
import { ENTRY, EXIT, HALF_WIDTH } from './physics.js'
import { SHORE } from './shore-field.js'
import { skyReflectionUV } from '../toy-reflection.js'
import { fresnelDielectric, ETA_AIR, ETA_WATER } from '../gpu/optics.js'

const { cols, cells, from, step, density, fan, bank, end } = SHORE

// Foam as walls between bubbles: R a loose lace, G packed bubbles, B a broad
// drift that decides which patches open first, A the shine inside each bubble.
function foamTile(n = 256) {
  let seed = 9127
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const layer = (m) => {
    const seeds = Array.from({ length: m * m }, () => [random(), random()])
    return (x, y) => {
      const u = (x / n) * m,
        v = (y / n) * m
      let near = 9,
        next = 9
      for (let j = -1; j < 2; j++) {
        for (let i = -1; i < 2; i++) {
          const a = Math.floor(u) + i,
            b = Math.floor(v) + j
          const p = seeds[((b + m) % m) * m + ((a + m) % m)]
          const d = Math.hypot(a + p[0] - u, b + p[1] - v)
          if (d < near) {
            next = near
            near = d
          } else if (d < next) next = d
        }
      }
      return [next - near, near]
    }
  }
  const lace = layer(9),
    torn = layer(17),
    bubbles = layer(38)
  const drift = [3, 7].map((m) => [m, Array.from({ length: m * m }, random)])
  const smooth = ([m, grid], x, y) => {
    const u = (x / n) * m,
      v = (y / n) * m,
      i = Math.floor(u),
      j = Math.floor(v)
    const a = T.MathUtils.smoothstep(u - i, 0, 1),
      b = T.MathUtils.smoothstep(v - j, 0, 1)
    const at = (p, q) => grid[(q % m) * m + (p % m)]
    return T.MathUtils.lerp(
      T.MathUtils.lerp(at(i, j), at(i + 1, j), a),
      T.MathUtils.lerp(at(i, j + 1), at(i + 1, j + 1), a),
      b,
    )
  }
  const data = new Uint8Array(4 * n * n)
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const i = 4 * (y * n + x)
      const [wall] = lace(x, y)
      const [rag] = torn(x, y)
      const [film, centre] = bubbles(x, y)
      data[i] = 255 * Math.min(1, Math.exp(-wall * 3.4) * 0.6 + Math.exp(-rag * 3.6) * 0.42)
      data[i + 1] = 255 * Math.exp(-film * 4.5)
      data[i + 2] = 255 * (0.64 * smooth(drift[0], x, y) + 0.36 * smooth(drift[1], x, y))
      data[i + 3] = 255 * Math.max(0, 1 - centre * 1.7)
    }
  }
  const map = new T.DataTexture(data, n, n)
  map.wrapS = map.wrapT = T.RepeatWrapping
  map.generateMipmaps = true
  map.minFilter = T.LinearMipmapLinearFilter
  map.magFilter = T.LinearFilter
  map.anisotropy = 4
  map.needsUpdate = true
  return map
}

/** Textures of a shore field, and the look of its water on the snow. */
export function createShoreSurface(field, sky) {
  const state = new T.DataTexture(field.bytes, cells, cols)
  state.wrapT = T.RepeatWrapping
  state.magFilter = state.minFilter = T.LinearFilter
  // How far each column has slid. Foam rides on it instead of scrolling.
  const travel = new T.DataTexture(new Uint16Array(cols), 1, cols, T.RedFormat, T.HalfFloatType)
  travel.wrapT = T.RepeatWrapping
  travel.magFilter = travel.minFilter = T.LinearFilter
  const foam = foamTile()
  function upload() {
    if (!field.pack()) return
    state.needsUpdate = true
    const half = travel.image.data
    for (let c = 0; c < cols; c++) half[c] = T.DataUtils.toHalfFloat(field.slide[c])
    travel.needsUpdate = true
  }
  upload()

  // The same map from the ground to a column as shoreAt() in shore-field.js.
  function locate(p) {
    const side = select(p.x.greaterThan(0), float(1), float(-1))
    const middle = (ENTRY + EXIT) / 2
    const far = p.y.greaterThan(middle)
    const q = vec2(abs(p.x).sub(HALF_WIDTH), max(float(ENTRY).sub(p.y), p.y.sub(EXIT)))
    const out = max(q, 0)
    const corner = q.x.greaterThan(0).and(q.y.greaterThan(0))
    const d = select(corner, length(out), max(q.x, q.y))
    const right = bank + 2 * fan + end
    const turn = atan(out.y, max(out.x, 0.0001)).mul((2 / Math.PI) * fan)
    const start = select(
      side.greaterThan(0),
      select(far, float(right), float(right + bank)),
      select(far, float(bank), float(cols)),
    )
    const outward = select(far, side.negate(), side)
    const onCorner = start.add(outward.mul(turn))
    const onBank = select(
      side.greaterThan(0),
      float(EXIT).sub(p.y).mul(density).add(right),
      p.y.sub(ENTRY).mul(density),
    )
    const onEnd = select(
      far,
      p.x
        .add(HALF_WIDTH)
        .mul(density)
        .add(bank + fan),
      float(cols - fan).sub(p.x.add(HALF_WIDTH).mul(density)),
    )
    const c = select(corner, onCorner, select(q.x.greaterThanEqual(q.y), onBank, onEnd))
    // World direction away from the water, in x and z.
    const away = select(
      corner,
      normalize(out.add(0.0001)),
      select(q.x.greaterThanEqual(q.y), vec2(1, 0), vec2(0, 1)),
    ).mul(vec2(side, select(far, float(-1), float(1))))
    return { c, d, away }
  }

  /**
   * @param {any} snow linear snow albedo at this fragment
   * @param {any} p ground position (x, distance down the course)
   * @param {any} grit 0..1 snow grain
   */
  function shade(snow, p, grit) {
    const { c, d, away } = locate(p)
    // Grains break the contour by a couple of millimetres, never the motion.
    const drift = texture(foam, p.mul(0.21))
    const reach = d.add(drift.b.sub(0.5).mul(0.13)).add(grit.sub(0.5).mul(0.035))
    const size = vec2(cells, cols)
    const at = vec2(clamp(reach.sub(from).div(step), 0.5, cells - 0.5), c)
    // Quadratic B-spline: the front must not show the cells behind it.
    const f = fract(at).sub(0.5)
    const centre = at.sub(f)
    const a = f.sub(0.5),
      b = f.add(0.5)
    const lo = centre.sub(a.mul(a)).div(size)
    const hi = centre.add(b.mul(b)).div(size)
    const near0 = texture(state, lo),
      near1 = texture(state, vec2(lo.x, hi.y)),
      out0 = texture(state, vec2(hi.x, lo.y)),
      out1 = texture(state, hi)
    const cell = near0.add(near1).add(out0).add(out1).mul(0.25)
    // Fade out under the pond, and on the snow before the strip ends.
    const strip = smoothstep(-2, -0.7, d).mul(
      smoothstep(from + step * (cells - 3), from + step * (cells - 1), d).oneMinus(),
    )
    const depth = cell.r.mul(cell.r).mul(SHORE.depth)
    const edge = max(fwidth(cell.r).mul(0.7), 0.012)
    const sheet = smoothstep(float(0.2).sub(edge), float(0.2).add(edge), cell.r).mul(strip)
    const wet = max(cell.g.mul(strip), sheet)

    const slide = texture(travel, vec2(0.5, c.div(cols))).r
    const along = c.div(density)
    const riding = vec2(along, d.sub(slide))
    const lace = texture(foam, riding.mul(0.43).add(drift.rb.mul(0.06)))
    const fine = texture(foam, riding.mul(1.07))
    // A thin toe of foam leads the sheet, thicker where the water still pushes.
    const toe = smoothstep(0.24, 0.5, cell.r)
      .oneMinus()
      .mul(smoothstep(0.08, 0.45, cell.b))
      .mul(smoothstep(0, 0.12, d))
    const moving = clamp(cell.b.mul(0.92).add(toe.mul(0.45)), 0, 1)
    const web = lace.r.mul(0.5).add(fine.g.mul(0.42)).add(lace.b.mul(0.3))
    const afloat = smoothstep(0.02, 0.26, web.sub(moving.oneMinus().mul(0.92)).sub(0.1)).mul(sheet)
    // Bubbles left behind stay where they settled. Patches open from the middle.
    const ground = texture(foam, p.mul(0.39).add(0.37))
    const beads = texture(foam, p.mul(0.97))
    const rest = ground.r.mul(0.42).add(beads.g.mul(0.44)).add(ground.b.mul(0.36))
    const left = smoothstep(0.02, 0.2, rest.sub(cell.a.oneMinus().mul(0.94)).sub(0.08))
      .mul(sheet.oneMinus())
      .mul(strip)
    const froth = clamp(afloat.mul(0.94).add(left.mul(0.82)), 0, 1)

    // Soaked snow turns to grey-blue slush. Water over it takes the pond's hue.
    const slush = snow.mul(mix(vec3(1), vec3(0.56, 0.7, 0.8), wet.mul(drift.b.mul(0.3).add(0.72))))
    const clear = exp(depth.mul(vec3(-21, -6.4, -5.2)))
    const water = mix(vec3(0.02, 0.34, 0.38), slush, clear).mul(0.9)
    const body = mix(slush, water, sheet)
    const bubble = fine.g.mul(0.2).add(fine.a.mul(0.12)).add(0.76)
    const colour = mix(body, vec3(0.93, 0.975, 1).mul(bubble), froth)

    // The rounded front catches the light. Slope only, the sheet is millimetres.
    const lean = out0.r.add(out1.r).sub(near0.r).sub(near1.r)
    const ridge = clamp(lean.negate().mul(0.42), -0.32, 0.32)
      .mul(sheet)
      .mul(smoothstep(0.02, 0.2, d))
    const grain = lace.r.sub(0.5).mul(froth).mul(0.4).add(fine.g.sub(0.5).mul(0.22).mul(froth))
    const tilt = away.mul(ridge.add(grain))
    const normal = normalize(vec3(tilt.x, 1, tilt.y))
    const view = normalize(cameraPosition.sub(positionLocal))
    const facing = clamp(dot(normal, view), 0.02, 1)
    const fresnel = fresnelDielectric(facing, ETA_AIR, ETA_WATER)
    const ray = reflect(view.negate(), normal)
    const film = max(sheet, wet.mul(0.34)).mul(froth.oneMinus())
    const mirrored = sky
      ? texture(sky, skyReflectionUV(vec3(ray.x, max(0.02, ray.y), ray.z))).rgb
      : vec3(0.47, 0.71, 0.95)
    return {
      colour: colour.mul(film.mul(fresnel).oneMinus()),
      reflection: mirrored.mul(film).mul(fresnel),
      sheet,
      wet,
      froth,
      tilt,
    }
  }
  return {
    step: field.step,
    reset() {
      field.reset()
      upload()
    },
    upload,
    shade,
    dispose() {
      state.dispose()
      travel.dispose()
      foam.dispose()
    },
  }
}
