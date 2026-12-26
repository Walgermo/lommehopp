import { surface } from './contact.js'
import * as T from 'three/webgpu'
import { clumpMaterial, snowClump } from './snow-clump.js'
// Larger crumbs share the emitter with the spray, but have a separate
// ballistic phase, an inelastic bounce and a damped roll on the actual bed.
export function granules(scene, terrain, quality) {
  const capacity = 96,
    events = [],
    chunks = [],
    tmp = new T.Object3D()
  const mesh = new T.InstancedMesh(
    snowClump(),
    clumpMaterial(),
    capacity,
  )
  mesh.receiveShadow = true
  mesh.frustumCulled = false
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  scene.add(mesh)
  let next = 0
  function emit(x, y, z, vx, vy, vz, t, size, seed, n) {
    if (size < 0.036 || size >= 0.14 || seed > 0.15) return
    const normalSpeed = Math.max(0, vx * n[0] + vy * n[1] + vz * n[2])
    const hit = (normalSpeed + Math.sqrt(normalSpeed ** 2 + 0.78)) / 9.81
    events[next] = { x, y, z, vx, vy, vz, t, size, seed, hit, normalSpeed }
    next = (next + 1) % capacity
  }
  // Rock fragments start high above the bed. Integrate them against the
  // source ellipsoid and actual slope instead of assuming a flat landing.
  function shed(x, y, z, vx, vy, vz, t, r, hit) {
    if (chunks.length >= 48) return
    chunks.push({
      p: new T.Vector3(x, y, z),
      v: new T.Vector3(vx, vy, vz),
      r,
      t,
      hit,
      base: terrain.height(hit[0], hit[1]),
      steps: 0,
      stopped: false,
    })
  }
  const n = new T.Vector3()
  function advance(c, age) {
    const { p, v, r, hit, base } = c
    while (!c.stopped && c.steps < Math.floor(age * 120)) {
      c.steps++
      v.y -= 9.81 / 120
      v.multiplyScalar(0.996)
      p.addScaledVector(v, 1 / 120)
      const contact = surface(hit, base, p.x, p.y, p.z, r * 0.7)
      if (contact) {
        n.set(contact.nx, contact.ny, contact.nz)
        p.addScaledVector(n, contact.depth)
        v.addScaledVector(n, -1.18 * Math.min(0, v.dot(n))).multiplyScalar(0.91)
      }
      const ground = terrain.height(p.x, -p.z)
      if (p.y < ground + r * 0.48) {
        const [dx, ds] = terrain.slope(p.x, -p.z)
        n.set(-dx, 1, ds).normalize()
        p.y = ground + r * 0.48
        v.addScaledVector(n, -1.13 * Math.min(0, v.dot(n))).multiplyScalar(0.66)
        if (v.lengthSq() < 0.035) c.stopped = true
      }
      if (c.steps > 480) c.stopped = true
    }
  }
  function draw(clock) {
    mesh.count = 0
    for (const c of chunks) {
      if (clock < c.t) continue
      advance(c, clock - c.t)
      tmp.position.copy(c.p)
      tmp.rotation.set(c.r * 50, c.steps * 0.049, c.steps * 0.076)
      tmp.scale.set(c.r, c.r * 0.68, c.r * 0.85)
      tmp.updateMatrix()
      mesh.setMatrixAt(mesh.count++, tmp.matrix)
    }
    for (const e of events) {
      if (!quality.value || mesh.count === capacity) break
      const age = clock - e.t
      if (age < 0 || age > 1.47 || (quality.value === 1 && e.seed > 0.082)) continue
      const roll = Math.max(0, age - e.hit)
      const travel = age - roll + 0.075 * (1 - Math.exp(-5 * roll))
      const x = e.x + travel * e.vx,
        z = e.z + travel * e.vz
      const ground = terrain.height(x, -z)
      const r = e.size * (0.89 + e.seed) * (1 - T.MathUtils.smoothstep(age, 1.02, 1.47))
      const y =
        roll > 0
          ? ground + Math.max(0, 0.24 * roll * e.normalSpeed - 4.905 * roll * roll)
          : e.y + age * (e.vy - 4.905 * age)
      tmp.position.set(x, Math.max(ground, y) + r * 0.59, z)
      tmp.rotation.set(travel * e.vz * 2, age * 5 + e.seed * 82, -travel * e.vx * 2)
      tmp.scale.set(r * 0.86, r * 0.69, r)
      tmp.updateMatrix()
      mesh.setMatrixAt(mesh.count++, tmp.matrix)
    }
    mesh.castShadow = quality.value === 2
    // Three can upload the matrix buffer even for a zero-instance draw.
    mesh.visible = mesh.count > 0
    if (mesh.visible) mesh.instanceMatrix.needsUpdate = true
  }
  return {
    emit,
    shed,
    draw,
    reset() {
      events.length = chunks.length = next = 0
    },
  }
}
