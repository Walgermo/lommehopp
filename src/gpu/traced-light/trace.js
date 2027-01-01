/**
 * Reference ray tracer against the scene chart, and the light chart it bakes.
 *
 * This is the truth the shader nodes in `nodes.js` are checked against, and
 * it is also what fills the light chart: every chart texel traces its rays
 * once and keeps the result (sun visibility, sky visibility, bounced snow
 * light). Frames then read the kept hit instead of tracing it again. The
 * chart is traced anew only when the sun moves.
 */
import { insideChart, sampleChart, sceneChartSteps } from './scene-chart.js'

const { max, min, sin, cos, atan2, hypot, PI } = Math

/** Tangent of the sun's angular radius (0.27 degrees). */
export const SUN_TAN = 0.0047

/**
 * Fraction of the sun's disc visible from (x, y, s) along unit direction
 * `dir` = [dx, dy, ds]. Cone trace: the narrowest clearance over distance,
 * measured against the disc's radius, gives a penumbra that is sharp near
 * the caster and soft far from it.
 */
export function traceSun(
  chart,
  x,
  y,
  s,
  dir,
  { sunTan = SUN_TAN, reach = 160, bias = 0.02 } = {},
  flat = hypot(dir[0], dir[2]),
) {
  const dx = dir[0],
    dy = dir[1],
    ds = dir[2]
  if (dy <= 0) return 0
  // Above the highest solid nothing can block.
  const end = min(reach, flat > 1e-6 ? (chart.high - y) / (dy / flat) / flat : 0)
  let open = 1
  let t = chart.texel * 0.5
  while (t < end) {
    const px = x + dx * t,
      ps = s + ds * t
    if (!insideChart(chart, px, ps)) break
    const clear = y + bias + dy * t - sampleChart(chart, chart.top, px, ps)
    open = min(open, 0.5 + clear / (2 * sunTan * t))
    if (open <= 0) return 0
    // Step by the clearance (sphere tracing a height field), never less than half a texel.
    t += max(chart.texel * 0.5, clear * 0.5)
  }
  return max(0, open)
}

/** Elevation of the horizon above the horizontal, looking along azimuth (ax, as) from (x, y, s). */
export function horizon(chart, x, y, s, ax, as, { reach = 48, bias = 0.02 } = {}, hit = { angle: 0, t: 0 }) {
  let best = -Infinity,
    hitT = 0
  // Steps grow with distance: near occluders matter most.
  for (let t = chart.texel, k = 0; t < reach; t += chart.texel * (1 + 0.18 * k), k++) {
    const px = x + ax * t,
      ps = s + as * t
    if (!insideChart(chart, px, ps)) break
    const slope = (sampleChart(chart, chart.top, px, ps) - y - bias) / t
    if (slope > best) {
      best = slope
      hitT = t
    }
  }
  hit.angle = best === -Infinity ? 0 : atan2(best, 1)
  hit.t = hitT
  return hit
}

/**
 * Cosine-weighted sky visibility of a point on the chart, plus where the
 * hidden part of the sky looks instead (for bounce).
 * With a constant horizon h in every direction this is exactly cos²(h).
 *
 * `slope` is the surface gradient [dy/dx, dy/ds] at the point. A slope hides
 * part of the sky by tilting alone, and the lit pass already accounts for
 * that through the normal, so only what rises above the tangent plane
 * counts: a plain hillside and the crown of a mound stay fully open, a
 * gully and the foot of a ridge do not.
 */
