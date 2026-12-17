import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { createGear } from '../../src/skistua/equipment.js'
const canvas = document.querySelector('#toy')
const palette = ['#ec291a', '#ffae13', '#f8f3df', '#0d956c', '#1561ee', '#6f48ca', '#ed5f92', '#101e32']
window.renderGear = async (raw) => {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true })
  renderer.setSize(1024, 700)
  renderer.setClearColor(0x746050)
  renderer.toneMapping = T.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.05
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(22.5, 1024 / 700, 0.1, 6)
  camera.position.set(0, 0.355, 1.025)
  camera.lookAt(0, 0.158, 0)
  const light = (c, i, x, y, z) => {
    const a = new T.DirectionalLight(c, i)
    a.position.set(x, y, z)
    scene.add(a)
  }
  scene.add(new T.HemisphereLight(0xfff2e2, 0xeab88c, 1.05))
  light(0xc7e2ff, 2.15, -3, 3, -2)
  light(0xffc07b, 2.7, 2, 3, -1)
  light(0xf7f5ff, 1.3, -1, 1, 3)
  const loader = new GLTFLoader()
  const models = await Promise.all(
    raw.map(async (b64) => {
      const { scene: o } = await loader.parseAsync(
        Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)).buffer,
        '',
      )
      o.traverse((m) => {
        if (!m.isMesh) return
        m.material = m.material.clone()
      })
      return o
    }),
  )
  const root = new T.Group()
  scene.add(root)
  const rig = new T.Group()
  root.add(rig)
  rig.scale.setScalar(0.176)
  rig.position.set(0, 0.033, 0.0466)
  let hits = []
  const gear = createGear(models, rig, palette, (v) => hits.push(v))
  window.testRender = (n) => {
    const keys = ['body', 'suit', 'head', 'skis', 'boots', 'goggles', 'lamp', 'gloves', 'bindings']
    const cfg = {
      colors: { head: 0, suit: 4, skis: 7, goggles: 1, lamp: 1, gloves: 3, boots: 2, bindings: 0 },
    }
    const elapsed = performance.now()
    let top = 0,
      count = 0
    for (let i = 0; i < 3 ** 9; i++) {
      for (let j = 0; j < 9; j++) cfg[keys[j]] = Math.floor(i / 3 ** j) % 3
      gear.apply(cfg)
      if (i % 127 === 0) {
        count++
        hits = []
        gear.test()
        for (let j = 0; j < 125; j++) {
          gear.update(0.016)
          top = Math.max(top, gear.height)
        }
        if (!hits.length || hits.length > 6 || hits.some((v) => v <= 0 || !Number.isFinite(v)))
          throw Error('Impact error ' + JSON.stringify({ i, hits }))
        if (gear.height !== 0) throw Error('Motion at rest')
        rig.updateMatrixWorld(true)
        rig.traverse((m) => {
          if (!m.matrixWorld.elements.every(Number.isFinite)) throw Error('Non-finite ' + m.name)
        })
      }
    }
    return { elapsed: performance.now() - elapsed, top, count }
  }
}
