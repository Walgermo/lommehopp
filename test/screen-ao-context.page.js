// Browser half of test/screen-ao-context.browser.mjs (served by Vite so the
// bare three imports resolve to the same module instance as src/).
import * as T from 'three/webgpu'
import { float } from 'three/tsl'
import { ScreenAOContextNode, installScreenAO } from '../src/gpu/screen-ao.js'

export async function run() {
  const renderer = new T.WebGPURenderer({ canvas: document.querySelector('canvas'), forceWebGL: true })
  await renderer.init()
  const scene = new T.Scene()
  scene.add(new T.HemisphereLight(0xffffff, 0xffffff, 3))
  const camera = new T.PerspectiveCamera(50, 1, 0.1, 10)
  camera.position.z = 2
  const geometry = new T.PlaneGeometry(4, 4)
  const target = new T.RenderTarget(16, 16)
  const shoot = async (material) => {
    const mesh = new T.Mesh(geometry, material)
    scene.add(mesh)
    renderer.setRenderTarget(target)
    renderer.render(scene, camera)
    const px = await renderer.readRenderTargetPixelsAsync(target, 8, 8, 1, 1)
    renderer.setRenderTarget(null)
    scene.remove(mesh)
    return px[1]
  }
  const materials = () => ({
    standard: new T.MeshStandardNodeMaterial({ color: 0x808080, roughness: 1 }),
    lambert: new T.MeshLambertNodeMaterial({ color: 0x808080 }),
    noDepthWrite: new T.MeshLambertNodeMaterial({ color: 0x808080, depthWrite: false }),
    basic: new T.MeshBasicNodeMaterial({ color: 0x808080 }),
  })
  const off = {},
    on = {}
  for (const [k, m] of Object.entries(materials())) off[k] = await shoot(m)
  const ao = { contextValue: (value) => ({ ...value, ao: new ScreenAOContextNode(float(0.25)) }) }
  const remove = installScreenAO(renderer, ao)
  for (const [k, m] of Object.entries(materials())) on[k] = await shoot(m)
  remove()
  const after = await shoot(materials().lambert)
  target.dispose()
  renderer.dispose()
  return { off, on, after }
}
