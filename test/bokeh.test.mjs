import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { BOKEH_TAPS, bokehBudget, bokehTile, makeBokeh } from '../src/gpu/bokeh.js'
import { blurLimit, MAX_BLUR, pullRoute, routeAhead, thinLensAperture } from '../src/gpu/miniature.js'
import { float, vec3 } from 'three/tsl'

test('one dilated tile covers the largest foreground blur', () => {
  for (const height of [720, 1080, 1440, 2160]) {
    const radius = blurLimit(0.03, height * 1.78, height)
    assert.ok(bokehTile(radius) >= radius / 2)
  }
  assert.equal(bokehTile(4), 8)
})

test('the blur follows the picture height and stops at a real macro aperture', () => {
  assert.equal(blurLimit(0.05, 1920, 1080), MAX_BLUR * 1080)
  assert.ok(Math.abs(blurLimit(0.015, 1920, 1080) / 1080 - 0.018) < 1e-9)
  // A portrait phone scales by its narrow side.
  assert.ok(blurLimit(0.015, 390, 844) < blurLimit(0.015, 1500, 844))
  assert.equal(blurLimit(0, 1920, 1080), 0)
})

test('the park lens follows subject distance, viewing angle and f-number', () => {
  // A 30 mm lens on a 24 mm high gate, focused at 630 mm. By similar
  // triangles the infinity image is 7.5 mm × (31.5 − 30) / 30 = 0.375 mm.
  const angle = 360 * Math.atan(12 / 30) / Math.PI
  const radius = (fov, mm, stop) => blurLimit(thinLensAperture(fov, mm, stop), 1920, 1080)
  const expected = 0.375 * 1080 / (2 * 24)
  assert.ok(Math.abs(radius(angle, 630, 4) - expected) < 1e-9)
  assert.ok(Math.abs(radius(angle, 1230, 4) - expected / 2) < 1e-9)
  assert.ok(Math.abs(radius(angle, 630, 8) - expected / 2) < 1e-9)
  assert.ok(radius(54, 630, 4) < expected)
  assert.equal(radius(angle, 30, 4), MAX_BLUR * 1080)
})

test('the player can read the course nearly two seconds ahead at any speed', () => {
  assert.equal(routeAhead(0), 18)
  assert.ok(routeAhead(25) / 25 > 1.8)
  assert.equal(routeAhead(200), 75)
})

test('the focus pull takes the same time at any frame rate, and a held clock cuts', () => {
  assert.equal(pullRoute(60, 0, 0), 0)
  assert.equal(pullRoute(60, 0, 1), 0)
  const after = (hz) => {
    let ahead = 60
    for (let i = 0; i < hz / 2; i++) ahead = pullRoute(ahead, 0, 1 / hz)
    return ahead
  }
  assert.ok(Math.abs(after(60) - after(120)) < 1e-9)
  assert.ok(after(60) < 5)
})

test('budget: five passes and three half-resolution layers', () => {
  const { passes, bytes } = bokehBudget({ x: 1280, y: 720 }, 21.6)
  assert.equal(passes, 5)
  assert.ok(bytes < 5.7e6)
  assert.ok(BOKEH_TAPS[1] < BOKEH_TAPS[2])
})

test('passes restore the render target and automatic clearing', () => {
  const drawn = []
  let target = 'canvas'
  const renderer = {
    autoClear: true,
    getDrawingBufferSize: (v) => v.set(1000, 500),
    getRenderTarget: () => target,
    setRenderTarget: (t) => (target = t),
    render: () => drawn.push([target.texture.name, target.width, target.height]),
  }
  const bokeh = makeBokeh(renderer, {
    scene: () => vec3(1),
    distance: () => float(4),
    coc: () => float(2),
    name: 'probe',
  })
  bokeh.render(15)
  assert.deepEqual(drawn, [
    ['probeHalf', 500, 250],
    ['probeTiles', 63, 32],
    ['probeDilated', 63, 32],
    ['probeFar', 500, 250],
    ['probeNear', 500, 250],
  ])
  assert.equal(target, 'canvas')
  assert.equal(renderer.autoClear, true)
  bokeh.dispose()
})

test('the blur never reads a depth texture (Metal LOM-29)', () => {
  const source = readFileSync(new URL('../src/gpu/bokeh.js', import.meta.url), 'utf8')
  assert.doesNotMatch(source, /depthTexture|new T\.DepthTexture/)
})
