import * as T from 'three/webgpu'
import {
  Fn,
  If,
  float,
  vec3,
  vec4,
  uniform,
  attribute,
  varying,
  modelViewMatrix,
  mix,
  abs,
  sin,
  max,
  min,
  clamp,
  smoothstep,
  pow,
  length,
  select,
} from 'three/tsl'
import { billboardGeometry, billboardVertex, particleCenter, particleUV } from '../gpu/billboards.js'
import { roofLine } from './bridge.js'
import { rng } from '../alpine.js'
import { edgeWear } from '../edge-wear.js'

// Open-sided timber gallery. The roof follows the grade, the posts
// follow the snow bed, and the clear span is shared with collision.
function gallery(g, course, timber, box) {
  const { angle, eave } = roofLine(g, course.height)
  const length = (g.exit - g.entry + 2.4) / Math.cos(angle)
  const red = 0x9c3020, dark = 0x562d22
  const pitch = .34
  for (const side of [-1, 1]) {
    const x = g.x + side * g.halfWidth
    const roofX = g.x + side * 3.35
    const roofY = eave(g.s) + .98
    timber(dark, roofX, roofY, g.s, 7.17, .3, length, angle, 0, -side * pitch)
    box(0xe4efff, roofX, roofY + .35, g.s, 7.22, .45, length + .15, angle, 0, -side * pitch)
    timber(red, x, eave(g.s) - .21, g.s, .49, .6, length, angle)
    for (let s = g.entry; s <= g.exit; s += 8) {
      const foot = course.height(x, s) - .54
      const top = eave(s)
      timber(red, x, (foot + top) / 2, s, .63, top - foot, .63)
      box(0x303843, x, foot + .88, s, .69, 1.42, .69)
      // Snow catches on the exposed half of the shoe. Keep the inside of
      // the arch clear, with rubbed paint visible from both approaches.
      const wear = edgeWear(Math.round(g.s) + side, (s - g.entry) / 8)
      box(0x1d242e, x, foot + 1.56, s, .73, .11, .73)
      box(0xa97a5e, x + side * .08, foot + 1.35 - wear * .37, s, .24 + wear * .19, .066, .70, 0, 0, side * .14)
      box(0xd0e1f4, x + side * .35, foot + .55, s, .63, .32 + wear * .35, .86, angle, 0, -side * .43)
      timber(dark, x - side * .91, top - 1.12, s, .31, 2.62, .39, 0, 0, side * .82)
      if (side === 1) timber(red, g.x, top - .24, s, 11.8, .45, .45)
      if (s === g.entry || s === g.exit) {
        timber(0xffe8bc, roofX, top + .98, s, 7.18, .28, .56, 0, 0, -side * pitch)
        timber(dark, g.x + side * 1.5, top + .86, s, .23, 3.46, .25, 0, 0, side * 1.04)
      }
    }
  }
  return eave
}

