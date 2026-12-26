// Browser half of test/traced-light-context.browser.mjs (served by Vite so the
// bare three imports resolve to the same module instance as src/).
import * as T from 'three/webgpu'
import { stadiumLight } from '../src/gi/stadium-light.js'
import { float } from 'three/tsl'
import { addRenderContext } from '../src/gpu/render-context.js'
import { ScreenAOContextNode } from '../src/gpu/screen-ao.js'
import { installSkySpecular } from '../src/gpu/sky-specular.js'
import { blankLightChart, keptLightContext, lightChartTexture } from '../src/gpu/traced-light/nodes.js'

export async function run() {
  const renderer = new T.WebGPURenderer({ canvas: document.querySelector('canvas'), forceWebGL: true })
  await renderer.init()
  renderer.shadowMap.enabled = true
  // As src/gpu/renderer.js does: no analytic sky reflection, so the sky below is all diffuse.
  installSkySpecular(renderer)
  const camera = new T.PerspectiveCamera(50, 1, 0.1, 10)
  camera.position.z = 2
  const target = new T.RenderTarget(16, 16, { type: T.FloatType })
  const lights = {
    sun: new T.DirectionalLight(0xffffff, 1),
    lamp: new T.DirectionalLight(0xffffff, 1),
    sky: new T.HemisphereLight(0xffffff, 0xffffff, 1),
  }
  for (const l of [lights.sun, lights.lamp]) {
    l.position.set(0, 0, 5)
    l.castShadow = true
  }
  // Every texel: a quarter of the sun, half the sky, full bounce; the ground is at 0.
  const chart = lightChartTexture(blankLightChart({ width: 64, depth: 64 }, 1))
  const light = { ...blankLightChart({ width: 64, depth: 64 }, 1), minX: -32, minS: -32 }
  for (let i = 0; i < light.data.length; i += 4) light.data.set([64, 128, 255, 0], i)
  const set = ({ weight = 1, far = 1, bounce = 0 } = {}) => {
    chart.weight.value = weight
    chart.shadowFar.value.set(far * 0.8, far)
    chart.bounceLight.value.setScalar(bounce)
  }
  chart.update(light)
  const shoot = async (material, lit) => {
    const scene = new T.Scene()
    for (const name of lit) scene.add(lights[name], ...(lights[name].target ? [lights[name].target] : []))
    const mesh = new T.Mesh(new T.PlaneGeometry(4, 4), material())
    mesh.receiveShadow = true
    scene.add(mesh)
    renderer.setRenderTarget(target)
    renderer.render(scene, camera)
    const px = await renderer.readRenderTargetPixelsAsync(target, 8, 8, 1, 1)
    renderer.setRenderTarget(null)
    return px[1]
  }
  const install = (parts) =>
    addRenderContext(renderer, (value) => keptLightContext(value, chart, { sun: lights.sun, parts }))
  const color = 0xe6e6e6
  const materials = {
    standard: () => new T.MeshStandardNodeMaterial({ color, roughness: 1 }),
    lambert: () => new T.MeshLambertNodeMaterial({ color }),
  }
  const lit = {}
  for (const [k, m] of Object.entries(materials)) {
    const r = (lit[k] = {})
    r.off = await shoot(m, ['sun', 'lamp', 'sky'])
    r.sunOff = await shoot(m, ['sun'])
    r.lampOff = await shoot(m, ['lamp'])
    r.skyOff = await shoot(m, ['sky'])
    let remove = install()
    set({ weight: 0, bounce: 1 })
    r.blank = await shoot(m, ['sun', 'lamp', 'sky'])
    set()
    r.sun = await shoot(m, ['sun'])
    r.lamp = await shoot(m, ['lamp'])
    r.sky = await shoot(m, ['sky'])
    set({ far: 100 })
    r.sunNear = await shoot(m, ['sun'])
    set({ bounce: 1 })
    r.bounce = (await shoot(m, ['sky'])) - r.sky
    remove()
    // Bounce alone with screen AO, installed after traced light as a tier change may do.
    remove = install({ sun: false, sky: false })
    const removeAO = addRenderContext(renderer, (value) => ({ ...value, ao: new ScreenAOContextNode(float(0.25)) }))
    const both = await shoot(m, ['sky'])
    set()
    const aoOnly = await shoot(m, ['sky'])
    r.bounceAO = both - aoOnly
    removeAO()
    remove()
  }
  const other = {}
  const rest = {
    transparent: () => new T.MeshLambertNodeMaterial({ color, transparent: true }),
    noDepthWrite: () => new T.MeshLambertNodeMaterial({ color, depthWrite: false }),
    basic: () => new T.MeshBasicNodeMaterial({ color }),
  }
  for (const [k, m] of Object.entries(rest)) {
    const off = await shoot(m, ['sun', 'sky'])
    const remove = install()
    set({ bounce: 1 })
    other[k] = { off, on: await shoot(m, ['sun', 'sky']) }
    remove()
  }
  // A vertical Lambertian plate over level snow sees half the sky and
  // half the ground. The RGB horizon term is deliberately saturated above.
  // It must not be added again when the local ground integral replaces it.
  const stadium = {}
  for (const bounce of [false, true]) {
    const snow = stadiumLight(() => 0, lights.sky, bounce, 0.85)
    const remove = addRenderContext(renderer, (value) =>
      keptLightContext(value, chart, { sun: lights.sun, snow, parts: { sun: false } }),
    )
    const plate = (color) => () => {
      const mat = new T.MeshPhongNodeMaterial({ color })
      mat.userData.stadium = true
      return mat
    }
    const white = plate(0xffffff)
    set({ bounce: 0.85 })
    snow.update(new T.Vector3(0, 1, 0))
    if (!bounce) stadium.sky = await shoot(white, ['sky'])
    else {
      stadium.full = await shoot(white, ['sky'])
      stadium.black = await shoot(plate(0), ['sky'])
      snow.update(new T.Vector3(1, 0, 0))
      stadium.grazing = await shoot(white, ['sky'])
      snow.update(new T.Vector3(0, 1, 0))
      for (let i = 0; i < light.data.length; i += 4) light.data[i] = 0
      chart.update(light)
      stadium.blocked = await shoot(white, ['sky'])
      // Cover a re-centred, partly covering and missing chart. A zero
      // visibility border must not project an infinite strip of shadow.
      for (const [key, minX] of [['outside', 2], ['edge', -3.5], ['inside', -32]]) {
        chart.update({ ...light, minX })
        stadium[key] = await shoot(white, ['sky'])
      }
      set({ weight: 0, bounce: 0.85 })
      stadium.blank = await shoot(white, ['sky'])
      lights.sky.intensity = 0
      set({ bounce: 0.85 })
      snow.update(new T.Vector3(0, 1, 0))
      stadium.dark = await shoot(white, ['sky'])
    }
    remove()
    snow.dispose()
  }
  target.dispose()
  chart.dispose()
  renderer.dispose()
  return { lit, other, stadium }
}
