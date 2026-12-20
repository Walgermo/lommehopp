import * as T from 'three/webgpu'
import {
  Fn,
  attribute,
  cameraPosition,
  cross,
  dot,
  float,
  max as tMax,
  mix,
  positionGeometry,
  positionWorld,
  smoothstep,
  varying,
  vec3,
  vec4,
} from 'three/tsl'
import { OBJECTS } from './layout.js'

const { abs, max, min, sqrt } = Math
const sat = (value) => max(0, min(1, value))

// The optical path through a drop controls its colour. Thin torn edges let
// the warm light through, but the middle of a spoonful of gravy stays dark.
const soda = new T.Color(0xe31727)
const coffee = new T.Color(0x923707)
const gravy = new T.Color(0xa95716)
const froth = new T.Color(0xffcab0)
const recipes = {
  julebrus: [soda, 1.06],
  julglass: [soda, 0.87],
  saus: [gravy, 1.28],
  ribbe: [gravy, 0.8],
  julplate: [gravy, 0.43],
  kaffe: [coffee, 0.69],
  thermos: [coffee, 1],
  cupstack: [coffee, 0.67],
  kettle: [coffee, 1.1],
}

// Approximate the blue window bank and the amber pendants in cabin space.
// These tiny curved surfaces don't need an extra screen refraction pass.
function coat(mat, surface, pigment) {
  mat.fragmentNode = Fn(() => {
    const normal = surface.div(tMax(0.00001, surface.length()))
    const eye = cameraPosition.sub(positionWorld)
    const view = eye.div(tMax(0.00001, eye.length()))
    const facing = dot(view, normal).abs().saturate()
    const reflected = view.negate().reflect(normal)
    const fresnel = facing.oneMinus().pow(5).mul(0.96).add(0.04)
    const attenuation = facing.mul(pigment.w).negate().exp()
    const light = normal.y.mul(0.35).add(0.69)
    const body = pigment.rgb.mul(attenuation.mul(0.87).add(0.13)).mul(light)
    const window = smoothstep(0.52, 0.77, reflected.x.abs()).mul(
      smoothstep(0.09, 0.12, reflected.y.sub(0.24).abs()).oneMinus(),
    )
    const lamp = smoothstep(0.975, 0.999, dot(reflected, vec3(-0.38, 0.88, 0.28)))
    const rim = vec3(0.65, 0.82, 1).mul(window.mul(2.1).add(0.17))
    const shine = vec3(1, 0.68, 0.32).mul(lamp.mul(4.2))
    return vec4(mix(body, rim, fresnel).add(shine).add(rim.mul(0.052)), 1)
  })()
}

// Reuse the same ring topology for both heads of a stretched stream and
// droplets after pinch-off. The cross section flattens into a thin sheet
// toward the neck and rounds out again at the two capillary rims.
function airborne(scene, capacity, buffer, batch) {
  const start = buffer(capacity),
    extent = buffer(capacity),
    ink = buffer(capacity)
  const g = new T.InstancedBufferGeometry().copy(new T.SphereGeometry(1, 8, 12))
  g.setAttribute('pour', start)
  g.setAttribute('jet', extent)
  g.setAttribute('liquidColor', ink)
  const mat = new T.NodeMaterial()
  const surface = varying(vec3(), 'liquidSurface')
  mat.positionNode = Fn(() => {
    const p = positionGeometry
    const origin = attribute('pour', 'vec4')
    const jet = attribute('jet', 'vec4')
    const u = p.y.mul(0.5).add(0.5)
    const bend = jet.w.mul(4)
    const tangent = jet.xyz.sub(vec3(0, p.y.mul(bend), 0))
    const axis = tangent.div(tMax(0.00001, tangent.length()))
    const side = cross(vec3(0, 1, 0), axis)
    const across = side.div(tMax(0.00001, side.length()))
    const up = cross(across, axis)
    const neck = smoothstep(0, 0.035, jet.w)
    const ripple = p.y.mul(9).add(origin.x.mul(19)).sin()
    const pinch = p.y.mul(p.y).mul(1.52).add(ripple.mul(0.38)).add(0.59)
    const radius = origin.w.mul(mix(float(1), pinch, neck))
    const width = p.y.mul(p.y).oneMinus().mul(neck).mul(1.15).add(1)
    const radial = across.mul(p.x.mul(width)).add(up.mul(p.z.div(width)))
    const slope = p.y.mul(origin.w).mul(2).div(tMax(0.00001, tangent.length()))
    surface.assign(
      across
        .mul(p.x.div(width))
        .add(up.mul(p.z.mul(width)))
        .add(axis.mul(slope)),
    )
    const arc = u.mul(u.oneMinus()).mul(bend)
    const wobble = ripple.mul(neck).mul(origin.w).mul(0.53)
    return origin.xyz
      .add(jet.xyz.mul(u))
      .add(vec3(0, arc, 0))
      .add(across.mul(wobble))
      .add(radial.mul(radius))
  })()
  coat(mat, surface, attribute('liquidColor', 'vec4'))
  return {
    ...batch(scene, 'Hytta liquid', g, mat, [start, extent, ink]),
    draw(x, y, s, dx, dy, ds, r, bend, color) {
      if (g.instanceCount >= capacity || r < 0.0007) return
      const i = g.instanceCount++
      start.setXYZW(i, x, y, -s, r)
      extent.setXYZW(i, dx, dy, -ds, bend)
      ink.setXYZW(i, color.r, color.g, color.b, color === froth ? 0.14 : color === gravy ? 1.35 : 2.35)
    },
  }
}

