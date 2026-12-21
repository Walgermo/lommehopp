import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildSceneChart,
  chartWindow,
  sameWindow,
  obstacleRise,
  pineCanopy,
  sampleChart,
} from '../src/gpu/traced-light/scene-chart.js'
import {
  bakeLightChart,
  chartSlope,
  horizon,
  lightChartJob,
  traceSky,
  traceSun,
  SUN_TAN,
} from '../src/gpu/traced-light/trace.js'
import { height, obstacles } from '../src/physics.js'

const bounds = { minX: -20, maxX: 20, minS: -20, maxS: 20 }
const flat = { height: () => 0 }
const norm = (v) => v.map((c) => c / Math.hypot(...v))

test('flat snow sees the whole sun and the whole sky', () => {
  const chart = buildSceneChart(flat, bounds)
  assert.equal(traceSun(chart, 0, 0, 0, norm([1, 0.3, 0])), 1)
  assert.equal(traceSky(chart, 0, 0, 0), 1)
})

test('a sun below the horizon lights nothing', () => {
  const chart = buildSceneChart(flat, bounds)
  assert.equal(traceSun(chart, 0, 0, 0, norm([1, -0.1, 0])), 0)
})

test('a pine casts a shadow of the right length', () => {
  const pine = [0, 0, 'pine', 0.5, 7]
  const chart = buildSceneChart({ height: () => 0, obstacles: [pine] }, { ...bounds, texel: 0.125 })
  // Sun 45 degrees up in +x: the shadow of a 7 high cone reaches x = -7.
  const sun = norm([1, 1, 0])
  assert.equal(traceSun(chart, -3, 0, 0, sun), 0)
  assert.ok(traceSun(chart, -6, 0, 0, sun) < 0.2)
  assert.equal(traceSun(chart, -8.5, 0, 0, sun), 1)
  assert.equal(traceSun(chart, 3, 0, 0, sun), 1)
  // To the side of the canopy the snow is lit.
  assert.equal(traceSun(chart, -3, 0, pineCanopy(0.5, 7) + 1, sun), 1)
})

test('penumbra widens with distance from the caster', () => {
  // A long wall 4 high at x >= 10; sun 45 degrees up, so the edge lands at x = 6.
  const wall = { height: (x) => (x >= 10 ? 4 : 0) }
  const near = { height: (x) => (x >= 10 ? 0.5 : 0) }
  const sun = norm([1, 1, 0])
  const width = (terrain, edge) => {
    const chart = buildSceneChart(terrain, { ...bounds, texel: 0.05 })
    const xs = []
    for (let x = edge - 2; x < edge + 2; x += 0.01) {
      const v = traceSun(chart, x, 0, 0, sun, { sunTan: 0.05 })
      if (v > 0.05 && v < 0.95) xs.push(x)
    }
    return xs.length ? xs.at(-1) - xs[0] : 0
  }
  assert.ok(width(wall, 6) > 2 * width(near, 9.5))
})

test('sky visibility in a conical pit is cos² of the wall angle', () => {
  for (const slope of [0.3, 0.7, 1.2]) {
    const pit = { height: (x, s) => slope * Math.hypot(x, s) }
    const chart = buildSceneChart(pit, { ...bounds, texel: 0.1 })
    const sky = traceSky(chart, 0, 0, 0, { rays: 32, reach: 18 })
    const exact = Math.cos(Math.atan(slope)) ** 2
    assert.ok(Math.abs(sky - exact) < 0.02, `${slope}: ${sky} vs ${exact}`)
  }
})

test('horizon finds a ridge', () => {
  const ridge = { height: (x) => (x >= 5 ? 5 : 0) }
  const chart = buildSceneChart(ridge, { ...bounds, texel: 0.1 })
  const h = horizon(chart, 0, 0, 0, 1, 0)
  assert.ok(Math.abs(h.angle - Math.PI / 4) < 0.03)
  assert.ok(horizon(chart, 0, 0, 0, -1, 0).angle <= 0)
})

test('obstacles rise from their base and never dig', () => {
  assert.equal(obstacleRise('pine', 0.5, 7, 0), 7)
  assert.equal(obstacleRise('pine', 0.5, 7, 5), 0)
  assert.ok(obstacleRise('rock', 1, 2, 0) > 1.8)
  assert.equal(obstacleRise('rock', 1, 2, 1.5), 0)
})