export function traceSky(chart, x, y, s, { rays = 16, reach = 48, turn = 0.5, slope = null, visit } = {}) {
  let sky = 0
  // A fan only needs the latest hit. Never share scratch data across jobs.
  const h = { angle: 0, t: 0 }
  const options = { reach }
  for (let i = 0; i < rays; i++) {
    const a = ((i + turn) / rays) * 2 * PI,
      ax = cos(a),
      as = sin(a)
    horizon(chart, x, y, s, ax, as, options, h)
    const rise = slope ? slope[0] * ax + slope[1] * as : 0
    const own = rise > 0 ? (rise * rise) / (1 + rise * rise) : 0
    const hidden = max(0, (h.angle > 0 ? sin(h.angle) ** 2 : 0) - own)
    sky += 1 - hidden
    if (visit && hidden > 0) visit(x + ax * h.t, s + as * h.t, hidden / rays)
  }
  return sky / rays
}

/** Gradient [dy/dx, dy/ds] of a chart layer, over a span wide enough to ignore texel noise. */
export function chartSlope(chart, layer, x, s, e = chart.texel * 2) {
  return [
    (sampleChart(chart, layer, x + e, s) - sampleChart(chart, layer, x - e, s)) / (2 * e),
    (sampleChart(chart, layer, x, s + e) - sampleChart(chart, layer, x, s - e)) / (2 * e),
  ]
}

function sunFacing(chart, layer, x, s, dir) {
  const e = chart.texel
  const gx = (sampleChart(chart, layer, x + e, s) - sampleChart(chart, layer, x - e, s)) / (2 * e)
  const gs = (sampleChart(chart, layer, x, s + e) - sampleChart(chart, layer, x, s - e)) / (2 * e)
  const l = hypot(gx, 1, gs)
  return max(0, (-gx / l) * dir[0] + (1 / l) * dir[1] + (-gs / l) * dir[2])
}

/**
 * Trace every chart texel once and keep the hits.
 * Returns RGBA8: R sun visibility, G sky visibility, B bounced sunlight
 * (the share of the hemisphere that looks at sunlit snow, times that snow's
 * cosine to the sun; stored as its square root, see `BOUNCE_GAMMA`),
 * A ground height as a fraction of `low` to `low + span`. The kept hits
 * belong to the ground; the shader uses A to tell a fragment on the snow
 * from one high in a tree, which the ground's hits do not describe.
 *
 * `sunDir` is in chart space [dx, dy, ds], pointing at the sun.
 */
export function bakeLightChart(chart, sunDir, options) {
  const steps = lightChartSteps(chart, sunDir, options)
  for (;;) {
    const { done, value } = steps.next()
    if (done) return value
  }
}

/** Bounce is small and 8 bits are few: the chart stores bounce^(1/2). */
export const BOUNCE_GAMMA = 2

/**
 * The same bake as a generator that yields after every chart row, so a
 * frame can spend a few milliseconds on it and carry on (`lightChartJob`).
 */
export function* lightChartSteps(
  chart,
  sunDir,
  { rays = 16, skyReach = 48, sunReach = 160, sunTan = SUN_TAN, stride = 4, data } = {},
) {
  const { width, depth, minX, minS, texel } = chart
  const ground = chart.stand ?? chart.ground
  const sun = new Float32Array(width * depth)
  data ??= new Uint8Array(width * depth * 4)
  // Keep the generator's yields at the same row boundaries, but let V8
  // optimize the hot loops as ordinary functions. All texels share a sun.
  const flat = hypot(sunDir[0], sunDir[2])
  const options = { sunTan, reach: sunReach }
  function sunRow(j) {
    for (let i = 0; i < width; i++)
      sun[j * width + i] = traceSun(
        chart,
        minX + i * texel,
        ground[j * width + i],
        minS + j * texel,
        sunDir,
        options,
        flat,
      )
  }
  for (let j = 0; j < depth; j++) {
    sunRow(j)
    yield
  }
  const lit = { ...chart, sun }
  // Sky and bounce vary slowly, so they are traced on a coarser grid. Each
  // sample turns its fan of azimuths by a 4 x 4 interleaved offset, and a
  // small tent filter then averages 16 fans: 16 x rays directions a texel
  // instead of visible spokes.
  const cw = Math.ceil((width - 1) / stride) + 1,
    cd = Math.ceil((depth - 1) / stride) + 1
  const coarse = [new Float32Array(cw * cd), new Float32Array(cw * cd)]
  function skyRow(j) {
    for (let i = 0; i < cw; i++) {
      const x = minX + min(width - 1, i * stride) * texel,
        z = minS + min(depth - 1, j * stride) * texel
      let bounce = 0
      coarse[0][j * cw + i] = traceSky(chart, x, sampleChart(chart, ground, x, z), z, {
        rays,
        reach: skyReach,
        turn: (((i & 3) * 4 + (j & 3) * 7) % 16) / 16 + 1 / 32,
        slope: chartSlope(chart, ground, x, z),
        visit(hx, hs, weight) {
          const facing = sunFacing(chart, chart.top, hx, hs, sunDir)
          bounce += weight * facing * sampleChart(lit, sun, hx, hs)
        },
      })
      coarse[1][j * cw + i] = min(1, bounce)
    }
  }
  for (let j = 0; j < cd; j++) {
    skyRow(j)
    yield
  }
  return yield* packLight(chart, sun, coarse, stride, data)
}