// Flatten the landing bead into a lobed footprint aligned with its horizontal
// momentum. Its raised edge catches the light even at the toy's eye level.
function films(scene, capacity, buffer, batch) {
  const center = buffer(capacity),
    spread = buffer(capacity),
    ink = buffer(capacity)
  const g = new T.InstancedBufferGeometry().copy(new T.SphereGeometry(1, 12, 4))
  g.setAttribute('filmCenter', center)
  g.setAttribute('filmSpread', spread)
  g.setAttribute('wetTint', ink)
  const mat = new T.NodeMaterial()
  const surface = varying(vec3(), 'filmNormal')
  mat.positionNode = Fn(() => {
    const p = positionGeometry
    const pos = attribute('filmCenter', 'vec4')
    const flow = attribute('filmSpread', 'vec4')
    const edge = p.x.mul(7).add(pos.z).sin().mul(p.z.mul(5).cos()).mul(0.3).add(1)
    const tail = p.x.mul(1.6).add(0.5)
    const plane = vec3(tail.mul(flow.x).sub(p.z.mul(flow.y)), 0, tail.mul(flow.y).add(p.z.mul(flow.x)))
    const slope = p.y.abs().oneMinus().mul(1.25).add(flow.w)
    surface.assign(plane.mul(slope).add(vec3(0, 1, 0)))
    return pos.xyz.add(plane.mul(edge).mul(pos.w)).add(vec3(0, p.y.mul(flow.z), 0))
  })()
  coat(mat, surface, attribute('wetTint', 'vec4'))
  return {
    ...batch(scene, 'Hytta splashes', g, mat, [center, spread, ink]),
    draw(x, s, age, vx, v, r, color) {
      if (g.instanceCount >= capacity || r < 0.003) return
      const i = g.instanceCount++
      const speed = sqrt(vx * vx + v * v)
      const inv = 1 / max(0.001, speed)
      const pulse = sat(age * (color === gravy ? 8 : 19))
      const radius = r * (1 + pulse * (color === gravy ? 2.3 : 3.7))
      const height = max(0.0041, r * (1 - pulse * 0.73))
      center.setXYZW(i, x, 0.0008, -s, radius)
      spread.setXYZW(i, vx * inv, -v * inv, height, (1 - pulse) * 0.62)
      ink.setXYZW(i, color.r, color.g, color.b, color === gravy ? 1.55 : 2.6)
    },
  }
}