test('the light chart keeps sun, sky and bounce for the real course', () => {
  const chart = buildSceneChart(
    { height, obstacles },
    { minX: -24, maxX: 24, minS: 0, maxS: 120, texel: 0.5 },
  )
  const sun = norm([0.55, 0.5, 0.3])
  const light = bakeLightChart(chart, sun, { rays: 8 })
  assert.equal(light.data.length, chart.width * chart.depth * 4)
  let lit = 0,
    shade = 0,
    sky = 0,
    bounce = 0
  for (let k = 0; k < light.data.length; k += 4) {
    if (light.data[k] > 250) lit++
    if (light.data[k] < 5) shade++
    sky += light.data[k + 1] / 255
    bounce += light.data[k + 2] / 255
  }
  const n = chart.width * chart.depth
  assert.ok(lit / n > 0.4, `lit ${lit / n}`)
  assert.ok(shade / n > 0.02, `shade ${shade / n}`)
  assert.ok(sky / n > 0.6 && sky / n < 1, `sky ${sky / n}`)
  assert.ok(bounce / n > 0.001, `bounce ${bounce / n}`)
  // Right behind the first pine, away from the sun, the snow is in shadow.
  const [px, ps] = obstacles[0]
  const at = (x, s) => {
    const i = Math.round((x - chart.minX) / chart.texel),
      j = Math.round((s - chart.minS) / chart.texel)
    return light.data[(j * chart.width + i) * 4]
  }
  assert.ok(at(px - sun[0] * 2, ps - sun[2] * 2) < 60)
  assert.ok(sampleChart(chart, chart.top, px, ps) > sampleChart(chart, chart.ground, px, ps) + 5)
  assert.ok(SUN_TAN > 0)
})

test('a plain hillside and the crown of a mound keep the whole sky, a gully does not', () => {
  const at = (terrain, x, s) => {
    const chart = buildSceneChart(terrain, { ...bounds, texel: 0.25 })
    const y = sampleChart(chart, chart.ground, x, s)
    return traceSky(chart, x, y, s, {
      rays: 16,
      reach: 12,
      slope: chartSlope(chart, chart.ground, x, s),
    })
  }
  assert.ok(at({ height: (x) => 0.6 * x }, 0, 0) > 0.995)
  assert.ok(at({ height: (x, s) => 3 * Math.exp(-(x * x + s * s) / 18) }, 1.5, 0) > 0.99)
  assert.ok(at({ height: (x) => 0.8 * Math.abs(x) }, 0, 0) < 0.85)
})

test('rocks are stood on, pines are stood under', () => {
  const terrain = {
    height: () => 0,
    obstacles: [
      [-6, 0, 'pine', 0.5, 7],
      [6, 0, 'rock', 1.5, 2],
    ],
  }
  const chart = buildSceneChart(terrain, { ...bounds, texel: 0.25 })
  assert.equal(sampleChart(chart, chart.stand, -6, 0), 0)
  assert.ok(sampleChart(chart, chart.top, -6, 0) > 6.5)
  assert.ok(sampleChart(chart, chart.stand, 6, 0) > 1.7)
  const light = bakeLightChart(chart, norm([0, 1, 0.2]), { rays: 8 })
  const texel = (x, s) =>
    (Math.round((s - chart.minS) / 0.25) * chart.width + Math.round((x - chart.minX) / 0.25)) * 4
  // Under the pine: no sun. On top of the rock: full sun.
  assert.ok(light.data[texel(-6, 0)] < 10)
  assert.ok(light.data[texel(6, 0)] > 245)
  // Alpha carries the standing height.
  const top = light.low + (light.data[texel(6, 0) + 3] / 255) * light.span
  assert.ok(Math.abs(top - sampleChart(chart, chart.stand, 6, 0)) < 0.02)
})

test('the chart window snaps, looks ahead and keeps its size', () => {
  const a = chartWindow(3, 100),
    b = chartWindow(9, 110),
    c = chartWindow(3, 120)
  // Hysteresis: the current window holds a little past the midpoint.
  assert.equal(chartWindow(3, 116, {}, a), a)
  assert.ok(sameWindow(chartWindow(3, 124, {}, a), c))
  assert.ok(sameWindow(a, b))
  assert.ok(!sameWindow(a, c))
  assert.equal(a.maxS - a.minS, c.maxS - c.minS)
  assert.ok(a.maxS - 100 > 3 * (100 - a.minS) - 64)
  assert.ok(a.minX < 3 && a.maxX > 3)
})