// A loop of Christmas lights tied to each pair of spruces. One billboard
// batch per grove carries both the soft lamp halos and the shed powder.
export function gladeProps(root, course, box, mobile, breakable, timber) {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches
  const random = rng(course.seed + 217)
  const groves = course.glades.map((g) => {
    const eave = g.covered && gallery(g, course, timber, box)
    const vertices = [],
      seeds = []
    function dot(x, y, s, row, kind) {
      vertices.push(x, y, -s)
      seeds.push(row, kind, random(), random())
    }
    for (let row = 0; row < 4; row++) {
      const s = g.entry + 8 * row
      const a = course.height(g.x - g.halfWidth, s),
        b = course.height(g.x + g.halfWidth, s)
      const height = (t) => eave
        ? eave(s) - .53 - 1.5 * t * (1 - t)
        : a + (b - a) * t + 4.3 - 3.8 * t * (1 - t)
      for (let i = 0; i < 12; i++) {
        const u = i / 12,
          v = (i + 1) / 12,
          x = g.x + (v + u - 1) * g.halfWidth
        const rise = height(v) - height(u),
          span = g.halfWidth / 6
        const y = (height(v) + height(u)) / 2
        box(0x143238, x, y, s, Math.hypot(span, rise) + 0.01, 0.044, 0.044, 0, 0, Math.atan2(rise, span))
        box(0x373128, x, y - 0.075, s, 0.09, 0.15, 0.09)
        dot(x, y - 0.2, s, row, !eave && i % 3 === 0 ? 1 : 0)
      }
      for (const dir of [-1, 1]) {
        const x = g.x + dir * g.halfWidth,
          y = dir < 0 ? a : b
        if (row === 0 || row === 3) {
          const offset = y - course.height(x, s + 1.2)
          const part = breakable(x, s + 1.2, .825, 2.72 + offset, 0, 1.04 + offset)
          part(box(0x6d4534, x, y + 1.88, s - 0.6, 0.32, 0.39, 1.2))
          for (const side of [-1, 1]) {
            const piece = side < 0 ? 1 : 2
            part(box(0x008890, x + side * .4125, y + 1.88, s - 1.2, .825, 1.68, .16), piece)
            part(box(0xfff4da, x + side * .26, y + 1.94, s - 1.3, .86, .28, .04, 0, 0, -side * .75), piece)
          }
        }
        if (still) continue
        if (eave) {
          // Let the rider's wake shake powder from the two snowy portals.
          // Reuse the festoon batch and its per-row passage clock.
          if (row === 0 || row === 3) {
            const lip = s + (row === 0 ? -1.2 : 1.2)
            for (let i = 0; i < (mobile ? 13 : 26); i++) {
              const inset = random() * 3.1
              dot(x - dir * inset, eave(lip) + 0.5 + inset * 0.34, lip, row, dir * 2)
            }
          }
          continue
        }
        for (let i = 0; i < (mobile ? 20 : 44); i++)
          dot(x - dir * (1.45 + random() * 1.45), y + 2 + random() * 2.1, s + random() * 2 - 1, row, dir * 2)
      }
    }
    const geo = billboardGeometry({
      particleCenter: new T.InstancedBufferAttribute(new Float32Array(vertices), 3),
      seed: new T.InstancedBufferAttribute(new Float32Array(seeds), 4),
    })
    const ages = [uniform(2), uniform(2), uniform(2), uniform(2)]
    const clock = uniform(0)
    const seedAttr = attribute('seed', 'vec4')
    const tintV = varying(vec4(), 'gladeTint')
    const lampV = varying(float(), 'gladeLamp')
    const material = new T.NodeMaterial()
    material.transparent = true
    material.depthWrite = false
    material.fog = false
    material.vertexNode = Fn(() => {
      const row = seedAttr.x
      const age = float(2).toVar()
      for (let i = 0; i < ages.length; i++) {
        If(row.equal(i), () => {
          age.assign(ages[i])
        })
      }
      const p = particleCenter.toVar()
      const size = float(0).toVar()
      lampV.assign(select(abs(seedAttr.y).lessThan(1.5), float(1), float(0)))
      If(lampV.greaterThan(0.5), () => {
        const wave = float(1).sub(smoothstep(0.02, 0.29, abs(age.add(0.14))))
        const glow = float(0.87).add(float(0.13).mul(sin(clock.mul(3).add(seedAttr.z.mul(6))))).add(float(0.8).mul(wave))
        const base = mix(vec3(1, 0.52, 0.12), vec3(0.08, 0.98, 0.88), seedAttr.y)
        tintV.assign(vec4(mix(base, vec3(1, 0.84, 0.37), wave).mul(glow), 1))
        size.assign(float(1.17).mul(glow))
      }).Else(() => {
        const t = age.add(0.22).sub(seedAttr.w.mul(0.17))
        const opacity = smoothstep(0, 0.07, t).mul(float(1).sub(smoothstep(0.34, 0.76, t)))
        p.x.subAssign(seedAttr.y.mul(t).mul(float(0.5).add(seedAttr.z)))
        p.y.addAssign(t.mul(float(1.8).mul(seedAttr.z).sub(float(6).mul(t))))
        p.z.subAssign(t.mul(float(1).add(float(4).mul(seedAttr.w))))
        tintV.assign(vec4(vec3(0.89, 0.96, 1), opacity.mul(0.82)))
        size.assign(float(0.044).add(seedAttr.z.mul(seedAttr.z).mul(0.19)).mul(opacity))
      })
      const depth = max(0.5, modelViewMatrix.mul(vec4(p, 1)).z.negate())
      const maxSize = select(lampV.greaterThan(0.5), float(116), float(18))
      return billboardVertex(p, clamp(size.mul(500).div(depth), 1, maxSize))
    })()
    material.fragmentNode = Fn(() => {
      const d = length(particleUV().sub(0.5)).mul(2)
      const core = float(1).sub(smoothstep(0.12, 0.26, d))
      const halo = pow(max(0, float(1).sub(d)), 2)
      const flake = float(1).sub(smoothstep(0.25, 1, d))
      const alpha = mix(flake, halo.mul(0.64).add(core.mul(0.8)), lampV)
      const color = tintV.rgb.add(vec3(0.78, 0.56, 0.28).mul(lampV).mul(core))
      return vec4(color, min(1, tintV.a.mul(alpha)))
    })()
    const lights = new T.Mesh(geo, material)
    lights.frustumCulled = false
    root.add(lights)
    return { g, lights, ages, clock }
  })
  return (s, seconds, riders) => {
    for (const { g, lights, ages, clock } of groves) {
      lights.visible = s > g.start - 45 && s < g.exit + 42
      if (!lights.visible) continue
      clock.value = still ? 0 : seconds
      for (const a of ages) a.value = 2
      if (still) continue
      for (const r of riders) {
        if (r.dnf || r.fall || r.v < 8 || Math.abs(r.x - g.x) > 5) continue
        for (let i = 0; i < 4; i++) {
          const elapsed = (r.s - g.entry - 8 * i) / r.v
          if (Math.abs(elapsed) < Math.abs(ages[i].value)) ages[i].value = elapsed
        }
      }
    }
  }
}
