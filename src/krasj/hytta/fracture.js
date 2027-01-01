import * as T from 'three/webgpu'
import {
  Fn,
  If,
  Loop,
  Break,
  Continue,
  Return,
  atomicAdd,
  attribute,
  dot,
  instanceIndex,
  instancedArray,
  mat3,
  max,
  min,
  normalLocal,
  positionLocal,
  storage,
  uint,
  uniform,
  vec3,
  vec4,
} from 'three/tsl'
import { uploadPrefix } from '../../gpu/particle-batch.js'
import { fragmentGeometry } from '../../gpu/fragment-geometry.js'
import { BODY_HEIGHT, SKI_HALF_WIDTH } from './scale.js'
import { OBJECTS } from './layout.js'
import { extreme } from './profile.js'
import { HZ } from './physics.js'

const params = new URLSearchParams(globalThis.location?.search)
// Only the profiling harness can override the preset chip count.
const custom = params.get('debug') === '1' && params.has('debris')
const stress = extreme || custom
const density = custom
  ? T.MathUtils.clamp(Math.round(Number(params.get('debris')) || 0), 0, 4800)
  : extreme
    ? 4800
    : 1800

// Only scored objects need CPU bodies. Upload one description per impact
// and a compact list of pages. Each page has 64 large and 192 fine chips.
// Each lane takes the newest visible candidate in its column, so a roomful
// of off-camera impacts cannot evict the whole cloud. No atomic races,
// readback or accumulated simulation state when scrubbing a film.
const pageSize = 256
const pages = Math.ceil((stress ? Math.min(1600000, density * 340) : 148000) / pageSize)
const fields = 8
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
  const frustum = new T.Frustum()
  const bounds = new T.Box3()

  function pool(large) {
    const width = large ? 64 : 192
    const geometry = new T.InstancedBufferGeometry().copy(fragmentGeometry(large))
    // drawIndexedIndirect reads [indexCount, instanceCount, firstIndex,
    // baseVertex, firstInstance]. Only accepted opaque chips claim a slot.
    const args = new T.IndirectStorageBufferAttribute(new Uint32Array([geometry.index.count, 0, 0, 0, 0]), 1)
    geometry.setIndirect(args)
    const command = storage(args, 'uint', 5).toAtomic()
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
          // Two analytic rebounds. Glass skips along the floor, pastry
          // absorbs the impulse, and timber slides along its grain.
          const response = impacts.element(id.add(uint(7)))
          const vy = speed.y.add(launch.y)
          const hit = vy.mul(vy).add(origin.y.mul(26)).sqrt().toVar()
          const bounce = max(0, t.sub(hit.add(vy).div(13))).toVar()
          const up = hit.mul(response.x)
          const skip = max(0, bounce.sub(up.div(6.5))).toVar()
          const second = up.mul(response.x)
          const travel = t
            .sub(bounce)
            .add(
              bounce
                .sub(skip)
                .add(min(skip, second.div(6.5)).mul(response.y))
                .mul(response.y),
            )
            .toVar()
          const drift = b.xy.mul(speed.x).add(launch.xz).mul(travel)
          const x = origin.x.add(b.x.mul(launch.w).mul(0.29)).add(drift.x)
          const s = origin.z.add(b.y.mul(launch.w).mul(0.24)).add(drift.y)
          const y = bounce
            .greaterThan(0)
            .select(
              max(bounce.mul(up.sub(bounce.mul(6.5))), max(0, skip.mul(second.sub(skip.mul(6.5))))),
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
          If(size.lessThan(0.0005), () => {
            Continue()
          })
          const spin = b.w.add(travel.mul(speed.w).mul(response.z))
          // Settle through the nearest flat pose instead of scaling a
          // many-turn angle down to zero in the final few millimetres.
          const roll = spin
            .mul(0.71)
            .sin()
            .mul(1.72)
            .mul(min(1, y.mul(40)))
          const a = spin.cos(),
            l = spin.sin(),
            c = roll.cos(),
            d = roll.sin()
          const dims = shape.xyz.mul(size).mul(vec3(b.z.mul(6).add(0.81), 1, speed.x.mul(0.11).add(0.62)))
          const output = atomicAdd(command.element(1), uint(1)).toVar()
          const [axisX, axisY, axisZ, colour] = outputs.map((buffer) => buffer.element(output))
          axisX.assign(vec4(vec3(a, 0, l.negate()).mul(dims.x), center.x))
          axisY.assign(vec4(vec3(l.mul(d), c, a.mul(d)).mul(dims.y), center.y.add(dims.y.mul(0.55))))
          axisZ.assign(vec4(vec3(l.mul(c), d.negate(), a.mul(c)).mul(dims.z), center.z))
          colour.assign(impacts.element(id.add(uint(3)).add(local.mod(uint(4)))))
          Return()
        },
      )
    })().computeKernel([width])
    return {
      kernel,
      prepare(active) {
        mesh.visible = active > 0
        geometry.instanceCount = active * width
        // Reset before dispatch, including replay seeks. Never read back.
        if (active) args.needsUpdate = true
      },
    }
  }
  const coarse = pool(true),
    fine = pool(false)
  // Both kernels consume the same pages. One workgroup per page lets
  // Three submit both widths in one compute pass with no CPU fence.
  const kernels = [coarse.kernel, fine.kernel]
  const dispatch = [0, 1, 1]
  return (run) => {
    let n = 0,
      rows = 0
    vp.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    frustum.setFromProjectionMatrix(vp.value, camera.coordinateSystem, camera.reversedDepth)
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
      // Cull the entire fan before dispatch, using the fastest possible
      // seed. Wall reflections and both floor contacts reduce travel.
      const vx = e.vx * 0.54,
        vy = e.vy * 0.22,
        vz = e.v * 0.55
      const apex = vy + 4.3
      const hit = Math.sqrt(apex * apex + 26 * e.y)
      const reach = Math.min(age, (apex + hit) / 13 + hit * 0.05)
      const dx = 0.4 + (6 + Math.abs(vx)) * reach
      const dz = 0.4 + (6 + Math.abs(vz)) * reach
      bounds.min.set(e.x - dx, -0.04, -e.s - dz)
      bounds.max.set(e.x + dx, e.y + (apex * apex) / 26 + 0.04, -e.s + dz)
      if (!frustum.intersectsBox(bounds)) continue
      const size = Math.min(1, Math.max(o.w, o.d))
      const colors = tints[o.kind] ?? tints[o.material]
      const amount = density * (0.47 + size * 1.55) * (e.charged ? 1.25 : 1)
      const row = rows * fields
      impacts.value.setXYZW(row, e.x, e.y, e.s, age)
      impacts.value.setXYZW(row + 1, vx, vy, vz, size)
      // Restitution, retained horizontal speed and angular velocity.
      impacts.value.setXYZW(
        row + 7,
        crumb ? 0.13 : timber ? 0.25 : 0.41,
        crumb ? 0.21 : timber ? 0.51 : 0.56,
        timber ? 0.76 : brittle ? 1.18 : 1,
        0,
      )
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
      ray.value.subVectors(rider.position, camera.position)
      count.value = n
      uploadPrefix(impacts.value, rows * fields)
      uploadPrefix(list.value, n)
    }
    dispatch[0] = Math.min(n, pages)
    coarse.prepare(dispatch[0])
    fine.prepare(dispatch[0])
    if (n) renderer.compute(kernels, dispatch)
  }
}
