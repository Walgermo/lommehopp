import * as T from 'three/webgpu'
import {
  Fn,
  vec3,
  vec4,
  uniform,
  attribute,
  varying,
  modelViewMatrix,
  clamp,
  max,
  cameraProjectionMatrix,
} from 'three/tsl'
import { GUST_RATE, PARK_WIND, windDirection } from '../cloth.js'
import { rng } from '../alpine.js'
import { snowClump } from '../snow-clump.js'
import { grain } from './snow.js'
import { powderLight, powderVeil } from '../gpu/powder-veil.js'
import { billboardGeometry, billboardVertex, particleCenter, softDisc } from '../gpu/billboards.js'
import { transparentFocus } from '../gpu/transparent-focus.js'

// Coarse chips catch the scene lights. A smaller set of translucent soft
// billboards follows the same trajectories, expanding as the fines disperse.
export function powder(scene, low, evening, boughs = [], daylight) {
  const flow = windDirection(PARK_WIND)
  const random = rng(380)
  const count = low ? 240 : 450
  const cloud = new T.InstancedMesh(
    snowClump(low ? 0 : 1),
    new T.MeshLambertNodeMaterial({ color: 0xf5fcff, emissive: evening ? 0x23344f : 0x444f61 }),
    count,
  )
  cloud.instanceMatrix.setUsage(T.DynamicDrawUsage)
  const spots = Math.ceil(count / 4) + (low ? 0 : 16)
  const position = new T.InstancedBufferAttribute(new Float32Array(spots * 3), 3).setUsage(T.DynamicDrawUsage)
  const mist = new T.InstancedBufferAttribute(new Float32Array(spots * 3), 3).setUsage(T.DynamicDrawUsage)
  const haze = billboardGeometry({ particleCenter: position, mist })

  const pixels = uniform(1)
  const mistAttr = attribute('mist', 'vec3')
  const sun = varying(vec3())
  const material = new T.MeshBasicNodeMaterial({
    color: evening ? 0xc9e2ff : 0xf7fbff,
    transparent: true,
    depthWrite: false,
    fog: false,
  })
  // Kicked-up powder stays crisp over the defocused slope (after depth of field).
  transparentFocus(material)
  material.vertexNode = Fn(() => {
    const depth = modelViewMatrix.mul(vec4(particleCenter, 1)).z.negate()
    const diameter = pixels.mul(cameraProjectionMatrix[1].y).mul(mistAttr.x).div(max(0.1, depth))
    if (!low) sun.assign(powderLight(particleCenter, daylight))
    return billboardVertex(particleCenter, clamp(diameter, 1, 120))
  })()
  if (low) material.opacityNode = varying(mistAttr.y).mul(softDisc())
  else {
    const veil = powderVeil(varying(mistAttr.z), sun)
    material.colorNode = veil.rgb.mul(evening ? vec3(0.58, 0.76, 1) : vec3(0.93, 0.97, 1))
    material.opacityNode = varying(mistAttr.y).mul(veil.a)
  }

  const veil = new T.Mesh(haze, material)
  cloud.frustumCulled = veil.frustumCulled = false
  scene.add(cloud, veil)
  const temp = new T.Object3D()
  const specs = Array.from({ length: count }, () => [random(), random(), random(), random()])
  const p = {}
  return (r, pixelCount, time) => {
    let n = 0,
      m = 0
    for (let i = 0; i < count; i++) {
      const [u, v, w, b] = specs[i]
      if (!grain(p, r, i >= count * 0.46, u, v, w, b)) continue
      temp.position.set(p.x, p.y, p.z)
      temp.scale.set(p.radius, p.radius, p.radius * 1.6)
      temp.rotation.set(p.age * 8, w * 6.28 + p.age * 4, v * 6.28 - p.age * 6)
      temp.updateMatrix()
      cloud.setMatrixAt(n++, temp.matrix)
      if (i % 4 === 0) {
        // Dense chips fly through the fine powder. The wind catches the
        // fines after separation, while a landing leaves a rolling lip.
        const carry = p.age * p.age
        position.setXYZ(m, p.x + flow.x * carry, p.y + carry * 0.34, p.z + flow.z * carry)
        mist.setXYZ(m++, 0.08 + p.age * (0.58 + b), 0.31 * p.mist, v * 32 + p.age * 3)
      }
    }
    // Four wisps per tree, in the existing powder draw. Peak flex trails
    // the flag by the bending and spring lag. Age wraps on the replay clock.
    if (!low && time) {
      for (const b of boughs) {
        if (Math.abs(b.s - r.s) > 24) continue
        if (m + 4 > spots) break
        const phase = time * GUST_RATE + b.phase - Math.PI - 0.56
        const age = T.MathUtils.euclideanModulo(phase, 2 * Math.PI) / GUST_RATE
        if (age > 1) continue
        const fade = Math.sin(age * Math.PI)
        for (let j = 0; j < 4; j++) {
          const drift = age * (0.72 + j * 0.18)
          position.setXYZ(
            m,
            b.x + flow.x * drift + (j - 1.5) * age * 0.18,
            b.y - age * age * (1.1 + j * 0.36),
            -b.s + flow.z * drift,
          )
          mist.setXYZ(m++, 0.14 + age * (0.78 + j * 0.19), fade * 0.36, b.phase + j * 5.2 + age * 2)
        }
      }
    }
    cloud.count = n
    cloud.instanceMatrix.needsUpdate = n > 0
    pixels.value = pixelCount
    haze.instanceCount = m
    position.needsUpdate = mist.needsUpdate = m > 0
  }
}
