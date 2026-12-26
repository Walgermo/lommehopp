import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  pondWaterReflectionMode,
  pondWaterCalm,
  createWater,
  pondReflectionWeights,
  pondWaterPicturePath,
  buildWaterMaterial,
} from '../src/pond/water.js'
import { createRun } from '../src/pond/physics.js'
import { mirrorsDisabled } from '../src/gpu/planar-mirror.js'
import { markSkyDome } from '../src/gpu/atmosphere-pass.js'
import { uniform, texture } from 'three/tsl'
import * as T from 'three/webgpu'

test('pondWaterReflectionMode picks ssr for kvalitet/ultra when mirrors allowed', () => {
  assert.equal(mirrorsDisabled(), false)
  assert.equal(pondWaterReflectionMode(1), 'ssr')
  assert.equal(pondWaterReflectionMode(2), 'ssr')
})

test('pondWaterReflectionMode picks sky for ytelse (no SSR Loop compiled)', () => {
  assert.equal(pondWaterReflectionMode(0), 'sky')
})

test('pondWaterCalm stays still until the ski hits the water', () => {
  assert.equal(pondWaterCalm(null), 1)
  assert.equal(pondWaterCalm({ entryAt: 0 }), 1)
  assert.equal(pondWaterCalm({ entryAt: 240 }), 0)
})

test('all quality and ultra views keep the planar overlay without SSR until contact', () => {
  for (const tier of [1, 2]) {
    for (const cameraY of [19.97, 8, 4]) {
      const calm = pondReflectionWeights({ tier, cameraY, calm: 1 })
      assert.deepEqual(calm, { planar: 1, ssr: 0 })
      assert.equal(
        pondWaterPicturePath({
          useSsr: true,
          ssrWeight: calm.ssr,
          hasCapture: false,
        }),
        'overlay',
      )
      assert.deepEqual(pondReflectionWeights({ tier, cameraY, calm: 0 }), {
        planar: 1,
        ssr: 1,
      })
    }
  }
  for (const calm of [0, 1]) {
    assert.deepEqual(pondReflectionWeights({ tier: 0, cameraY: 19, calm }), {
      planar: 0,
      ssr: 0,
    })
    assert.deepEqual(pondReflectionWeights({ tier: 1, cameraY: -1, calm }), {
      planar: 0,
      ssr: 0,
    })
  }
  assert.equal(pondWaterPicturePath({ useSsr: true, ssrWeight: 1, hasCapture: true }), 'overlay')
  assert.equal(pondWaterPicturePath({ useSsr: true, ssrWeight: 1, hasCapture: false }), 'cheap')
  assert.equal(pondWaterPicturePath({ useSsr: false, ssrWeight: 0, hasCapture: false }), 'cheap')
})

