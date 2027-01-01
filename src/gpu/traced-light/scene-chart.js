/**
 * Scene chart: the course seen from straight above, as two height layers.
 *
 * `ground` is the snow surface, `top` the highest solid above it (pines as
 * cones, rocks as half ellipsoids), `stand` the surface rays start from. Rays are traced against `top`, which is
 * the landscape height-field trace AAA engines use for software ray tracing
 * (Unreal Lumen traces landscape height fields the same way). The chart is
 * built once per course from the same `height` and `obstacles` that physics
 * and collision use, so light and gameplay agree about where things are.
 *
 * Chart space is (x, s) with y up. World z is -s.
 */

const { max, min, floor, sqrt, hypot, round, abs } = Math

/** Canopy radius of a pine with trunk radius `r` and height `h`. */
export const pineCanopy = (r, h) => max(2.4 * r, 0.16 * h)

/** Height of one obstacle above its own base at horizontal distance `d` from its centre. */
export function obstacleRise(type, r, h, d) {
  if (type === 'pine') {
    const reach = pineCanopy(r, h)
    return d < reach ? h * (1 - d / reach) : 0
  }
  // Rocks sit 0.16 into the snow (forest.js scenery()).
  return d < r ? max(0, h * sqrt(1 - (d * d) / (r * r)) - 0.16) : 0
}

/**
 * @param {{ height: (x: number, s: number) => number, obstacles?: any[] }} terrain
 * @param {{ minX: number, maxX: number, minS: number, maxS: number, texel?: number }} bounds
 */
export function buildSceneChart(terrain, bounds, previous = undefined) {
  const steps = sceneChartSteps(terrain, bounds, previous)
  for (;;) {
    const { done, value } = steps.next()
    if (done) return value
  }
}

/** `buildSceneChart` as a generator that yields every few rows (see `lightChartJob`). */
export function* sceneChartSteps(terrain, { minX, maxX, minS, maxS, texel = 0.25 }, previous) {
  const width = max(2, Math.ceil((maxX - minX) / texel) + 1)
  const depth = max(2, Math.ceil((maxS - minS) / texel) + 1)
  const ground = new Float32Array(width * depth)
  const top = new Float32Array(width * depth)
  // Terrain height is fixed for the lifetime of the course. Reuse the
  // overlap of successive snapped grids, but always re-stamp obstacles.
  const dx = (minX - previous?.minX) / texel,
    ds = (minS - previous?.minS) / texel
  const reuse =
    previous?.texel === texel &&
    Number.isInteger(dx) &&
    Number.isInteger(ds) &&
    Math.abs(dx) < width &&
    previous.width === width
  for (let j = 0; j < depth; j++) {
    let i = 0
    if (reuse && j + ds >= 0 && j + ds < previous.depth) {
      const start = max(0, -dx),
        end = min(width, width - dx),
        at = (j + ds) * width + dx
      for (; i < start; i++) ground[j * width + i] = terrain.height(minX + i * texel, minS + j * texel)
      ground.set(previous.ground.subarray(at + start, at + end), j * width + start)
      i = end
    }
    for (; i < width; i++) ground[j * width + i] = terrain.height(minX + i * texel, minS + j * texel)
    if (j % 8 === 7) yield
  }
  top.set(ground)
  // Where rays start: the snow, or a rock's own surface. A rock is something
  // to stand on, so its hits belong to its top; a pine is something to stand
  // under.
  const stand = ground.slice()
  for (const [x, s, type, r, h] of terrain.obstacles ?? []) {
    const reach = type === 'pine' ? pineCanopy(r, h) : r
    const i0 = max(0, floor((x - reach - minX) / texel)),
      i1 = min(width - 1, Math.ceil((x + reach - minX) / texel))
    const j0 = max(0, floor((s - reach - minS) / texel)),
      j1 = min(depth - 1, Math.ceil((s + reach - minS) / texel))
    if (i0 > i1 || j0 > j1) continue
    const base = terrain.height(x, s)
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const rise = obstacleRise(type, r, h, hypot(minX + i * texel - x, minS + j * texel - s))
        if (rise > 0) {
          top[j * width + i] = max(top[j * width + i], base + rise)
          if (type !== 'pine') stand[j * width + i] = max(stand[j * width + i], base + rise)
        }
      }
  }
  let low = Infinity,
    high = -Infinity
  for (let k = 0; k < top.length; k++) {
    low = min(low, ground[k])
    high = max(high, top[k])
  }
  return { ground, stand, top, width, depth, minX, minS, texel, low, high }
}

/** Bilinear sample of one chart layer, clamped at the border. */
export function sampleChart(chart, layer, x, s) {
  const { width, depth, minX, minS, texel } = chart
  const u = min(width - 1.0001, max(0, (x - minX) / texel)),
    v = min(depth - 1.0001, max(0, (s - minS) / texel))
  const i = floor(u),
    j = floor(v),
    a = u - i,
    b = v - j,
    k = j * width + i
  return (
    (layer[k] * (1 - a) + layer[k + 1] * a) * (1 - b) +
    (layer[k + width] * (1 - a) + layer[k + width + 1] * a) * b
  )
}

export const insideChart = (chart, x, s) =>
  x >= chart.minX &&
  s >= chart.minS &&
  x <= chart.minX + (chart.width - 1) * chart.texel &&
  s <= chart.minS + (chart.depth - 1) * chart.texel

/**
 * The chart window around a rider at (x, s): a fixed size, snapped to a
 * coarse grid so it only moves when the rider has covered real ground.
 * Most of it lies ahead (down the course, +s), where the camera looks.
 *
 * `current` is the window in use. It is kept until the rider is well past
 * the midpoint to the next one, so a rider standing on a grid line does not
 * flip between two windows.
 *
 * @returns {{ minX: number, maxX: number, minS: number, maxS: number, texel: number, cx: number, cs: number }}
 */
export function chartWindow(
  x,
  s,
  { width = 96, length = 288, behind = 64, snap = 32, texel = 0.25 } = {},
  current = null,
) {
  if (
    current &&
    current.texel === texel &&
    abs(x - current.cx) < snap * 0.7 &&
    abs(s - current.cs) < snap * 0.7
  )
    return current
  const cx = snap * round(x / snap),
    cs = snap * round(s / snap)
  return {
    minX: cx - width / 2,
    maxX: cx + width / 2,
    minS: cs - behind,
    maxS: cs - behind + length,
    texel,
    cx,
    cs,
  }
}

/** Texture size of a window, the same for every window with these settings. */
export const windowSize = ({ width = 96, length = 288, texel = 0.25 }) => ({
  width: max(2, Math.ceil(width / texel) + 1),
  depth: max(2, Math.ceil(length / texel) + 1),
})

export const sameWindow = (a, b) =>
  Boolean(a && b && a.minX === b.minX && a.minS === b.minS && a.texel === b.texel)