test('a job traced in slices gives the same chart as one traced at once', () => {
  const terrain = { height, obstacles }
  const window = chartWindow(0, 60, {
    width: 32,
    length: 64,
    behind: 16,
    texel: 0.5,
  })
  const sun = norm([-0.22, 0.145, 0.965])
  const whole = bakeLightChart(buildSceneChart(terrain, window), sun, {
    rays: 8,
  })
  let clock = 0
  const job = lightChartJob(terrain, window, sun, { rays: 8 }, () => (clock += 0.4))
  let slices = 0,
    sliced = null
  while (!(sliced = job.step(2))) slices++
  assert.ok(slices > 20, `only ${slices} slices`)
  assert.deepEqual(sliced.data, whole.data)
  assert.equal(job.step(2), sliced)
})

test('render context owners come and go in any order', async () => {
  const { addRenderContext } = await import('../src/gpu/render-context.js')
  const base = { value: { keep: 1 } }
  const renderer = { contextNode: base }
  const removeA = addRenderContext(renderer, (v) => ({
    ...v,
    a: (v.a ?? 0) + 1,
  }))
  const removeB = addRenderContext(renderer, (v) => ({
    ...v,
    b: 1,
    sawA: v.a,
  }))
  assert.deepEqual({ ...renderer.contextNode.value }, { keep: 1, a: 1, b: 1, sawA: 1 })
  removeA()
  assert.deepEqual({ ...renderer.contextNode.value }, { keep: 1, b: 1, sawA: undefined })
  removeA()
  removeB()
  assert.equal(renderer.contextNode, base)
})

test('the shader side builds from a baked chart and only touches the key light', async () => {
  const { lightChartTexture, keptLight, keptLightContext, tracedSunNode } =
    await import('../src/gpu/traced-light/nodes.js')
  const T = await import('three/webgpu')
  const { uniform, texture, positionWorld, float } = await import('three/tsl')
  const chart = buildSceneChart(flat, { ...bounds, texel: 1 })
  const light = lightChartTexture(bakeLightChart(chart, norm([1, 1, 0]), { rays: 4 }))
  assert.equal(light.tex.image.width, chart.width)
  // The first sample point maps to the centre of the first texel.
  const f = light.frame.value
  assert.ok(Math.abs((chart.minX - f.x) * f.z - 0.5 / chart.width) < 1e-9)
  assert.ok(keptLight(light).isNode)
  const sun = new T.DirectionalLight(),
    lamp = new T.SpotLight()
  const ao = float(1)
  const merged = keptLightContext({ ao, tag: 1 }, light, { sun })
  assert.equal(merged.tag, 1)
  assert.equal(merged.ao, ao, 'screen AO keeps its own entry')
  assert.equal(merged.shadowLight, sun)
  const lit = { material: new T.MeshLambertNodeMaterial(), context: {} }
  const glass = {
    material: Object.assign(new T.MeshLambertNodeMaterial(), { transparent: true }),
    context: {},
  }
  // Materials that do not receive kept light see an open sun and no coverage.
  assert.equal(merged.shadow.setup(glass).value, 1)
  assert.ok(merged.shadow.setup(lit).isNode && merged.shadow.setup(lit).value === undefined)
  assert.deepEqual(merged.indirectDiffuse.setup(glass).value.toArray(), [0, 0, 0, 0])
  assert.ok(merged.indirectDiffuse.setup(lit).isNode)
  // Another light's shadow cannot share the entry.
  assert.throws(() => keptLightContext({ shadow: ao, shadowLight: lamp }, light, { sun }))
  // Single parts can be left out.
  const only = (parts) => Object.keys(keptLightContext({}, light, { sun, parts })).sort()
  assert.deepEqual(only({ sun: false }), ['indirectDiffuse'])
  assert.deepEqual(only({ sky: false, bounce: false }), ['shadow', 'shadowLight'])
  assert.deepEqual(only({ sun: false, sky: false, bounce: false }), [])
  // Charts of another size are refused rather than silently stretched.
  assert.throws(() =>
    light.update({
      ...bakeLightChart(buildSceneChart(flat, { ...bounds, texel: 2 }), [0, 1, 0]),
    }),
  )
  const heights = texture(new T.DataTexture(chart.top, chart.width, chart.depth, T.RedFormat, T.FloatType))
  const trace = tracedSunNode(
    heights,
    light.frame,
    chart.texel,
    uniform(chart.high),
    uniform(new T.Vector3(1, 1, 0)),
  )
  assert.ok(trace(positionWorld).isNode)
})