test('sky and pond passes submit visible spray only once per view and restore hidden objects', () => {
  const scene = new T.Scene()
  const camera = new T.PerspectiveCamera(47, 16 / 9, 0.07, 5700)
  camera.position.set(0, 8, 5)
  const sun = new T.DirectionalLight()
  const dome = markSkyDome(new T.Mesh())
  dome.material.name = 'skyDomeAtmosphere'
  const sky = {
    uniforms: {
      solar: { value: new T.Vector3(0, 1, 0) },
      night: { value: 0 },
      weather: { value: new T.Vector3() },
    },
  }
  const spray = new T.Group()
  spray.name = 'pondSpray'
  const mist = new T.Points()
  const droplets = new T.Mesh()
  const hidden = new T.Sprite()
  hidden.visible = false
  spray.add(mist, droplets, hidden)
  const line = new T.LineSegments()
  const sprite = new T.Sprite()
  const rider = new T.Mesh()
  rider.name = 'pondRider'
  const bank = new T.Mesh()
  bank.name = 'pondBank'
  const pace = new T.Mesh()
  pace.name = 'pondPaceSki'
  scene.add(dome, spray, line, sprite, sun, rider, bank, pace)
  let target = null
  const draws = []
  const renderer = {
    autoClear: true,
    shadowMap: { autoUpdate: true },
    getDrawingBufferSize: (v) => v.set(1280, 720),
    getRenderTarget: () => target,
    setRenderTarget(next) {
      target = next
    },
    render(object, view) {
      if (object !== scene) return
      // Mirror Three: an object draws when visible and on a layer the camera sees.
      const visible = new Set()
      object.traverseVisible((obj) => {
        if (obj.layers.test(view.layers)) visible.add(obj)
      })
      const surface = scene.getObjectByName('pondWater')
      draws.push({
        pass:
          target?.texture.name ??
          (visible.has(surface) ? 'water' : visible.has(mist) ? 'spray' : 'solids'),
        visible,
        waterDepth: surface.material.depthTest,
        shadows: sun.shadow.autoUpdate,
      })
    },
  }
  for (const mobile of [false, true]) {
    draws.length = 0
    const water = createWater(scene, {
      renderer,
      camera,
      sky,
      sun,
      tier: 1,
      mobile,
    })
    water.update({ x: 0, s: 42, tick: 0, phase: 'snow' }, 1)
    water.drawPicture(renderer)
    const passes = (obj) => draws.filter(({ visible }) => visible.has(obj)).map(({ pass }) => pass)
    assert.deepEqual(
      draws.map(({ pass }) => pass),
      ['planarMirrorColour', 'skyDepthless', 'solids', 'water', 'spray'],
    )
    assert.deepEqual(passes(mist), ['spray'])
    assert.deepEqual(passes(droplets), ['spray'])
    assert.deepEqual(passes(hidden), [])
    assert.deepEqual(passes(line), ['planarMirrorColour', 'solids'])
    assert.deepEqual(passes(sprite), ['planarMirrorColour', 'solids'])
    assert.equal(draws.find(({ pass }) => pass === 'water').waterDepth, false)
    assert.ok(passes(rider).includes('spray'))
    assert.ok(passes(bank).includes('spray'))
    assert.ok(passes(pace).includes('spray'))
    assert.equal(draws.at(-1).shadows, false)
    assert.equal(sun.shadow.autoUpdate, true)
    assert.equal(hidden.visible, false)
    // The true pond mirror fills misses with the dome; the scene passes never see it.
    assert.deepEqual(passes(dome), ['planarMirrorColour', 'skyDepthless'])
    assert.equal(dome.layers.test(camera.layers), false)
    assert.equal(renderer.autoClear, true)
    // At water level the overlay still draws, but needs no reflection capture.
    draws.length = 0
    camera.position.y = 0
    const skim = { ...createRun(), s: 54, tick: 1, phase: 'water', entryAt: 1 }
    water.update(skim, 2)
    water.drawPicture(renderer)
    assert.deepEqual(passes(rider), ['solids'])
    assert.equal(draws.find(({ pass }) => pass === 'water').waterDepth, true)
    assert.ok(passes(bank).includes('spray'))
    assert.ok(passes(pace).includes('spray'))
    assert.deepEqual(passes(mist), ['spray'])
    draws.length = 0
    water.update({ ...skim, s: 60, tick: 2, phase: 'splash', crashAt: 2, crash: 'dive' }, 3)
    water.drawPicture(renderer)
    assert.deepEqual(passes(rider), ['solids'])
    assert.equal(draws.find(({ pass }) => pass === 'water').waterDepth, true)
    assert.equal(scene.getObjectByName('pondWater').material.depthTest, true)
    // Seeking back up the hill must restore the depthless approach.
    draws.length = 0
    camera.position.y = 8
    water.update({ x: 0, s: 42, tick: 0, phase: 'snow' }, 1)
    water.drawPicture(renderer)
    assert.ok(passes(rider).includes('spray'))
    assert.equal(draws.find(({ pass }) => pass === 'water').waterDepth, false)
    water.dispose()
  }
})

function stubUniforms() {
  const tex = new T.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1)
  tex.needsUpdate = true
  const depth = new T.DepthTexture(1, 1, T.UnsignedIntType)
  return {
    sunlight: uniform(1),
    fieldScale: uniform(new T.Vector2(0.05, -0.008)),
    field: texture(tex),
    size: uniform(new T.Vector2(8, 8)),
    detail: texture(tex),
    sun: uniform(new T.Vector3()),
    gates: Array.from({ length: 5 }, () => uniform(new T.Vector4())),
    ski: uniform(new T.Vector4()),
    peaks: texture(tex),
    reflected: texture(tex),
    projection: uniform(new T.Matrix4()),
    weight: uniform(0),
    ssrColour: texture(tex),
    ssrDepth: texture(depth),
    ssrViewProj: uniform(new T.Matrix4()),
    ssrNearFar: uniform(new T.Vector2(0.07, 5700)),
    ssrWeight: uniform(0),
    calm: uniform(1),
  }
}

test('buildWaterMaterial stamps specialized reflection mode on userData', () => {
  const u = stubUniforms()
  const ssr = buildWaterMaterial(u, { reflection: 'ssr' })
  const sky = buildWaterMaterial(u, { reflection: 'sky' })
  const planar = buildWaterMaterial(u, { reflection: 'planar' })
  assert.equal(ssr.userData.pondReflection, 'ssr')
  assert.equal(sky.userData.pondReflection, 'sky')
  assert.equal(planar.userData.pondReflection, 'planar')
  ssr.dispose()
  sky.dispose()
  planar.dispose()
})
