import { fracture } from './fracture.js'
import { metal } from './profile.js'
import * as T from 'three/webgpu'
import {
  Fn,
  attribute,
  cameraPosition,
  cameraProjectionMatrix,
  cross,
  dot,
  float,
  max as tMax,
  mix,
  modelViewMatrix,
  normalView,
  positionGeometry,
  positionViewDirection,
  positionWorld,
  smoothstep,
  uv,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { billboardGeometry, particleCenter } from '../../gpu/billboards.js'
import { OBJECTS } from './layout.js'
import { HZ, LIP, ground } from './physics.js'
import { BODY_HEIGHT, SKI_HALF_WIDTH, SKI_TAIL } from './scale.js'

const { abs, sin, cos, max, min, sqrt, PI } = Math
const sat = (t) => min(1, max(0, t))
const colors = (...hex) => hex.map((h) => new T.Color(h))
const tints = {
  wood: colors(0x8d4826, 0xffbc6a, 0xe28643, 0xffdc93),
  ceramic: colors(0xfff7e3, 0x22529b, 0xffffff, 0xd2e3ff),
  metal: colors(0xffb643, 0xf2faff, 0x98adc0, 0xffea99),
  glass: colors(0x86e8ff, 0xdcffff, 0x6799b6, 0xf0ffff),
  fabric: colors(0xde3531, 0x145554, 0xfbcb64, 0xfff4de),
  food: colors(0xffbd3f, 0xf09626, 0xffdc84, 0xbd6025),
  cake: colors(0xc20029, 0xfff7e3, 0xffb458, 0xf45842),
  gaver: colors(0xaa1824, 0x1d593a, 0xffd486, 0xfff8e0),
  pakke: colors(0xaa1824, 0x1d593a, 0xffd486, 0xfff8e0),
  juletre: colors(0x143d28, 0x41733d, 0xd72c25, 0xffce67),
  julplate: colors(0xfff4d7, 0xb00f1e, 0xfffdf1, 0xe9bc5f),
  jullys: colors(0xc71217, 0xfcc858, 0x1f6037, 0xffecb4),
  julebrus: colors(0x9b0014, 0xc90f26, 0xebc55a, 0xfed3ab),
  kule: colors(0x9e0018, 0xf9bc50, 0xb91820, 0xffecad),
  pepperkakehus: colors(0x924419, 0xffebdc, 0xbb652e, 0xb22918),
  kransekake: colors(0xd68335, 0xfff9e9, 0xc09346, 0xe8ad71),
  snowman: colors(0xffffff, 0xe4f4ff, 0xf4faff, 0xceedff),
}
const flour = new T.Color(0xffeacc),
  dust = new T.Color(0xffbe81),
  ice = new T.Color(0xd7efff)
const smoke = new T.Color(0x818ba3)
const spark = new T.Color(0xff9519).multiplyScalar(3.5)
const flash = new T.Color(0xffdb7c).multiplyScalar(2.1)
const glint = new T.Color(0xc6eeff).multiplyScalar(2.2)
const foil = colors(0xffc13f, 0x10dfcb, 0xff3349, 0xffdf67)
const potatoes = colors(0xffdb76, 0xe9b544, 0xffe6a1, 0xf2c257)
const crackling = colors(0x973e11, 0xd66a16, 0xf89325, 0x82360e)
const cabbage = colors(0x780834, 0xac1d5d, 0x740f51, 0xca3264)
const coffee = new T.Color(0x532008)
const gravy = new T.Color(0x783512)
const soda = new T.Color(0xa9001c)
const roasts = OBJECTS.filter((o) => o.kind === 'ribbe')
const targets = OBJECTS.filter((o) => o.kind === 'bell' || o.kind === 'chandelier')

// Rebuild from the most recent contacts each frame. Scrubbing, play speed and
// display refresh never affect births, launch angles or the order of the pools.
function samples(count = 512) {
  let seed = 7861
  const next = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  return Array.from({ length: count }, () => {
    const a = next() * 2 * PI
    return {
      a,
      x: cos(a),
      z: sin(a),
      p: next(),
      q: next(),
      r: next(),
      h: next(),
    }
  })
}

function buffer(n, size = 4) {
  return new T.InstancedBufferAttribute(new Float32Array(n * size), size).setUsage(T.DynamicDrawUsage)
}

function batch(scene, name, geometry, material, attributes) {
  const mesh = new T.Mesh(geometry, material)
  mesh.name = name
  mesh.frustumCulled = mesh.visible = false
  scene.add(mesh)
  return {
    material,
    reset() {
      geometry.instanceCount = 0
    },
    flush() {
      mesh.visible = geometry.instanceCount > 0
      if (mesh.visible) for (const attr of attributes) attr.needsUpdate = true
    },
  }
}

// The gold trim and coloured faces twist together. Each strip samples a
// short section of its own flight path, so the ends lag behind the head.
function ribbonBatch(scene, n) {
  const launch = buffer(n),
    flight = buffer(n),
    ink = buffer(n)
  const g = new T.InstancedBufferGeometry().copy(new T.PlaneGeometry(1, 1, 1, 24))
  g.setAttribute('ribbonLaunch', launch)
  g.setAttribute('ribbonFlight', flight)
  g.setAttribute('ribbonInk', ink)
  const mat = new T.NodeMaterial()
  mat.side = T.DoubleSide
  const sheen = varying(float(), 'foilSheen')
  mat.positionNode = Fn(() => {
    const o = attribute('ribbonLaunch', 'vec4')
    const v = attribute('ribbonFlight', 'vec4')
    const pigment = attribute('ribbonInk', 'vec4')
    const u = uv().y
    const lag = o.w.min(0.33).mul(u.oneMinus())
    const t = o.w.sub(lag)
    const forward = t.div(t.mul(0.78).add(1))
    const curl = lag.mul(32).add(t.mul(8)).add(v.w)
    const flutter = curl.sin().mul(t.min(0.21)).mul(0.42)
    const center = o.xyz.add(vec3(v.x.mul(forward), v.y.sub(t.mul(4.95)).mul(t).add(flutter), v.z.mul(t)))
    const spin = curl.add(o.w.mul(7))
    const across = spin.cos()
    const width = uv().x.sub(0.5).mul(pigment.w).mul(u.mul(0.35).add(0.65))
    sheen.assign(spin.sin().abs())
    return center.add(
      vec3(across.mul(t.mul(9.9).sub(v.y)).mul(0.12), across.mul(v.x.sign()), spin.sin()).mul(width),
    )
  })()
  mat.fragmentNode = Fn(() => {
    const edge = smoothstep(0.39, 0.49, uv().x.sub(0.5).abs())
    const face = mix(attribute('ribbonInk', 'vec4').rgb, vec3(2.5, 1.37, 0.27), edge)
    const glimmer = smoothstep(0.67, 0.89, sheen).mul(smoothstep(0.89, 0.99, sheen).oneMinus())
    return vec4(face.mul(sheen.mul(0.91).add(0.84)).add(vec3(0.86, 0.6, 0.35).mul(glimmer)), 1)
  })()
  return {
    ...batch(scene, 'Hytta foil streamers', g, mat, [launch, flight, ink]),
    draw(o, t, side, b, color, scale) {
      const width = scale * (0.014 + 0.012 * b.p) * sat(t * 11) * sat((1.28 - t) * 4)
      if (width <= 0.002 || g.instanceCount >= n) return
      const i = g.instanceCount++
      launch.setXYZW(i, o.x + side * 0.22, o.y + 0.35, -o.s, t)
      flight.setXYZW(i, side * (2.3 + b.q * 5.6) * scale, (6.6 * b.r - 1.2) * scale, b.z * 1.7, b.a)
      ink.setXYZW(i, color.r, color.g, color.b, width)
    },
  }
}

// Rotate in the image plane. Powder, four-point glints and tapered streaks
// share one transparent draw. Keep puffs off the floor and fade near the lens.
function sprayBatch(scene, n) {
  const center = buffer(n, 3),
    span = buffer(n),
    ink = buffer(n)
  const g = billboardGeometry({ particleCenter: center, span, ink })
  const mat = new T.NodeMaterial()
  mat.transparent = true
  mat.depthWrite = false
  const tint = varying(vec4(), 'sprayTint')
  const style = varying(float(), 'sprayStyle')
  mat.vertexNode = Fn(() => {
    const v = modelViewMatrix.mul(vec4(particleCenter, 1))
    const m = attribute('span', 'vec4')
    const c = attribute('ink', 'vec4')
    const p = positionGeometry.xy.mul(m.xy)
    const offset = vec2(dot(p, vec2(m.z, m.w.negate())), dot(p, m.wz))
    // The chase camera can be half a metre from the ski. Keep ice
    // crystals visible there, but dissolve large clouds before they fill it.
    const fade = tMax(0.08, tMax(m.x, m.y).mul(0.73))
    tint.assign(vec4(c.rgb, c.w.abs().mul(smoothstep(fade, fade.mul(2.4), v.z.negate()))))
    style.assign(c.w.sign())
    return cameraProjectionMatrix.mul(vec4(v.xy.add(offset), v.zw))
  })()
  mat.fragmentNode = Fn(() => {
    const p = uv().mul(2).sub(1)
    const d = tMax(0, float(1).sub(dot(p, p)))
    const star = smoothstep(0.003, 0.062, p.x.mul(p.y).abs()).oneMinus()
    const alpha = mix(d.mul(d), d.mul(star), style.lessThan(0).select(1, 0))
    return vec4(tint.rgb, tint.a.mul(alpha))
  })()
  return {
    ...batch(scene, 'Hytta powder and sparks', g, mat, [center, span, ink]),
    draw(x, y, s, color, alpha, w, h = w, a = 0) {
      if (g.instanceCount >= n || abs(alpha) < 0.006) return
      const i = g.instanceCount++
      center.setXYZ(i, x, y, -s)
      span.setXYZW(i, w, h, cos(a), sin(a))
      ink.setXYZW(i, color.r, color.g, color.b, alpha)
    },
  }
}

// Splintered ends, a bright fresh cut and a narrow specular window reflection.
// Stretch along local X for timber, make a broad thin flake for porcelain.
function splinter() {
  const geo = new T.BoxGeometry()
  const p = geo.attributes.position
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      z = p.getZ(i)
    if (x > 0) p.setZ(i, 0.21 + z * 0.18)
    else if (z < 0) p.setX(i, -0.19)
  }
  geo.computeVertexNormals()
  return geo
}

