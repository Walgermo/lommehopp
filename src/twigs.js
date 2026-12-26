import * as T from 'three/webgpu'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { HZ, clamp } from './physics.js'
import { rng } from './alpine.js'

// The tapered stem, needle fans and snow are separate instanced surfaces.
// Droop and snow unloading follow glsl-studies' snow on a pine bough.
function shootGeometry(kind, mobile) {
  const pieces = [],
    rand = rng(197)
  const v = (x, y, z) => new T.Vector3(x, y, z)
  function add(g, color) {
    const c = new T.Color(color)
    const a = g.attributes.position
    const rgb = new Float32Array(a.count * 3)
    for (let i = 0; i < a.count; i++) c.toArray(rgb, i * 3)
    g.setAttribute('color', new T.BufferAttribute(rgb, 3))
    pieces.push(g)
  }
  function stalk(a, b, r1, r2, color) {
    const d = b.clone().sub(a)
    const g = new T.CylinderGeometry(r2, r1, d.length(), mobile ? 4 : 6, 1)
    g.applyQuaternion(new T.Quaternion().setFromUnitVectors(v(0, 1, 0), d.normalize()))
    const p = a.clone().lerp(b, 0.5)
    add(g.translate(p.x, p.y, p.z), color)
  }
  if (kind === 'base') {
    stalk(v(-0.22, 0, 0), v(0.19, 0, 0), 0.044, 0.029, 0x57341d)
    stalk(v(0.18, 0, 0), v(0.209, 0.012, 0.009), 0.029, 0.007, 0xdca56d)
  } else if (kind === 'cap') {
    for (let i = 0; i < 6; i++) {
      const t = 0.26 + 0.128 * i
      const g = new T.SphereGeometry(1, mobile ? 5 : 8, mobile ? 3 : 5)
      add(
        g
          .scale(0.161, 0.064 + 0.064 * rand(), 0.21 - 0.092 * t)
          .translate(t, 0.052 - 0.04 * t * t, (rand() - 0.5) * 0.077),
        0xeff7ff,
      )
    }
  } else {
    stalk(v(0.185, 0, 0), v(1, -0.036, 0), 0.03, 0.009, 0x664332)
    const pos = [],
      rgb = []
    for (let i = 0; i < 14; i++) {
      const t = 0.215 + i * 0.049,
        side = i % 2 ? 1 : -1
      const a = v(t, -0.04 * t, 0),
        b = v(t + 0.152, 0.028 * rand(), side * (0.36 - 0.23 * t))
      stalk(a, b, 0.012, 0.005, 0x253d28)
      const count = mobile ? 9 : 18
      for (let n = 0; n < count; n++) {
        const p = a.clone().lerp(b, n / count)
        const c = new T.Color([0x224934, 0x32503c, 0x132d25, 0x4d6750, 0x869e97][Math.floor(rand() * 5)])
        pos.push(
          p.x,
          p.y,
          p.z,
          p.x + 0.008,
          p.y + 0.014,
          p.z + 0.021 * side,
          p.x + 0.035 + 0.06 * rand(),
          p.y - 0.034 + 0.084 * rand(),
          p.z + side * (rand() - 0.33) * 0.22,
        )
        for (let k = 0; k < 3; k++) rgb.push(...c.toArray())
      }
    }
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
    g.setAttribute('color', new T.Float32BufferAttribute(rgb, 3))
    g.setAttribute('uv', new T.Float32BufferAttribute(new Float32Array((pos.length * 2) / 3), 2))
    g.setIndex(Array.from({ length: pos.length / 3 }, (_, i) => i))
    g.computeVertexNormals()
    pieces.push(g)
  }
  const merged = mergeGeometries(pieces)
  pieces.forEach((g) => g.dispose())
  return merged
}
export function lowBranches(scene, mobile, terrain) {
  const { height } = terrain
  const mat = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide })
  const meshes = ['base', 'sprig', 'cap'].map((kind) => {
    const m = new T.InstancedMesh(
      shootGeometry(kind, mobile),
      mat,
      terrain.endless ? 128 : terrain.shoots.length,
    )
    m.frustumCulled = false
    m.receiveShadow = m.castShadow = true
    scene.add(m)
    return m
  })
  const node = new T.Object3D(),
    pivot = new T.Vector3()
  return (r, post) => {
    const now = r.tick / HZ + post
    for (const mesh of meshes) mesh.count = 0
    function put(m) {
      node.updateMatrix()
      if (m.count < m.instanceMatrix.count) m.setMatrixAt(m.count++, node.matrix)
    }
    for (const b of terrain.shoots) {
      if (b.s - r.s > 43 || b.s - r.s < -10) continue
      const event = r.brushes.find((e) => e.id === b.id)
      const age = event ? Math.max(0, now - event.tick / HZ) : 0
      const t = clamp(age / 0.076),
        force = event?.force ?? 0
      const reach = b.length - b.root,
        drop = b.ty - b.y
      const yaw = b.side > 0 ? 0 : Math.PI
      const load = Math.atan2(drop, reach)
      const recoil = Math.exp(-4.5 * age) * Math.sin(age * 18)
      const base = b.x + b.side * b.root
      node.position.set(base, b.y, -b.s)
      node.scale.set(Math.hypot(reach, drop), 1, 1)
      node.rotation.set(0, yaw + b.side * 0.19 * force * recoil, load + 0.09 * force * recoil, 'YXZ')
      put(meshes[0])
      pivot.set(0.19, 0, 0).applyMatrix4(node.matrix)
      const flying = event?.broken && age > 0.076
      const flight = Math.max(0, age - 0.076)
      const shift = flying ? (1 - Math.exp(-flight * 2.6)) * event.speed * 0.119 : 0
      const x = pivot.x + b.side * shift * 0.29,
        z = pivot.z - shift
      const floor = height(x, -z) + 0.058
      const y = flying
        ? Math.max(floor, pivot.y + flight * (0.62 + force) - 4.905 * flight * flight)
        : pivot.y
      const spin = flying ? Math.min(flight, 0.72) * 4 : 0
      const turn = yaw + b.side * (spin + force * (event?.broken ? 0.69 * t : 0.65 * recoil))
      const sag = flying
        ? load + Math.sin(spin) * 0.46
        : 0.012 * Math.sin(now * 3.4 + b.id) +
          load +
          0.27 * force * (1 - Math.exp(-age * 9)) -
          0.11 * force * recoil
      const groundPitch = Math.atan2(
        height(x + Math.cos(turn) * reach * 0.75, -z + Math.sin(turn) * reach * 0.75) - floor + 0.1,
        reach * 0.75,
      )
      const blend = flying ? clamp(1 - (y - floor) * 3) : 0
      node.rotation.set(0, turn, sag + (groundPitch - sag) * blend, 'YXZ')
      const local = pivot.set(-0.19 * node.scale.x, 0, 0).applyQuaternion(node.quaternion)
      node.position.set(x, y, z).add(local)
      put(meshes[1])
      if (!event || age < 0.115) {
        node.scale.y = event ? clamp(1 - age / 0.115) : 1
        put(meshes[2])
      }
    }
    for (const mesh of meshes) {
      mesh.visible = mesh.count > 0
      if (mesh.visible) mesh.instanceMatrix.needsUpdate = true
    }
  }
}
