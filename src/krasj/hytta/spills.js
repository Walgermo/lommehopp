import * as T from 'three/webgpu'
import { Fn, attribute, positionGeometry, smoothstep, varying, vec3 } from 'three/tsl'
import { airborne, liquidCoat } from '../../gpu/liquid.js'
import { extreme, metal } from './profile.js'
import { batch, buffer } from '../../gpu/particle-batch.js'
import { BAY_LENGTH, OBJECTS, TABLE } from './layout.js'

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

// Flatten the landing bead into a lobed footprint aligned with its horizontal
// momentum. Its raised edge catches the light even at the toy's eye level.
function films(scene, capacity, detailed) {
  const center = buffer(capacity),
    spread = buffer(capacity),
    ink = buffer(capacity)
  const shape = detailed
    ? new T.SphereGeometry(1, 24, 10, 0, Math.PI * 2, 0, Math.PI * 0.625)
    : new T.SphereGeometry(1, 12, 4)
  const g = new T.InstancedBufferGeometry().copy(shape)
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
    if (detailed) {
      // A falling bead pushes a radial ridge up the edge of the film.
      // The raised fingers subside, leaving a rolled, reflective meniscus.
      const lip = smoothstep(0.38, 0.94, p.y.oneMinus())
      const crest = p.x.mul(15).add(pos.x.mul(43)).sin().mul(p.z.mul(13).cos()).mul(0.55).add(0.86)
      const wave = lip.mul(crest).mul(flow.w)
      // Wrap the lip back underneath to close the film against the boards.
      const skirt = smoothstep(-0.38, 0, p.y)
      const height = p.y.mul(0.84).add(lip.mul(0.36).mul(skirt)).mul(flow.z).add(wave.mul(skirt))
      const slope = lip.mul(1.13).sub(wave.mul(56)).add(0.035)
      surface.assign(plane.mul(slope).add(vec3(0, 1, 0)))
      return pos.xyz.add(plane.mul(edge).mul(pos.w.add(wave.mul(0.33)))).add(vec3(0, height, 0))
    }
    const slope = p.y.abs().oneMinus().mul(1.25).add(flow.w)
    surface.assign(plane.mul(slope).add(vec3(0, 1, 0)))
    return pos.xyz.add(plane.mul(edge).mul(pos.w)).add(vec3(0, p.y.mul(flow.z), 0))
  })()
  liquidCoat(mat, surface, attribute('wetTint', 'vec4'), detailed && scene)
  return {
    ...batch(scene, 'Hytta splashes', g, mat, [center, spread, ink]),
    draw(x, y, s, age, vx, v, r, color) {
      if (g.instanceCount >= capacity || r < 0.003) return
      const i = g.instanceCount++
      const speed = sqrt(vx * vx + v * v)
      const inv = 1 / max(0.001, speed)
      const pulse = sat(age * (color === gravy ? 8 : 19))
      const radius = r * (1 + pulse * (color === gravy ? 2.3 : 3.7))
      const height = max(0.0041, r * (1 - pulse * 0.73))
      const kick = detailed
        ? min(1, speed * 0.16) * age * max(0, 1 - 8 * age) * (color === gravy ? 0.27 : 0.79)
        : (1 - pulse) * 0.62
      center.setXYZW(i, x, y + 0.0008, -s, radius)
      spread.setXYZW(i, speed < 0.001 ? 1 : vx * inv, -v * inv, height, kick)
      ink.setXYZW(i, color.r, color.g, color.b, color === gravy ? 1.55 : 2.6)
    },
  }
}

export function spills({ scene, lens, cap, reduced, random, clear }) {
  const detailed = metal && extreme && !reduced
  const air = airborne(scene, cap(238), detailed, 'Hytta liquid')
  const wet = films(scene, cap(128), detailed)
  function pour(e, t, broken) {
    const vessel = OBJECTS[e.id]
    const recipe = recipes[vessel.kind]
    if (!recipe) return
    const color = recipe[0],
      scale = recipe[1]
    const density = color === gravy ? 1.35 : 2.35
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
        air.draw(x, y, s, length, rise, t * 0.65, radius, arc, color, density)
        // A thin lip curls off the lower edge of the stream and pulls a
        // thicker bead away at the tip, travelling on the same parabola.
        if (!reduced && radius > 0.003 && t > 0.012) {
          const split = radius * sat(t * 26)
          air.draw(
            x,
            y,
            s,
            length * 0.92,
            rise,
            t * (0.65 - seed.p * 0.7),
            split * 0.56,
            arc * 0.78,
            color,
            density,
          )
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
            density,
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
      let hit = (up + sqrt(up * up + 26 * base)) / 13
      let floor = 0
      if (detailed && age > up / 13) {
        // Solve the downward crossing of the feast before the floor.
        // Use the current replay state so a collapsed bay cannot hold
        // a floating puddle. Leave room for the footprint at the edge.
        const top = TABLE[0].h
        const disc = up * up + 26 * (base - top)
        if (disc > 0) {
          const touch = (up + sqrt(disc)) / 13
          const landing = e.s + v * lag + sz * touch
          const idx = Math.round((landing - TABLE[0].s) / BAY_LENGTH)
          const bay = TABLE[idx]
          if (
            bay &&
            !broken[bay.id] &&
            abs(landing - bay.s) < BAY_LENGTH / 2 - 0.08 &&
            abs(e.x + vx * lag + sx * touch) < bay.w / 2 - 0.1
          ) {
            hit = touch
            floor = top
          }
        }
      }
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
          foam ? 0.14 : density,
        )
      } else {
        const contact = age - hit
        wet.draw(x, floor, s, contact, sx, sz, r * sat((1.51 - t) * 3), color)
        if (detailed && r > 0.006 && contact < 0.19 && dx * dx + dz * dz < 8) {
          // Pin a few beads to the spreading rim. The fastest satellites
          // detach from it and fall back onto the same surface.
          const inertia = thick ? 0.38 : 1
          for (let j = 0; j < 4; j++) {
            const ray = random[(e.id * 17 + i * 41 + j * 31) & 511]
            const h = contact * ((0.55 + ray.q * 0.66) * inertia - 6.5 * contact)
            const size = r * (0.23 + ray.r * 0.17) * sat((0.19 - contact) * 22)
            const eject = min(contact, 0.12) * (0.36 + ray.h * 0.55)
            air.draw(
              x + eject * ray.x,
              floor + size * 0.43 + max(0, h),
              s + eject * ray.z,
              size * ray.x,
              size * 0.35,
              size * ray.z,
              size,
              0,
              fizzy && j === 0 ? froth : color,
              fizzy && j === 0 ? 0.14 : density,
            )
          }
        }
        if (!reduced && !thick && contact < 0.13 && r > 0.004) {
          const height = contact * (0.86 - 6.5 * contact)
          air.draw(
            x + sx * contact * 0.18,
            floor + height,
            s + sz * contact * 0.18,
            0.001,
            r,
            0,
            r * 0.46,
            0,
            color,
          )
        }
      }
    }
  }
  return { air, wet, pour }
}