test('traced light follows the rider, the sun and the horizon', async () => {
  const { makeTracedLight } = await import('../src/gpu/traced-light/index.js')
  const { renderFeatures } = await import('../src/graphics.js')
  const T = await import('three/webgpu')
  assert.equal(renderFeatures('ytelse').tracedLight, null)
  assert.equal(renderFeatures('kvalitet', { search: '?realism=-traced' }).tracedLight, null)
  assert.deepEqual(renderFeatures('kvalitet', { search: '?realism=-traced-sky' }).tracedLight.parts, {
    sun: true,
    sky: false,
    bounce: true,
  })
  const settings = { ...renderFeatures('kvalitet').tracedLight, width: 32, length: 64, texel: 0.5, rays: 4 }
  let clock = 0
  const tick = () => (clock += 0.5)
  const renderer = { contextNode: null }
  const sun = new T.DirectionalLight(0xffffff, 2)
  const traced = makeTracedLight(
    renderer,
    { height, obstacles },
    { sun, settings, shadowFar: 64, now: tick, workNow: tick },
  )
  // The hooks and a blank chart of the final size exist before anything is
  // traced, so nothing recompiles when the first chart lands.
  const hooks = renderer.contextNode.value
  assert.ok(hooks.shadow && hooks.shadowLight === sun && hooks.indirectDiffuse)
  const texture = traced.chart.tex
  assert.deepEqual([texture.image.width, texture.image.height], [65, 129])
  assert.equal(traced.chart.weight.value, 0)
  assert.equal(traced.traced, false)
  assert.deepEqual(traced.chart.shadowFar.value.toArray(), [64 * 0.8, 64])
  const focus = new T.Vector3(0, 0, -60),
    day = new T.Vector3(-0.22, 0.145, -0.965).normalize()
  let frames = 0
  while (!traced.traced && frames++ < 5000) traced.update(focus, day)
  assert.ok(traced.traced, 'no chart')
  assert.ok(frames > 3, `the first trace took only ${frames} frames`)
  assert.equal(renderer.contextNode.value, hooks)
  assert.equal(traced.chart.tex, texture)
  assert.equal(traced.stats.bakes, 1)
  assert.ok(traced.stats.lastBakeMs > 0)
  for (let i = 0; i < 2000; i++) traced.update(focus, day)
  assert.equal(traced.stats.bakes, 1, 'retraced without cause')
  assert.ok(traced.chart.weight.value > 0.99)
  assert.ok(traced.chart.bounceLight.value.r > 1.5)
  // A rider weaving across a grid line keeps the window.
  for (let i = 0; i < 400; i++) {
    focus.z = -80 + (i % 2 ? 0.5 : -0.5)
    traced.update(focus, day)
  }
  assert.equal(traced.stats.bakes, 1, 'flipped between windows')
  assert.equal(traced.stats.pending, false)
  // Moving on a full window step traces the next window.
  focus.z = -124
  for (let i = 0; i < 5000 && traced.stats.bakes < 2; i++) traced.update(focus, day)
  assert.equal(traced.stats.bakes, 2)
  // A placed scene settles at once.
  focus.z = -300
  traced.update(focus, day)
  assert.equal(traced.stats.pending, true)
  traced.settle()
  assert.equal(traced.stats.bakes, 3)
  assert.equal(traced.chart.weight.value, 1)
  // Below the horizon: fade out, trace nothing.
  const set = new T.Vector3(0, -0.2, -1).normalize()
  for (let i = 0; i < 2000; i++) traced.update(focus, set)
  assert.equal(traced.chart.weight.value, 0)
  assert.equal(traced.stats.bakes, 3)
  traced.dispose()
  assert.equal(renderer.contextNode, null)
})
