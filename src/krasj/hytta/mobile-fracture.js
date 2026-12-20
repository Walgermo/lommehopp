import * as T from 'three/webgpu'
import { Fn, attribute, float, positionGeometry, vec3, vec4, varying } from 'three/tsl'
import { OBJECTS } from './layout.js'

// An instance is a whole burst. Bake the local velocities and shard faces
// once, then upload just three vec4s per visible impact. Both backends can
// reconstruct a replay at any tick without storage buffers or readbacks.
export function mobileFracture({ scene, silhouette, buffer, batch, random, tints, budget }) {
  const capacity = budget.current.clouds
  const g = new T.InstancedBufferGeometry()
  const center = buffer(capacity),
    motion = buffer(capacity),
    ink = buffer(capacity)
  g.setAttribute('origin', center)
  g.setAttribute('launch', motion)
  g.setAttribute('tint', ink)
  const corners = [],
    drift = [],
    faces = []
  for (let i = 0; i < 128; i++) {
    const b = random[i]
    const size = 0.003 + 0.011 * b.h * b.h
    const base = corners.length / 3
    corners.push(-size, 0, 0, size, 0, 0, size * b.x, 0, size * 0.82, 0, size * 0.4, 0)
    for (let j = 0; j < 4; j++) drift.push(b.x * (0.45 + b.q * 4), 0.5 + 4 * b.r, b.z * (0.45 + b.q * 4), b.p)
    faces.push(
      base,
      base + 1,
      base + 2,
      base + 3,
      base + 1,
      base,
      base + 2,
      base + 3,
      base,
      base + 1,
      base + 3,
      base + 2,
    )
  }
  g.setIndex(faces)
  g.setAttribute('position', new T.Float32BufferAttribute(corners, 3))
  g.setAttribute('drift', new T.Float32BufferAttribute(drift, 4))
  const mat = new T.NodeMaterial()
  const colour = varying(vec3())
  mat.positionNode = Fn(() => {
    const o = attribute('origin', 'vec4')
    const v = attribute('launch', 'vec4')
    const c = attribute('tint', 'vec4')
    const d = attribute('drift', 'vec4')
    const t = o.w.sub(d.w.mul(0.046)).max(0).toVar()
    const speed = d.xyz.add(v.xyz)
    const hit = speed.y.mul(speed.y).add(o.y.mul(26)).sqrt()
    const after = t.sub(hit.add(speed.y).div(13)).max(0)
    const travel = t.sub(after.mul(0.74))
    const y = after
      .greaterThan(0)
      .select(after.mul(hit.mul(0.36).sub(after.mul(6.5))).max(0), o.y.add(t.mul(speed.y.sub(t.mul(6.5)))))
    const spin = t.mul(d.w.mul(18).add(11)).add(v.w).add(d.w.mul(6.28))
    const a = spin.cos(),
      b = spin.sin()
    const p = positionGeometry.mul(float(1.51).sub(o.w).mul(3).saturate())
    const offset = vec3(p.x.mul(a).sub(p.y.mul(b)), p.y.mul(a).add(p.x.mul(b)), p.z)
    colour.assign(c.rgb.mul(b.mul(0.33).add(0.71)).add(a.mul(a).mul(a).mul(a).mul(c.w)))
    return vec3(o.x.add(speed.x.mul(travel)), y.add(0.004), o.z.add(speed.z.mul(travel))).add(offset)
  })()
  mat.fragmentNode = Fn(() => vec4(colour, 1))()
  mat.depthNode = silhouette.depthNode
  const pool = batch(scene, 'Hytta · mobile fragments', g, mat, [center, motion, ink])
  function emit(e, age) {
    const i = g.instanceCount
    if (i >= budget.current.clouds) return
    const o = OBJECTS[e.id]
    const glass = o.material === 'glass' || o.material === 'ceramic'
    if (!glass && o.material !== 'food' && o.material !== 'wood' && !e.charged) return
    const c = (tints[o.kind] ?? tints[o.material] ?? tints.wood)[e.id % 4]
    center.setXYZW(i, e.x, e.y, -e.s, age)
    motion.setXYZW(i, 0.45 * e.vx, 0.22 * e.vy, -0.5 * e.v, random[e.id % random.length].a)
    ink.setXYZW(i, c.r, c.g, c.b, glass ? 0.6 : 0.05)
    g.instanceCount++
  }
  return { ...pool, emit, available: () => g.instanceCount < budget.current.clouds }
}
