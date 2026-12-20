import * as T from 'three/webgpu'
import { normalWorld, positionWorld, smoothstep, texture, uniform, vec2, vec3 } from 'three/tsl'
import { courseField } from './course-field.js'
import { coldAir } from './cold-air.js'
import { courseFlock } from './flock.js'

// A course owns its field, while pooled rider materials may outlive it.
const owners = new WeakMap()
export function courseLighting(
  root,
  {
    sources = [],
    blockers = [],
    height,
    field = courseField(sources, blockers, height),
    mist = [],
    wind,
    birds,
    reduced = { matches: false },
    mobile = false,
    tier = 1,
    evening = false,
    strength = 1,
    tint = 0xffbc71,
  },
) {
  const { pixels, width, height: rows, scale, minX, minS } = field
  const map = new T.DataTexture(pixels, width, rows, T.RGFormat, T.HalfFloatType)
  map.minFilter = map.magFilter = T.LinearFilter
  map.needsUpdate = true
  const origin = uniform(new T.Vector2(minX, minS))
  const datum = uniform(field.datum)
  const uv = vec2(positionWorld.x, positionWorld.z.negate())
    .sub(origin)
    .div(scale)
    .add(0.5)
    .div(vec2(width, rows))
  const sample = texture(map, uv)
  const clearance = positionWorld.y.sub(datum).sub(sample.g)
  const flux = sample.r.mul(smoothstep(1, 4.5, clearance.abs()).oneMinus())
  // Vapour receives the same falloff, but only solid surfaces face the sky.
  const facing = smoothstep(-0.65, 0.8, normalWorld.y).mul(0.84).add(0.16)
  const gain = uniform(1)
  const color = new T.Color(tint)
  const glow = vec3(color.r, color.g, color.b)
    .mul(gain)
    .mul(facing)
    .mul(flux.mul(1.8).div(flux.mul(1.65).add(1)))
  const lamps = sources.filter((p) => Number.isFinite(p[4])).flatMap(([x, s, , , y]) => [x, y, -s])
  const air = coldAir(root, {
    light: { flux, mistTint: color.b > color.r ? vec3(0.34, 0.74, 1) : undefined },
    evening,
    reduced,
    banks: mist,
    wind,
    lamps,
    height,
    spacing: mobile || !tier ? 1.4 : 0.85,
  })
  const flock = birds && courseFlock(root, birds, reduced, evening)
  const saved = new Map()
  function clear(mat) {
    if (!saved.has(mat)) return
    mat.emissiveNode = saved.get(mat)
    mat.needsUpdate = true
    saved.delete(mat)
    owners.delete(mat)
  }
  function apply(mat, factor = 1, base) {
    if (!mat || saved.has(mat)) return
    owners.get(mat)?.(mat)
    const prev = mat.emissiveNode
    saved.set(mat, prev)
    owners.set(mat, clear)
    let bounce = glow.mul(factor)
    if (base) bounce = bounce.mul(base)
    mat.emissiveNode = prev ? prev.add(bounce) : bounce
    mat.needsUpdate = true
  }
  function rider(group) {
    group.traverse(({ material: m }) => {
      if (m?.isMeshStandardNodeMaterial && m.colorNode && !saved.has(m))
        apply(m, 0.85, m.colorNode.mul(0.89).add(0.08))
    })
  }
  function update(time, s, night = evening, x = 0) {
    if (field.move?.(x, s)) {
      origin.value.set(field.minX, field.minS)
      datum.value = field.datum
      map.needsUpdate = true
    }
    gain.value = strength * (night ? 1.15 : 0.62)
    air.update(time, night)
    flock?.update(time, s, night)
  }
  gain.value = strength * (evening ? 1.15 : 0.62)
  function dispose() {
    for (const m of saved.keys()) clear(m)
    air.dispose()
    flock?.dispose()
    map.dispose()
  }
  return { apply, rider, update, dispose, glow, flux, setMist: air.setMist }
}