export function spills({ scene, lens, cap, reduced, random, clear, buffer, batch }) {
  const air = airborne(scene, cap(238), buffer, batch)
  const wet = films(scene, cap(128), buffer, batch)
  function pour(e, t) {
    const vessel = OBJECTS[e.id]
    const recipe = recipes[vessel.kind]
    if (!recipe) return
    const color = recipe[0],
      scale = recipe[1]
    const fizzy = color === soda,
      thick = color === gravy
    const seed = random[(e.id * 7) & 511]
    const lift = (reduced ? 0.5 : 1) * (0.86 + seed.h * 0.26)
    const y0 = vessel.y + vessel.h * (vessel.kind === 'ribbe' ? 0.22 : 0.82)
    const vx = e.vx * 0.5
    const v = e.v * 0.58
    const sign = (fizzy ? e.x : e.vx) > 0 ? 1 : -1
    const speed = lift * (fizzy ? 4.05 : thick ? 2.55 : 3.35)
    const spread = sign * (1.8 + seed.q)
    const life = thick ? 0.34 : fizzy ? 0.2 : 0.27

    // As the impact stretches the liquid, thin the neck and release a
    // train of smaller droplets at different phases of the same arc.
    if (t < life) {
      for (let j = 0; j < (fizzy || reduced ? 1 : 2); j++) {
        const stretch = sat((t / life) * (j ? 1.42 : 1))
        const up = speed * (j ? 0.72 : 1)
        const side = spread * (j ? -0.8 : 1)
        const x = e.x + vx * t,
          y = y0 + t * (up * 0.46 - 6.5 * t),
          s = e.s + v * t
        const width = clear(x + side * t * 0.5, y + up * t * 0.4, s)
        const radius =
          ((j ? 0.013 : 0.022) * scale * width * sat((1 - stretch) * 3.5)) / sqrt(1 + stretch * 5)
        const length = side * (t + 0.004)
        const rise = up * t * 0.54
        const arc = up * t * 0.22
        air.draw(x, y, s, length, rise, t * 0.65, radius, arc, color)
        // A thin lip curls off the lower edge of the stream and pulls a
        // thicker bead away at the tip, travelling on the same parabola.
        if (!reduced && radius > 0.003 && t > 0.012) {
          const split = radius * sat(t * 26)
          air.draw(x, y, s, length * 0.92, rise, t * (0.65 - seed.p * 0.7), split * 0.56, arc * 0.78, color)
          const bulb = split * 1.24
          air.draw(
            x + length - bulb * sign,
            y + rise,
            s + t * 0.65,
            2 * bulb * sign,
            -bulb * 0.7,
            0,
            bulb,
            0,
            color,
          )
        }
      }
    }
    const count = cap(fizzy ? 15 : scale < 0.5 ? 7 : 22)
    for (let i = 0; i < count; i++) {
      const b = random[(e.id * 59 + i) & 511]
      // Follow the fast leading rim with one large bead. The smaller
      // satellites tear off later from the contracting sheet.
      const lag = i ? b.h * life * 0.65 : 0
      const age = t - lag
      if (age < 0) continue
      const main = fizzy || i % 3
      const up = i ? speed * ((main ? 0.95 : 0.64) + 0.24 * b.z) : speed
      const sx = i ? vx + spread * (main ? 1 : -0.8) + b.x * 1.03 : vx + spread
      const sz = v + 0.65 + (i ? (b.p - 0.5) * (thick ? 1.35 : 2.55) : 0)
      const base = y0 + lag * (up * 0.46 - lag * 6.5)
      const hit = (up + sqrt(up * up + 26 * base)) / 13
      const travel = min(age, hit)
      const x = e.x + vx * lag + sx * travel
      const s = e.s + v * lag + sz * travel
      if (abs(x) > 9.9 || s > 49.9 || s < 18.1) continue
      const r = scale * (i ? 0.0016 + b.q * b.q * (thick ? 0.008 : 0.0063) : thick ? 0.012 : 0.0095)
      const dx = x - lens.x,
        dz = s + lens.z
      if (dx * dx + dz * dz > r * r * 1200000) continue
      if (age < hit) {
        const y = base + age * (up - 6.5 * age)
        const size = r * clear(x, y, s)
        const dy = up - 13 * age
        const speed2 = sx * sx + dy * dy + sz * sz
        const drift = (size * (1.75 + sat(speed2 * 0.02))) / sqrt(max(0.0001, speed2))
        const foam = fizzy && i % 5 === 1 && b.q < 0.82
        air.draw(
          x - sx * drift * 0.5,
          y - dy * drift * 0.5,
          s - sz * drift * 0.5,
          sx * drift,
          dy * drift,
          sz * drift,
          size,
          0,
          foam ? froth : color,
        )
      } else {
        const contact = age - hit
        wet.draw(x, s, contact, sx, sz, r * sat((1.51 - t) * 3), color)
        if (!reduced && !thick && contact < 0.13 && r > 0.004) {
          const height = contact * (0.86 - 6.5 * contact)
          air.draw(x + sx * contact * 0.18, height, s + sz * contact * 0.18, 0.001, r, 0, r * 0.46, 0, color)
        }
      }
    }
  }
  return { air, wet, pour }
}
