import * as T from 'three/webgpu'
import {
  Fn,
  If,
  Loop,
  Break,
  Continue,
  Return,
  attribute,
  dot,
  instanceIndex,
  instancedArray,
  mat3,
  max,
  min,
  normalLocal,
  positionLocal,
  uint,
  uniform,
  vec3,
  vec4,
} from 'three/tsl'
import { BODY_HEIGHT, SKI_HALF_WIDTH } from './scale.js'
import { OBJECTS } from './layout.js'
import { extreme } from './profile.js'
import { HZ } from './physics.js'

const { sin, cos } = Math
const params = new URLSearchParams(globalThis.location?.search)
// Only the profiling harness can override the preset chip count.
const custom = params.get('debug') === '1' && params.has('debris')
const stress = extreme || custom
const density = custom
  ? T.MathUtils.clamp(Math.round(Number(params.get('debris')) || 0), 0, 4800)
  : extreme
    ? 4800
    : 1800

// A chipped, rounded shard with a curved glazed face. Thin slivers pick up
// the light along the fractured edge as they tumble and settle flat.
function shard(large) {
  // Spend the stress preset’s tessellation budget on the large shards.
  // The three fine lanes produce millimetre-sized grit and account for
  // 1.2 million instances at peak density.
  const geo = stress
    ? new T.SphereGeometry(0.5, large ? 14 : 7, large ? 8 : 4)
    : new T.SphereGeometry(0.5, large ? 10 : 5, large ? 5 : 3)
  const p = geo.attributes.position
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i),
      z = p.getZ(i)
    const edge = 1 + 0.09 * sin(41 * x + 8 * z) + 0.05 * cos(25 * z)
    p.setXYZ(i, x * edge, y * (1 + 0.24 * cos(27 * x)) + x * x * 0.45, z * edge * (0.86 - 0.65 * x))
  }
  geo.computeVertexNormals()
  return geo
}