function chipMaterial(glass) {
  const mat = new T.NodeMaterial()
  mat.transparent = glass
  mat.depthWrite = !glass
  mat.fragmentNode = Fn(() => {
    const color = attribute('pigment', 'vec4')
    const lit = dot(normalView, vec3(0.44, 0.82, 0.36))
      .mul(0.47)
      .add(0.84)
    const rim = smoothstep(0.54, 0.94, dot(normalView, positionViewDirection).abs().oneMinus())
    const glimmer = smoothstep(0.91, 0.995, dot(normalView, vec3(-0.5, 0.41, 0.76)))
    const warm = vec3(1.8, 1.32, 0.82).mul(glimmer)
    const spec = warm.add(vec3(0.5, 0.75, 1).mul(rim)).mul(color.w)
    const alpha = glass ? rim.mul(0.44).add(0.5) : float(1)
    return vec4(color.rgb.mul(lit).add(spec), alpha)
  })()
  return mat
}

function solidBatch(scene, n, shape, name, glass = false) {
  const mat = chipMaterial(glass)
  const pigment = buffer(n)
  shape.setAttribute('pigment', pigment)
  const mesh = new T.InstancedMesh(shape, mat, n)
  mesh.name = name
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  mesh.frustumCulled = mesh.visible = false
  scene.add(mesh)
  const tmp = new T.Object3D()
  return {
    material: mat,
    reset() {
      mesh.count = 0
    },
    flush() {
      mesh.visible = mesh.count > 0
      if (mesh.visible) mesh.instanceMatrix.needsUpdate = pigment.needsUpdate = true
    },
    draw(x, y, s, w, h, d, roll, yaw, color, gloss) {
      if (mesh.count >= n || w < 0.002) return
      tmp.position.set(x, y, -s)
      tmp.rotation.set(roll, yaw, yaw * 0.69)
      tmp.scale.set(w, h, d)
      tmp.updateMatrix()
      pigment.setXYZW(mesh.count, color.r, color.g, color.b, gloss)
      mesh.setMatrixAt(mesh.count++, tmp.matrix)
    },
  }
}