// Shared by the reference tracer and the worker. Match the same filtering,
// quantisation and bounce curve even when WebAssembly is unavailable.
export function* packLight(chart, sun, coarse, stride, data) {
  const { width, depth, minX, minS, texel } = chart
  const ground = chart.stand ?? chart.ground
  const cw = Math.ceil((width - 1) / stride) + 1
  const cd = Math.ceil((depth - 1) / stride) + 1
  const smooth = coarse.map((layer) => tent(tent(layer, cw, cd), cw, cd))
  const grid = { width: cw, depth: cd, minX, minS, texel: texel * stride }
  let top = -Infinity
  for (let k = 0; k < ground.length; k++) top = max(top, ground[k])
  const low = chart.low,
    span = max(1, top - low)
  function packRow(j) {
    for (let i = 0; i < width; i++) {
      const k = j * width + i,
        x = minX + i * texel,
        z = minS + j * texel
      data[k * 4] = Math.round(255 * sun[k])
      data[k * 4 + 1] = Math.round(255 * sampleChart(grid, smooth[0], x, z))
      data[k * 4 + 2] = Math.round(255 * sampleChart(grid, smooth[1], x, z) ** (1 / BOUNCE_GAMMA))
      data[k * 4 + 3] = Math.round((255 * (ground[k] - low)) / span)
    }
  }
  for (let j = 0; j < depth; j++) {
    packRow(j)
    if (j % 16 === 15) yield
  }
  return { data, width, depth, minX, minS, texel, low, span }
}

/**
 * Chart and bake as one job that advances by a time budget. `step(ms)`
 * returns the finished light chart, or null while there is more to trace.
 */
export function lightChartJob(terrain, bounds, sunDir, options, now = () => performance.now()) {
  const steps = (function* () {
    const chart = yield* sceneChartSteps(terrain, bounds)
    return yield* lightChartSteps(chart, sunDir, options)
  })()
  let result = null
  return {
    step(ms = 2) {
      if (result) return result
      const end = now() + ms
      do {
        const { done, value } = steps.next()
        if (done) return (result = value)
      } while (now() < end)
      return null
    },
  }
}

/** 3 x 3 tent filter (1 2 1), clamped at the border. */
function tent(layer, w, d) {
  const out = new Float32Array(layer.length)
  for (let j = 0; j < d; j++)
    for (let i = 0; i < w; i++) {
      let sum = 0
      for (let b = -1; b <= 1; b++)
        for (let a = -1; a <= 1; a++)
          sum +=
            (2 - Math.abs(a)) *
            (2 - Math.abs(b)) *
            layer[min(d - 1, max(0, j + b)) * w + min(w - 1, max(0, i + a))]
      out[j * w + i] = sum / 16
    }
  return out
}

/** World-space sun direction (x, y, z) to chart space (x, y, s). */
export const toChartDir = ([x, y, z]) => [x, y, -z]
