import * as T from 'three/webgpu'
import {
  Fn,
  vec4,
  uniform,
  attribute,
  varying,
  modelViewMatrix,
  clamp,
  max,
  cameraProjectionMatrix,
} from 'three/tsl'
import { rng } from '../alpine.js'
import { grain } from './snow.js'
import { billboardGeometry, billboardVertex, particleCenter, softDisc } from '../gpu/billboards.js'

// Coarse chips catch the scene lights. A smaller set of translucent soft
// billboards follows the same trajectories, expanding as the fines disperse.
export function powder(scene, low, evening) {
  const random = rng(380)
  const count = low ? 240 : 450
  const cloud = new T.InstancedMesh(
    new T.IcosahedronGeometry(1, 0),
    new T.MeshLambertNodeMaterial({ color: 0xf5fcff, emissive: evening ? 0x23344f : 0x444f61 }),
    count,
  )
  cloud.instanceMatrix.setUsage(T.DynamicDrawUsage)
  const spots = Math.ceil(count / 4)
  const position = new T.InstancedBufferAttribute(new Float32Array(spots * 3), 3).setUsage(T.DynamicDrawUsage)
  const mist = new T.InstancedBufferAttribute(new Float32Array(spots * 2), 2).setUsage(T.DynamicDrawUsage)
  const haze = billboardGeometry({ particleCenter: position, mist })

  const pixels = uniform(1)
  const mistAttr = attribute('mist', 'vec2')
  const material = new T.MeshBasicNodeMaterial({
    color: evening ? 0xc9e2ff : 0xf7fbff,
    transparent: true,
    depthWrite: false,
    fog: false,
  })
  material.vertexNode = Fn(() => {
    const depth = modelViewMatrix.mul(vec4(particleCenter, 1)).z.negate()
    const diameter = pixels.mul(cameraProjectionMatrix[1].y).mul(mistAttr.x).div(max(0.1, depth))
    return billboardVertex(particleCenter, clamp(diameter, 1, 120))
  })()
  material.opacityNode = varying(mistAttr.y).mul(softDisc())

  const veil = new T.Mesh(haze, material)
  cloud.frustumCulled = veil.frustumCulled = false
  scene.add(cloud, veil)
  const temp = new T.Object3D()
  const specs = Array.from({ length: count }, () => [random(), random(), random(), random()])
  const p = {}
  return (r, pixelCount) => {
    let n = 0,
      m = 0
    for (let i = 0; i < count; i++) {
      const [u, v, w, b] = specs[i]
      if (!grain(p, r, i >= count * 0.46, u, v, w, b)) continue
      temp.position.set(p.x, p.y, p.z)
      temp.scale.set(p.radius, p.radius, p.radius * 1.6)
      temp.rotation.x = p.age * 8
      temp.updateMatrix()
      cloud.setMatrixAt(n++, temp.matrix)
      if (i % 4 === 0) {
        position.setXYZ(m, p.x, p.y, p.z)
        mist.setXY(m++, 0.08 + p.age * (0.58 + b), 0.31 * p.mist)
      }
    }
    cloud.count = n
    cloud.instanceMatrix.needsUpdate = n > 0
    pixels.value = pixelCount
    haze.instanceCount = m
    position.needsUpdate = mist.needsUpdate = m > 0
  }
}