// Bend a sphere along the stream. The head stays round while the neck
// stretches and pinches off. Short, unbent instances are the falling beads.
function liquidBatch(scene, n) {
  const start = buffer(n),
    length = buffer(n),
    tint = buffer(n, 3)
  const g = new T.InstancedBufferGeometry().copy(new T.SphereGeometry(1, 6, 9))
  g.setAttribute('pour', start)
  g.setAttribute('jet', length)
  g.setAttribute('liquidColor', tint)
  const mat = new T.NodeMaterial()
  const surface = varying(vec3(), 'liquidSurface')
  mat.positionNode = Fn(() => {
    const p = positionGeometry
    const origin = attribute('pour', 'vec4')
    const jet = attribute('jet', 'vec4')
    const u = p.y.mul(0.5).add(0.5)
    const lift = u.mul(u.oneMinus()).mul(4).mul(jet.w)
    const axis = jet.xyz.sub(vec3(0, p.y.mul(4).mul(jet.w), 0)).normalize()
    const side = cross(vec3(0, 1, 0), axis).normalize()
    const radial = side.mul(p.x).add(cross(side, axis).mul(p.z))
    const neck = smoothstep(0, 0.05, jet.w)
    const profile = p.y.mul(9).sin().mul(0.29).add(p.y.mul(p.y).mul(1.55)).sub(0.29)
    const r = origin.w.mul(profile.mul(neck).add(1))
    const tip = p.y.mul(mix(float(1), p.y.mul(p.y).mul(0.5), neck))
    surface.assign(radial.add(axis.mul(tip)))
    return origin.xyz
      .add(jet.xyz.mul(u))
      .add(vec3(0, lift, 0))
      .add(radial.mul(r))
  })()
  mat.fragmentNode = Fn(() => {
    const n = surface.normalize()
    const view = cameraPosition.sub(positionWorld).normalize()
    const edge = dot(view, n).abs().oneMinus()
    const ray = view.negate().reflect(n)
    const highlight = smoothstep(0.77, 0.97, dot(ray, vec3(-0.54, 0.65, 0.53)))
    const line = smoothstep(0.03, 0.19, ray.y.sub(0.31).abs()).oneMinus()
    const liquid = attribute('liquidColor', 'vec3').mul(edge.mul(edge).mul(6).add(1)).min(1.25)
    return vec4(liquid.add(vec3(2.4, 1.61, 0.83).mul(highlight.add(line.mul(0.48)))), 1)
  })()
  return {
    ...batch(scene, 'Hytta liquid', g, mat, [start, length, tint]),
    draw(x, y, s, dx, dy, ds, radius, bend, color) {
      if (g.instanceCount >= n || radius < 0.001) return
      const i = g.instanceCount++
      start.setXYZW(i, x, y, -s, radius)
      length.setXYZW(i, dx, dy, -ds, bend)
      tint.setXYZ(i, color.r, color.g, color.b)
    },
  }
}

