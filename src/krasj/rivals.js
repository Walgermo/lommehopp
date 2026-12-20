import * as T from 'three/webgpu'
import { attribute, mix, normalView, vec3 } from 'three/tsl'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { distant } from '../gpu/rider-geometry.js'
import { crossSlope } from './layout.js'
import { groundSlope } from './physics.js'

const { smoothstep, lerp } = T.MathUtils
const { atan, sin, cos, hypot } = Math
const capacity = 3

// The riders share the hill but each has an intact set of targets. Keep
// the local ski unobscured, especially at launch and when lines converge.
function visibility(local, other) {
  if (other.done || other.dnf) return 0
  const ds = other.s - local.s
  const distance = hypot(other.x - local.x, ds)
  return smoothstep(distance, 0.65, 1.55) * smoothstep(ds, -3.6, -1) * (1 - smoothstep(distance, 32, 52))
}

// Reuse the classic Blender mould without loading any new assets. Only
// the outer shells are needed. Boots and deck follow the ground while the
// rider counterbalances around the ankles, as in the full rig.
export function rivalBatch(scene, model) {
  const boots = []
  const body = []
  model.updateMatrixWorld(true)
  model.traverse((part) => {
    if (!part.isMesh) return
    const name = part.parent.name
    const base = name === 'ski' || name.startsWith('boot')
    if (['Tread', 'Ivory'].includes(part.material.name)) return
    if (name === 'head' && part.material.name === 'Boot') return
    const geo = new T.BufferGeometry()
    geo.setIndex(part.geometry.index)
    for (const key of ['position', 'normal']) geo.setAttribute(key, part.geometry.attributes[key].clone())
    geo.applyMatrix4(part.matrixWorld)
    const parts = base ? boots : body
    parts.push(geo)
  })
  const colors = new T.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(
    T.DynamicDrawUsage,
  )
  const material = new T.MeshBasicNodeMaterial({ transparent: true, depthWrite: false })
  material.name = 'Krasj rival'
  const dye = attribute('rivalTint', 'vec4')
  const rim = normalView.z.abs().oneMinus().pow(2)
  material.colorNode = mix(dye.rgb.mul(normalView.y.mul(0.26).add(0.84)), vec3(1), rim.mul(0.86))
  material.opacityNode = dye.a.mul(rim.mul(0.36).add(0.56))
  function batch(parts) {
    const geo = distant(mergeGeometries(parts))
    geo.setAttribute('rivalTint', colors)
    const mesh = new T.InstancedMesh(geo, material, capacity)
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    mesh.frustumCulled = false
    mesh.visible = false
    scene.add(mesh)
    return mesh
  }
  const deck = batch(boots)
  const suit = batch(body)
  const pivot = new T.Object3D()
  const rider = new T.Object3D()
  const dyeColor = new T.Color()
  const binding = new T.Vector3(0, -0.8, 0.24)
  const ankle = new T.Vector3(0, 0.162, 0)
  const offset = new T.Vector3()
  return function draw(local, rivals) {
    let n = 0
    if (rivals)
      for (const r of rivals) {
        const alpha = visibility(local, r)
        if (!alpha) continue
        dyeColor.set(r.color)
        colors.setXYZW(n, dyeColor.r, dyeColor.g, dyeColor.b, alpha)
        const gx = crossSlope(r.s, r.x)
        const gs = groundSlope(r.s, r.x)
        const grade = atan(gs * cos(r.yaw) + gx * sin(r.yaw))
        const bank = atan((gx * cos(r.yaw) - gs * sin(r.yaw)) * cos(grade))
        const flight = smoothstep(r.air, 0, 1.1)
        const pitch = lerp(grade, r.pitch, flight)
        const roll = lerp(bank + r.lean * 0.3, r.roll, flight)
        pivot.rotation.set(pitch, -r.yaw, roll, 'YXZ')
        pivot.position.set(r.x, r.y + 0.02, -r.s)
        if (r.tumbling) {
          // A snag rotates around the hips, not the point of ski contact.
          pivot.position.sub(offset.copy(binding).applyQuaternion(pivot.quaternion))
          pivot.rotation.set(pitch - r.spin, -r.yaw + 0.68 * sin(r.spin), roll, 'YXZ')
          pivot.position.add(offset.copy(binding).applyQuaternion(pivot.quaternion))
        }
        pivot.updateMatrix()
        deck.setMatrixAt(n, pivot.matrix)
        rider.rotation.set(-flight * 0.107 - r.shock * 0.125, 0, -r.lean * 0.38, 'ZXY')
        rider.position.copy(ankle).sub(offset.copy(ankle).applyQuaternion(rider.quaternion))
        rider.updateMatrix()
        suit.setMatrixAt(n, rider.matrix.premultiply(pivot.matrix))
        if (++n === capacity) break
      }
    deck.count = suit.count = n
    deck.visible = suit.visible = n > 0
    if (n) deck.instanceMatrix.needsUpdate = suit.instanceMatrix.needsUpdate = colors.needsUpdate = true
  }
}