// Only scored objects need CPU bodies. Upload one description per impact
// and a compact list of pages. Each page has 64 large and 192 fine chips.
// Each lane takes the newest visible candidate in its column, so a roomful
// of off-camera impacts cannot evict the whole cloud. No atomic races,
// readback or accumulated simulation state when scrubbing a film.
const pageSize = 256
const pages = Math.ceil((stress ? Math.min(1600000, density * 340) : 148000) / pageSize)
const fields = 7
export function fracture({ scene, camera, renderer, rider }, material, samples, tints) {
  if (!pages) return null
  const seeds = instancedArray(samples.length * 2, 'vec4').toReadOnly()
  samples.forEach((b, i) => {
    const q = ((i % 4) + b.q) * 0.25
    seeds.value.setXYZW(2 * i, b.x, b.z, b.p * 0.065, b.a)
    seeds.value.setXYZW(2 * i + 1, 1 + 5 * b.h, 0.3 + 4 * b.r, 0.0022 + 0.011 * q ** 4, 14 + 12 * q)
  })
  const impacts = instancedArray(OBJECTS.length * fields, 'vec4').toReadOnly()
  const maxPages = OBJECTS.length * Math.ceil((density * 2.02 * 1.25) / pageSize)
  const list = instancedArray(maxPages, 'uint').toReadOnly()
  const count = uniform(0, 'uint')
  const vp = uniform(new T.Matrix4())
  const eye = uniform(camera.position)
  const ray = uniform(new T.Vector3())

  function pool(large) {
    const width = large ? 64 : 192
    const geometry = new T.InstancedBufferGeometry().copy(shard(large))
    const mat = material(false)
    const mesh = new T.Mesh(geometry, mat)
    mesh.name = large ? 'Hytta shards' : 'Hytta crumbs and grit'
    mesh.frustumCulled = mesh.visible = false
    scene.add(mesh)
    // Three axis vectors with the origin packed into their w components.
    const outputs = ['chipX', 'chipY', 'chipZ', 'pigment'].map((name) => {
      const buffer = instancedArray(width * pages, 'vec4')
      geometry.setAttribute(name, buffer.value)
      return buffer
    })
    mat.positionNode = Fn(() => {
      const [x, y, z] = ['chipX', 'chipY', 'chipZ'].map((name) => attribute(name, 'vec4'))
      const basis = mat3(x.xyz, y.xyz, z.xyz)
      const inverseScale = vec3(dot(x.xyz, x.xyz), dot(y.xyz, y.xyz), dot(z.xyz, z.xyz)).max(1e-12)
      normalLocal.assign(basis.mul(normalLocal.div(inverseScale)))
      return basis.mul(positionLocal).add(vec3(x.w, y.w, z.w))
    })()
    const kernel = Fn(() => {
      const slot = instanceIndex.div(uint(width))
      const local = instanceIndex.mod(uint(width))
      const offset = large ? local.mul(uint(4)).add(uint(3)) : local.add(local.div(uint(3)))
      const [axisX, axisY, axisZ, colour] = outputs.map((buffer) => buffer.element(instanceIndex))
      const page = slot.toVar()
      Loop(
        {
          start: 0,
          end: Math.ceil(maxPages / pages),
          type: 'int',
          condition: '<',
        },
        () => {
          If(page.greaterThanEqual(count), () => {
            Break()
          })
          const packed = list.element(page).toVar()
          page.addAssign(uint(pages))
          const id = packed.div(uint(65536)).mul(uint(fields))
          const index = packed.add(offset).mod(uint(samples.length)).mul(uint(2))
          const b = seeds.element(index)
          const speed = seeds.element(index.add(uint(1)))
          const origin = impacts.element(id)
          const t = origin.w.sub(b.z)
          If(t.lessThan(0), () => {
            Continue()
          })
          const launch = impacts.element(id.add(uint(1)))
          const vy = speed.y.add(launch.y)
          const hit = vy.mul(vy).add(origin.y.mul(26)).sqrt()
          const bounce = max(0, t.sub(hit.add(vy).div(13)))
          const travel = t.sub(bounce.mul(0.55)).sub(max(0, bounce.sub(hit.mul(0.055))).mul(0.45))
          const drift = b.xy.mul(speed.x).add(launch.xz).mul(travel)
          const x = origin.x.add(b.x.mul(launch.w).mul(0.29)).add(drift.x)
          const s = origin.z.add(b.y.mul(launch.w).mul(0.24)).add(drift.y)
          const y = bounce
            .greaterThan(0)
            .select(
              max(0, bounce.mul(hit.mul(0.355).sub(bounce.mul(6.5)))),
              origin.y.add(t.mul(vy.sub(t.mul(6.5)))),
            )
          const center = vec3(
            x.sub(x.sub(x.clamp(-9.7, 9.7)).mul(1.47)),
            y,
            s.sub(s.sub(s.clamp(18.12, 49.6)).mul(1.47)).negate(),
          ).toVar()
          const clip = vp.mul(vec4(center, 1))
          If(
            clip.xy.abs().greaterThan(clip.w).any().or(clip.z.lessThan(0)).or(clip.z.greaterThan(clip.w)),
            () => {
              Continue()
            },
          )
          // Same tapered clearance around the camera-to-ski ray as the
          // large splinters. Reject here instead of writing fragment depth.
          const delta = center.sub(eye)
          const k = dot(delta, ray).div(max(0.001, dot(ray, ray)))
          const off = delta.sub(ray.mul(k))
          const gap = vec3(off.x, max(0, off.y.abs().sub(k.mul(BODY_HEIGHT * 0.47))), off.z).length()
          const clear = k
            .sub(0.1)
            .mul(4)
            .saturate()
            .mul(max(gap.sub(k.mul(1.6 * SKI_HALF_WIDTH)).mul(22), k.sub(0.97).mul(15)).saturate())
          const shape = impacts.element(id.add(uint(2)))
          const size = speed.z.mul(shape.w).mul(clear)
          If(size.lessThan(0.002), () => {
            Continue()
          })
          const spin = b.w.add(travel.mul(speed.w))
          const roll = spin.mul(min(1, y.mul(40)))
          const a = spin.cos(),
            l = spin.sin(),
            c = roll.cos(),
            d = roll.sin()
          const dims = shape.xyz.mul(size)
          axisX.assign(vec4(vec3(a, 0, l.negate()).mul(dims.x), center.x))
          axisY.assign(vec4(vec3(l.mul(d), c, a.mul(d)).mul(dims.y), center.y.add(dims.y.mul(0.55))))
          axisZ.assign(vec4(vec3(l.mul(c), d.negate(), a.mul(c)).mul(dims.z), center.z))
          colour.assign(impacts.element(id.add(uint(3)).add(local.mod(uint(4)))))
          Return()
        },
      )
      axisX.assign(vec4(0))
      axisY.assign(vec4(0))
      axisZ.assign(vec4(0))
    })().computeKernel([64])
    return (n) => {
      mesh.visible = n > 0
      geometry.instanceCount = Math.min(n, pages) * width
      if (n) renderer.compute(kernel, geometry.instanceCount)
    }
  }
  const coarse = pool(true),
    fine = pool(false)
  return (run) => {
    let n = 0,
      rows = 0
    for (let j = run.events.length - 1; j >= 0; j--) {
      const e = run.events[j]
      const age = (run.tick - e.tick) / HZ
      if (age > 2.8) break
      if (age < 0 || e.s < 18) continue
      const o = OBJECTS[e.id]
      const brittle = o.material === 'glass' || o.material === 'ceramic'
      const timber = o.material === 'wood'
      const crumb = o.material === 'food'
      if (!(timber || crumb || brittle || o.kind === 'chandelier')) continue
      const size = Math.min(1, Math.max(o.w, o.d))
      const colors = tints[o.kind] ?? tints[o.material]
      const amount = density * (0.47 + size * 1.55) * (e.charged ? 1.25 : 1)
      const row = rows * fields
      impacts.value.setXYZW(row, e.x, e.y, e.s, age)
      impacts.value.setXYZW(row + 1, e.vx * 0.54, e.vy * 0.22, e.v * 0.55, size)
      impacts.value.setXYZW(
        row + 2,
        timber ? 2.3 : 1,
        crumb ? 0.68 : timber ? 0.23 : 0.14,
        timber ? 0.26 : 0.76,
        (1 + size * 0.7) * Math.min(1, (2.8 - age) * 2),
      )
      for (let i = 0; i < 4; i++) {
        const col = colors[i % colors.length]
        impacts.value.setXYZW(row + 3 + i, col.r, col.g, col.b, brittle ? 0.94 : 0.12)
      }
      for (let i = 0; i < amount; i += pageSize)
        list.value.setX(n++, rows * 65536 + ((e.id * 92 + i) % samples.length))
      rows++
    }
    if (n) {
      vp.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
      ray.value.subVectors(rider.position, camera.position)
      count.value = n
      impacts.value.needsUpdate = list.value.needsUpdate = true
    }
    coarse(n)
    fine(n)
  }
}