export function particles({ scene, camera, renderer, mobile, tier, reduced, silhouette, rider }) {
  const density = reduced ? 0.24 : tier === 0 ? 0.42 : mobile || tier === 1 ? 0.66 : metal ? 2 : 1
  const cap = (n) => Math.ceil(n * density)
  const chips = solidBatch(scene, cap(480), splinter(), 'Hytta splinters')
  const glass = solidBatch(scene, cap(100), splinter(), 'Hytta glass', true)
  const crumbs = solidBatch(scene, cap(320), new T.IcosahedronGeometry(0.5), 'Hytta crumbs')
  const morsels = solidBatch(scene, cap(110), new T.IcosahedronGeometry(0.5, 1), 'Hytta potatoes')
  const spray = sprayBatch(scene, cap(384))
  const liquid = liquidBatch(scene, cap(176))
  const batches = [chips, glass, crumbs, morsels, spray, liquid]
  const ribbons = reduced ? null : ribbonBatch(scene, cap(18))
  if (ribbons) {
    if (silhouette) ribbons.material.depthNode = silhouette.depthNode
    batches.push(ribbons)
  }
  // The shared rider depth also protects the tips and hands during flips.
  if (silhouette) {
    for (const b of [chips, glass, crumbs, morsels, liquid]) b.material.depthNode = silhouette.depthNode
  }
  const random = samples(metal ? 16384 : 512)
  const shatter =
    metal && !reduced ? fracture({ scene, camera, renderer, rider }, chipMaterial, random, tints) : null
  const lens = camera.position
  let dx, dy, ds, span

  // Leave a tapered corridor from the lens to the full-height skier.
  // Use the full ray so a side cut doesn't erase debris at every depth.
  function clear(x, y, s) {
    const k = ((x - lens.x) * dx + (y - lens.y) * dy + (s + lens.z) * ds) / span
    if (k <= 0.1) return 0
    if (k > 1.04) return 1
    const side = x - lens.x - dx * k
    const above = max(0, abs(y - lens.y - dy * k) - k * BODY_HEIGHT * 0.47)
    const depth = s + lens.z - ds * k
    const gap = sqrt(side * side + above * above + depth * depth)
    return sat((k - 0.1) * 4) * sat(max((gap - 1.6 * SKI_HALF_WIDTH * k) * 22, (k - 0.97) * 15))
  }

  function pour(e, t, scale, color = coffee) {
    const v = e.v * 0.57
    const vx = e.vx * 0.45
    const vessel = OBJECTS[e.id]
    const y0 = vessel.y + vessel.h * 0.85
    const drink = color === soda
    const sign = (drink ? e.x : e.vx) > 0 ? 1 : -1
    const lift = (reduced ? 0.55 : 1) * (0.9 + random[e.id & 511].h * 0.3)
    // Two diverging tongues rise from the vessel, one breaking earlier.
    for (let i = 0; i < (drink ? 1 : 2); i++) {
      const rise = (i ? 2.1 : 3.5) * lift
      const spread = (i ? -1.7 : 2.2) * sign
      const fade = sat(((i ? 0.21 : 0.33) - t) * 12)
      if (!fade) continue
      const x = e.x + vx * t,
        y = y0 + t * (rise * 0.48 - 6.5 * t)
      const s = e.s + v * t
      const radius = scale * fade * (i ? 0.006 : 0.011)
      const size = clear(x + spread * t * 0.5, y + rise * t * 0.4, s)
      liquid.draw(
        x,
        y,
        s,
        spread * (t + 0.01),
        rise * t * 0.52,
        t * 0.6,
        radius * size,
        t * rise * 0.29,
        color,
      )
    }
    for (let i = 0; i < cap(drink ? 13 : 34); i++) {
      const b = random[(e.id * 59 + i) & 511]
      const a = t - b.h * 0.13
      if (a < 0) continue
      const main = drink || i % 3
      const rise = ((main ? 3.5 : 2.1) + b.z * 0.88) * lift
      const spread = (main ? 2.2 : -1.7) * sign + b.x * 1.14
      const x = e.x + vx * t + a * spread
      const y = y0 + a * (rise - a * 6.5)
      const s = e.s + v * t + a * (b.p * 3 - 0.9)
      if (y < 0.009 || abs(x) > 9.9 || s > 49.9) continue
      const r = scale * (0.0017 + b.q ** 2 * 0.006) * sat((1 - t) * 5) * clear(x, y, s)
      liquid.draw(x, y - r, s, r * 0.23, r * (2 + b.r), 0, r, 0, color)
      if (!reduced && i % 5 === 1) spray.draw(x, y + r * 0.6, s - r, flash, -0.7, r * 5)
    }
  }

  function beckon(run, o) {
    const ahead = o.s - run.s
    if (run.broken[o.id] || ahead > 15 || ahead < 0) return
    const bell = o.kind === 'bell'
    const distance = sat((15 - ahead) / 4)
    for (let i = 0; i < 2; i++) {
      const pulse = reduced ? 0.38 : 0.12 + 0.88 * sat(cos((run.tick / HZ) * 5.2 + PI * i)) ** 3
      const x = o.x + (i ? 1 : -1) * (bell ? 0.49 : 0.59)
      const y = o.y + (bell ? 0.22 : 0.29)
      const s = o.s - (bell ? 0.47 : 0.67)
      const size = (bell ? 0.23 : 0.17) * (0.43 + pulse) * (1 + ahead * 0.06)
      spray.draw(x, y, s, flash, -pulse * distance, size, size * 1.3, 0.16)
      spray.draw(x, y, s, spark, pulse * distance * 0.36, size * 0.64)
    }
  }

  // Match the medal triggers. Each destructible target has exactly one
  // recorded contact, including when a replay starts mid-fountain.
  function celebrate(o, t) {
    const bell = o.kind === 'bell'
    const scale = bell ? 1 : 0.63
    const strips = cap(bell ? 12 : 6)
    for (let i = 0; i < strips; i++) {
      const b = random[(o.id + i * 31) & 511]
      ribbons.draw(o, t - 0.19 * b.h, i % 2 ? 1 : -1, b, foil[i % 4], scale)
    }
    const count = cap(bell ? 112 : 44)
    for (let i = 0; i < count; i++) {
      const b = random[(o.id * 17 + i) & 511]
      const a = t - b.h * 0.39
      if (a <= 0 || a > 1.1) continue
      const side = i % 2 ? 1 : -1
      const speed = side * (1.1 + 5.4 * b.q) * scale
      const up = (6.6 * b.r - 1.2) * scale
      const x = o.x + side * 0.26 + (speed * a) / (1 + 0.6 * a)
      const y = o.y + 0.27 + a * (up - 5.9 * a)
      const s = o.s + b.z * a * 1.7
      const fade = clear(x, y, s) * sat((1.1 - a) * 3.4) * sat(y * 5)
      if (!fade) continue
      const d = (0.007 + 0.016 * b.p) * scale
      const tilt = Math.atan2(up - 11.8 * a, speed / (1 + 0.6 * a) ** 2)
      spray.draw(x, y, s, i % 3 ? flash : spark, fade, d + 0.096 * sat(1 - a * 2.3), d, tilt)
      if (i % 3 === 0) {
        const twinkle = sat(cos(b.a + a * 16)) ** 3
        spray.draw(x, y, s, flash, -fade * twinkle, d * 4, d * 6, 0.16)
      }
    }
  }

  function burst(e, t) {
    const o = OBJECTS[e.id]
    const { kind, material } = o
    if (
      ribbons &&
      (kind === 'bell' ||
        kind === 'kransekake' ||
        kind === 'pepperkakehus' ||
        e.sweep ||
        kind === 'juletre' ||
        kind === 'gaver' ||
        (kind === 'chandelier' && e.charged))
    )
      celebrate(o, t)
    const snow = kind === 'snowman'
    const food = material === 'food'
    const roast = kind === 'ribbe'
    const plate = kind === 'julplate'
    const cutlery = kind === 'fork' || kind === 'knife'
    const cold = material === 'glass' || kind === 'chandelier'
    const hot = (material === 'metal' && !cutlery) || material === 'fire' || kind === 'lantern'
    const brittle = cold || material === 'ceramic'
    const large = kind === 'bell' || kind === 'chandelier' || e.charged
    const strength = large ? 1.28 : e.fall ? 0.84 : 1
    const pigment = tints[kind] || tints[material] || tints.wood
    const size = min(1, max(o.d, o.w) * 0.7)
    // The bell and chandelier bounds include several metres of suspension.
    const origin = kind === 'bell' || kind === 'chandelier' ? o.y + 0.54 : e.y
    if (t < 1) {
      if (kind === 'julebrus') pour(e, t, 1.25, soda)
      else if (kind === 'kaffe') pour(e, t, 0.7)
      else if (kind === 'julglass') pour(e, t, 0.88, soda)
      else if (kind === 'saus' || roast) pour(e, t, roast ? 0.83 : 1.34, gravy)
      else if (kind === 'kettle' || kind === 'thermos' || kind === 'cupstack')
        pour(e, t, kind === 'kettle' ? 1 : 0.7)
    }
    // Spend the largest spray on the serving platters. Glass stems and
    // plates often break four at a time along both edges of the table.
    const pieces = roast ? 62 : plate ? 25 : kind === 'julglass' ? 13 : 0
    const count = cap((pieces || (snow ? 96 : food ? 39 : brittle ? 35 : 17 + size * 13)) * strength)
    for (let i = 0; i < count; i++) {
      const b = random[(e.id * 67 + i) & 511]
      const age = t - b.p * 0.055
      const fade = sat((0.71 + b.h * 0.8 - t) * 4)
      if (age < 0 || !fade) continue
      const serving = roast || (plate && i % 2 === 0)
      const speed = (1.2 + 5.2 * b.q) * strength
      const up = (b.r * 7 + (serving ? 0.24 : -1.5) + e.vy * 0.27) * strength
      const y0 = max(0.05, origin + (b.h - 0.5) * size * 0.55)
      const vy = sqrt(up * up + 26 * y0)
      const bounce = max(0, age - (vy + up) / 13)
      const y = bounce ? max(0, bounce * (0.38 * vy - 6.5 * bounce)) : y0 + age * (up - 6.5 * age)
      const travel = age - bounce * 0.65
      let x = e.x + b.x * size * 0.28 + (e.vx * 0.51 + b.x * speed) * travel
      let s = e.s + b.z * size * 0.31 + (e.v * 0.55 + b.z * speed) * travel
      if (abs(x) > 9.92) x -= Math.sign(x) * (abs(x) - 9.92) * 1.65
      if (s > 49.9) s -= (s - 49.9) * 1.65
      if (s < 18.1 && !snow) s += (18.1 - s) * 1.65
      const visibility = clear(x, y, s) * fade
      if (!visibility || y > 7.6) continue
      const spin = (reduced ? 4 : 13) * travel
      const color = pigment[i % pigment.length]
      const f = (0.29 + b.p * b.p) * visibility
      if (serving) {
        // Heavy potatoes keep their shape. Cabbage shreds and the brittle
        // rind expose their edges as they tumble out of the plate.
        const part = (plate ? i / 2 : i) % 5
        if (part === 0) {
          const d = (0.033 + 0.027 * b.p) * visibility
          const squash = 1 - 0.34 * sat(1 - y * 12) * sat((0.13 - bounce) * 10)
          morsels.draw(
            x,
            y + 0.5 * d,
            s,
            1.18 * d,
            squash * d,
            d,
            spin * 0.8,
            b.a + spin,
            potatoes[i % 4],
            0.16,
          )
        } else if (part === 1 || part === 2) {
          const d = (0.018 + b.q * 0.047) * visibility
          chips.draw(x, y + 0.15 * d, s, d, d * 0.06, d * 0.24, spin * 2, b.a + spin, cabbage[i % 4], 0.19)
        } else {
          const d = (0.014 + 0.028 * b.h) * visibility
          crumbs.draw(
            x,
            y + 0.3 * d,
            s,
            d * 1.44,
            d * 0.48,
            d,
            b.a + spin,
            spin * b.z,
            crackling[i % 4],
            0.21,
          )
        }
      } else if (food || snow) {
        const d = (snow ? 0.045 : 0.018) * f
        crumbs.draw(x, y + 0.4 * d, s, d, 0.8 * d, d * 1.3, spin, b.a + spin, color, snow ? 0.22 : 0.04)
      } else {
        const d = f * (brittle ? 0.033 + size * 0.046 : 0.024 + size * 0.085)
        const w = d * (brittle ? 0.62 : hot ? 0.32 : 0.18)
        const body = cold ? glass : chips
        body.draw(
          x,
          y + w * 0.3,
          s,
          d,
          0.15 * w + 0.001,
          w,
          b.a + spin,
          spin * b.x,
          cold ? tints.glass[i % 4] : color,
          hot || brittle ? 0.85 : 0.07,
        )
        if (!reduced && (hot || brittle) && i % 4 === 1) {
          const bright = sat((cos(18 * t + b.a) - 0.63) * 3)
          spray.draw(
            x,
            y + w * 0.5,
            s - 0.03,
            hot ? flash : glint,
            -bright * visibility,
            d * 1.92,
            d * 2.8,
            0.21,
          )
        }
      }
      if (i % (plate || kind === 'julglass' ? 10 : 4) === 0 && age < 0.59) {
        const r = 0.06 + age * (0.32 + size * 0.54 + b.r * 0.42)
        const alpha = (snow ? 0.48 : 0.22) * sat(1 - age / 0.59) * visibility
        spray.draw(x, max(y, r * 0.43), s, snow ? ice : food || brittle ? flour : dust, alpha, r)
      }
    }
    if (reduced) return
    // Short asymmetric radial accents give way to longer, falling hot filings.
    // Sparks leave the contact on the near face. A struck plank's centre
    // can be several camera lengths ahead by the time it splinters.
    const ox = e.fall ? e.x : e.contactX
    const oy = e.fall ? origin : e.contactY
    const os = e.fall ? e.s : e.contactS
    const life = hot ? 0.37 : 0.14
    if (t >= life) return
    const rays = cap((hot ? 33 : e.source < 0 ? 13 : 6) * strength)
    for (let i = 0; i < rays; i++) {
      const b = random[(e.id * 83 + i) & 511]
      const fade = sat(1 - t / (life * (0.57 + 0.43 * b.p)))
      if (!fade) continue
      const a = b.a * (hot ? 0.64 : 1) - (hot ? 0.44 : 0)
      const speed = (1.55 + 3.9 * b.h) * strength
      const radius = 0.018 + t * speed
      const x = ox + radius * cos(a) + e.vx * t * 0.32
      const y = oy + radius * sin(a) - 6.5 * t * t
      const s = os + t * (e.v * 0.3 + b.z * 2)
      if (y < 0 || abs(x) > 10 || s > 50) continue
      const alpha = fade * clear(x, y, s)
      const angle = Math.atan2(speed * sin(a) - 13 * t, speed * cos(a))
      spray.draw(
        x,
        y,
        s,
        hot ? spark : brittle || cutlery ? glint : flash,
        alpha,
        (0.016 + 0.077 * b.q) * fade,
        0.002 + 0.005 * fade,
        angle,
      )
    }
  }

  // Steam curls off each hot platter until contact. Use the simulation
  // clock so a replay cut never resets the vapour to a simultaneous puff.
  function steam(run) {
    for (const o of roasts) {
      if (run.broken[o.id] || o.s - run.s > 10 || o.s < run.s - 2) continue
      for (let i = 0; i < cap(9); i++) {
        const b = random[(o.id * 31 + i) & 511]
        const t = ((run.tick / HZ) * 0.8 + b.p) % 1
        const x = o.x + b.x * o.w * 0.23 + t * 0.065 * sin(6 * t + b.a)
        const y = o.y + o.h * 0.78 + t * 0.34
        const s = o.s + b.z * o.d * 0.21
        const alpha = 0.125 * sin(t * PI) * clear(x, y, s) * sat((run.s + 10 - o.s) / 3)
        spray.draw(x, y, s, flour, alpha, 0.06 + t * 0.19, 0.14 + t * 0.23, b.z * 0.39)
      }
    }
  }

  function chimney(time) {
    for (let i = 0; i < cap(30); i++) {
      const b = random[i]
      const age = (time * 0.27 + b.p) % 1
      const bend = 0.5 * sin(7 * age + time) + b.x * 0.7
      const x = 6.73 + age * (bend + age * 3.5)
      const y = 11.07 + age * 5.8
      const width = 0.73 + age * 4.7
      const alpha = 0.42 * (1 - age) ** 2
      spray.draw(x, y, 20.52 + b.z * age, smoke, alpha, width, width * 1.55, -age)
    }
  }

  // Wind lifts fine crystals off the snow before the skier reaches them.
  // Seed each metre of the chute in world space so even a slow replay
  // passes through the same gusts. Keep the centre of the descent clear.
  function spindrift(run) {
    if (reduced || run.s >= LIP + 4) return
    const rush = sat((run.speed - 8) / 16)
    const time = run.tick / HZ
    const count = cap(8)
    for (let row = Math.floor(run.s) - 5; row < min(LIP, run.s + 13); row++) {
      for (let j = 0; j < count; j++) {
        const b = random[(row * 29 + j) & 511]
        const s = row + b.r
        const x = b.x * 3.25 + 0.78 * sin(b.a + 1.9 * time)
        const side = x - run.x
        const ahead = s - run.s
        const fade = sat((12 - ahead) / 5) * sat((ahead + 4) / 2) * sat((abs(side) - 0.1) * 4)
        if (!fade) continue
        const h = 0.07 + 0.64 * b.q + 0.06 * sin(b.a + time * 3)
        const y = ground(s, x) + h
        const length = rush * rush * sat(1 - ahead * 0.09) * (0.018 + 0.073 * b.h)
        const d = 0.004 + b.p * 0.007
        spray.draw(
          x,
          y,
          s,
          ice,
          (0.37 + rush * 0.52) * fade,
          d + length,
          d,
          Math.atan2(h - BODY_HEIGHT, side),
        )
      }
    }
  }

  function tracks(run) {
    for (let i = run.trail.length - 1; i >= 0; i--) {
      const p = run.trail[i],
        age = (run.tick - p.tick) / HZ
      if (age < 0) continue
      const wall = p.tick === run.wallAt
      const landing = p.tick === run.landAt
      const launch = p.tick === run.jumpAt
      const snow = launch || p.s < LIP
      if (!(wall || landing || launch) && (p.air || !snow)) continue
      const rush = sat((p.v - 6) / 16)
      const force = wall ? 1.3 : landing || launch ? 1.14 : 0.55 + rush * 0.4 + abs(p.vx) * 0.042
      const life = snow ? 0.14 : 0.26
      if (age >= life) break
      const count = cap(wall ? 60 : landing || launch ? 40 : 8 + 8 * rush)
      const previous = run.trail[i - 1]
      for (let j = 0; j < count; j++) {
        const b = random[(p.tick * 17 + j) & 511]
        const side = (p.tick + j) % 2 ? 1 : -1
        // At 94 km/h a whole ski length passes in one fixed tick. Seed
        // crystals between the last two contacts to avoid a dotted wake.
        const blend = snow && !launch && previous ? b.h : 0
        const t = age + blend / HZ
        const startX = blend ? p.x + (previous.x - p.x) * blend : p.x
        const startS = blend ? p.s + (previous.s - p.s) * blend : p.s
        const carve = snow ? p.vx * 0.14 : 0
        const x = startX + side * (SKI_HALF_WIDTH + t * (0.62 + b.p * 2.7) * force) - carve * t
        const s = startS + p.v * t * (snow ? 0.38 : 0.16) - (snow ? SKI_TAIL : 0) + b.x * t * force
        const floor = ground(s, x)
        const height = wall ? p.y + BODY_HEIGHT * 0.5 : floor
        const y = height + 0.003 + t * ((0.58 + b.q * 1.85) * force - 7 * t)
        if (y < floor || abs(x) > 10 || s > 50) continue
        // The first crystals sit just above the tail, below the rider.
        // Keep them visible as they fan out of the silhouette.
        const tail = snow ? sat(1 - t * 50) : 0
        const alpha = sat(1 - t / life) * max(tail, clear(x, y, s))
        if (!alpha) continue
        const size = (0.002 + b.r * 0.005) * force * alpha
        const color = snow ? tints.snowman[j % 4] : tints.wood[j % 4]
        crumbs.draw(x, y, s, size, size, size * 1.45, b.a, 8 * t, color, 0.18)
        if (j % 4 === 0) {
          const r = 0.019 + t * force * (snow ? 1.14 : 0.54)
          spray.draw(x, max(floor + r * 0.38, y), s, snow ? ice : dust, 0.5 * alpha, r)
        } else if (snow && !reduced && b.r > 0.82) {
          spray.draw(x, y, s, glint, -alpha * 0.7, size * 1.6, size * 2.1, b.a)
        }
        if (wall && !reduced && j % 2)
          spray.draw(x, y, s, spark, alpha, 0.079 * sat(1 - t / life), 0.008, side * b.r)
      }
    }
  }

  return (run, time) => {
    dx = rider.position.x - lens.x
    dy = rider.position.y - lens.y
    ds = lens.z - rider.position.z
    span = max(0.001, dx * dx + dy * dy + ds * ds)
    for (const b of batches) b.reset()
    for (const o of targets) beckon(run, o)
    if (!reduced) steam(run)
    if (!reduced && run.s < LIP) chimney(time)
    tracks(run)
    spindrift(run)
    for (let i = run.events.length - 1; i >= 0; i--) {
      const e = run.events[i]
      const age = (run.tick - e.tick) / HZ
      if (age > 1.51) break
      if (age >= 0) burst(e, age)
    }
    shatter?.(run)
    for (const b of batches) b.flush()
  }
}
