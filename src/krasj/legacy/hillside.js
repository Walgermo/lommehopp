import * as T from 'three/webgpu'
import {
  Fn, vec2, vec3, float, positionLocal, normalViewGeometry, cameraViewMatrix, normalize, fwidth,
  abs, mix, smoothstep, step, floor, mod, sin, cos, max,
} from 'three/tsl'
import { rng } from '../../alpine.js'
import { MODEL_TREE_FAR, MODEL_TREE_NEAR, modelTreeHeight } from '../../diorama-scale.js'
import { forestKit } from '../../forest.js'
import { flutter } from '../../cloth.js'
import { fb3, valueNoise } from '../../gpu/noise.js'
import { LENGTH, WIDTH, HOUSES, RAMPS, height } from './layout.js'

const red = 0xc51e26, blue = 0x102c4f, gold = 0xffae19, snow = 0xe8f4ff, cream = 0xffeed4
const { smoothstep: ease } = T.MathUtils

// No visual displacement over the simulation, even between the three runs.
// Outside the playable snow, roll the parked streets up into a wooded valley.
function terrain(x, s) {
  const d = Math.max(0, Math.abs(x) - WIDTH)
  return height(s) + ease(d, 0, 5) * (
    0.42 + 0.27 * Math.sin(0.45 * x + 0.6 * s) + 0.25 * Math.cos(0.2 * x - 0.45 * s) +
    d * (0.13 + 0.095 * Math.cos(0.045 * x + 0.055 * s)) +
    Math.max(0, d - 30) * (0.15 + 0.09 * Math.sin(0.055 * x - 0.036 * s))
  )
}

function street(scene, low, evening) {
  const outside = [WIDTH, WIDTH + 1, WIDTH + 2.5, WIDTH + 4, 24, 27, 30, 34, 40, 49, 60, 74, 96, 122, 155]
  const xs = [...outside.map(x => -x).reverse(), -11, 0, 11, ...outside]
  const positions = [], indices = []
  function spacing(s) {
    if (s < -8 || s >= LENGTH + 8) return 4
    // Subdivide only on the transitions in and out of each shop floor.
    if (s > LENGTH - 20 || HOUSES.some(h => Math.abs(s - h.s) < 7 || Math.abs(s - h.s - h.d) < 7)) return 0.25
    return 1
  }
  for (let s = -108; s <= LENGTH + 180; s += spacing(s)) {
    for (const x of xs) {
      const i = positions.length / 3, j = i - xs.length
      positions.push(x, terrain(x, s), -s)
      if (x !== xs[0] && j > 0) indices.push(j - 1, j, i, j - 1, i, i - 1)
    }
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()

  const mat = new T.MeshPhongNodeMaterial()
  const p = vec2(positionLocal.x, positionLocal.z.negate())
  const x = abs(p.x)
  const px = max(fwidth(p.x), fwidth(p.y))
  const drift = fb3(p.mul(vec2(0.52, 0.24)))
  const crust = valueNoise(p.mul(vec2(8.3, 5.7)))
  const bank = smoothstep(WIDTH - 1.6, WIDTH + 1.9, x.add(drift.mul(1.35)))
  // Fade comb ridges before one period becomes smaller than the pixel footprint.
  const comb = p.x.mul(83).add(crust.mul(0.28))
  const groom = smoothstep(0.012, 0.042, fwidth(p.x)).oneMinus().mul(bank.oneMinus())
  mat.colorNode = Fn(() => {
    const tint = mix(vec3(0.86, 0.94, 1), vec3(0.65, 0.78, 0.97), bank).mul(evening ? 1 : 0.8)
    const density = float(0.81).add(crust.mul(0.074)).add(drift.mul(0.18))
    const col = tint.mul(density).mul(groom.mul(cos(comb)).mul(0.063).add(1)).toVar()
    if (!low) {
      const grit = valueNoise(p.mul(62))
      col.mulAssign(grit.sub(0.5).mul(0.17).mul(smoothstep(0.009, 0.042, px).oneMinus()).add(1))
    }
    const edge = smoothstep(0.065, px.add(0.16), abs(x.sub(WIDTH - 0.52))).oneMinus()
    const paint = edge.mul(step(0.7, mod(p.y, 4))).mul(step(p.y, LENGTH)).mul(crust.mul(0.28).add(0.38))
    col.assign(mix(col, vec3(0.035, 0.23, 0.62), paint))
    // The last three blue chevrons lead to the yellow ones on the deck.
    for (const ramp of RAMPS) {
      const dx = abs(p.x.sub(ramp.x))
      const along = float(ramp.s).sub(p.y).sub(dx.mul(0.52))
      const band = abs(mod(along, 2).sub(1))
      const stripe = smoothstep(0.13, px.add(0.27), band).oneMinus()
        .mul(step(0, along)).mul(step(along, 6)).mul(step(dx, ramp.w * 0.39))
      col.assign(mix(col, vec3(0.03, 0.29, 0.55), stripe.mul(crust.mul(0.33).add(0.43))))
    }
    const checker = mod(floor(p.x.mul(1.2)).add(floor(p.y.sub(LENGTH).mul(1.2))), 2)
    const finish = step(abs(p.y.sub(LENGTH)), 1 / 1.2).mul(step(x, WIDTH))
    return mix(col, mix(vec3(0.015, 0.043, 0.095), vec3(1), checker), finish.mul(0.87))
  })()
  if (evening) {
    // Baked pools under the rows of lamps cost no extra point lights.
    const u = x.sub(WIDTH + 0.86), v = mod(p.y.add(12), 24).sub(12)
    const pool = float(1).sub(u.mul(u).add(v.mul(v)).mul(0.032)).saturate()
    mat.emissiveNode = vec3(0.29, 0.125, 0.035).mul(pool.mul(pool)).mul(step(0, p.y)).mul(step(p.y, LENGTH))
  }
  mat.normalNode = normalize(normalViewGeometry.add(cameraViewMatrix.element(0).xyz.mul(sin(comb).mul(groom).mul(0.19))))
  mat.shininessNode = bank.oneMinus().mul(24).add(10)
  mat.specularNode = vec3(bank.oneMinus().mul(0.014).add(0.005))
  const mesh = new T.Mesh(geometry, mat)
  mesh.receiveShadow = true
  scene.add(mesh)
}

// A single paint sheet with wood, recessed hardware, and worn chevrons.
// Its extra lower strip is reserved for the exposed sides of the wedges.
function rampPaint() {
  const c = document.createElement('canvas')
  c.width = 512
  c.height = 640
  const ctx = c.getContext('2d')
  const rand = rng(1937)
  for (let y = 0; y < 640; y += 32) {
    ctx.fillStyle = ['#af693e', '#bc794d', '#b87542', '#c58754'][Math.floor(rand() * 4)]
    ctx.fillRect(0, y, 512, 32)
    ctx.fillStyle = '#522e1d'
    ctx.fillRect(0, y, 512, 2)
    ctx.fillStyle = '#ffd69c'
    ctx.fillRect(0, y + 2, 512, 1)
  }
  ctx.fillStyle = '#c0241a'
  for (const x of [0, 461]) ctx.fillRect(x, 0, 51, 512)
  ctx.fillRect(0, 0, 512, 28)
  ctx.fillStyle = '#fff2d1'
  for (const x of [49, 456]) ctx.fillRect(x, 0, 7, 512)
  for (const y of [83, 228, 373]) {
    for (const [color, width] of [['#0e2b48', 65], ['#ffbe1b', 42]]) {
      ctx.beginPath()
      ctx.strokeStyle = color
      ctx.lineWidth = width
      ctx.moveTo(92, y + 78)
      ctx.lineTo(256, y)
      ctx.lineTo(420, y + 78)
      ctx.stroke()
    }
  }
  for (let i = 0; i < 6900; i++) {
    ctx.fillStyle = rand() < 0.5 ? '#4d200f13' : '#ffeed315'
    ctx.fillRect(rand() * 512, rand() * 640, 4 + rand() ** 4 * 92, 0.5 + rand() * 1.6)
  }
  for (const x of [23, 489]) {
    for (let y = 16; y < 640; y += 32) {
      ctx.fillStyle = '#4a2823'
      ctx.beginPath()
      ctx.arc(x, y, 4, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#d9be99'
      ctx.fillRect(x - 2, y - 3, 4, 2)
    }
  }
  const map = new T.CanvasTexture(c)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 4
  return map
}

function ramps(scene) {
  const positions = [], uv = [], indices = []
  function quad(a, b, c, d, v0, v1, u0 = 0, u1 = 1) {
    const n = positions.length / 3
    positions.push(...a, ...b, ...c, ...d)
    uv.push(u0, v0, u1, v0, u1, v1, u0, v1)
    indices.push(n, n + 1, n + 2, n, n + 2, n + 3)
  }
  for (const { x, s, w, d, h } of RAMPS) {
    function point(i, side, floor = false) {
      const t = i / 24
      const along = s + t * d
      return [x + side * w / 2, height(along) + (floor ? -0.04 : 0.004 + h * t * t), -along]
    }
    for (let i = 0; i < 24; i++) {
      const j = i + 1
      quad(point(i, -1), point(i, 1), point(j, 1), point(j, -1), 0.2 + i / 30, 0.2 + j / 30)
      for (const side of [-1, 1]) {
        const a = side > 0 ? i : j, b = side > 0 ? j : i
        quad(point(a, side, true), point(b, side, true), point(b, side), point(a, side), 0.01, 0.195, a / 24, b / 24)
      }
    }
    quad(point(24, 1, true), point(24, -1, true), point(24, -1), point(24, 1), 0.01, 0.195)
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  g.setIndex(indices)
  g.computeVertexNormals()
  const mesh = new T.Mesh(g, new T.MeshPhongNodeMaterial({ map: rampPaint(), shininess: 11 }))
  mesh.castShadow = mesh.receiveShadow = true
  scene.add(mesh)
}

// Batched kit. Split into short blocks so a camera inside the village
// doesn't draw the whole forest behind it for every shadow cascade.
function scenery(scene, low, evening) {
  const rand = rng(1731)
  const { fir, leaves, depth, wood, trunk, distantTrunk, time } = forestKit(low, {})
  const near = fir(false, low)
  const far = fir(true, low)
  const box = new T.BoxGeometry()
  const spire = new T.ConeGeometry(0.5, 1, 4).rotateY(Math.PI / 4)
  const paint = new T.MeshPhongNodeMaterial({ shininess: 15, specular: 0x171717 })
  const glow = new T.MeshBasicNodeMaterial()
  const part = new T.Object3D()
  const groups = new Map()
  function add(color, x, y, s, w, h, d, rx = 0, ry = 0, rz = 0, g = box, material = paint) {
    part.position.set(x, y, -s)
    part.rotation.set(rx, ry, rz, 'YXZ')
    part.scale.set(w, h, d)
    part.updateMatrix()
    const block = Math.floor((s + 12) / 76)
    const key = g.id + ':' + material.id + ':' + block
    if (!groups.has(key)) groups.set(key, { geometry: g, material, instances: [], start: block * 76 - 12 })
    groups.get(key).instances.push([part.matrix.clone(), color])
  }
  function pine(x, s) {
    const close = Math.abs(x) < 31
    const h = modelTreeHeight(rand, close ? MODEL_TREE_NEAR : MODEL_TREE_FAR)
    const w = h * (0.64 + 0.28 * rand())
    const base = terrain(x, s) - 0.32
    add(null, x, base, s, w, h, w, 0, rand() * 6.28, 0, close ? near : far, leaves)
    add(null, x, base, s, h, h, h, 0, 0, 0, close ? trunk : distantTrunk, wood)
  }

  // Stepped foundations keep the uphill doors clear of the full pitch.
  const palette = [0x9b2a27, 0xcc4023, 0xe79c33, 0x226264, 0x573225]
  const districts = []
  function cabin(x, s, yaw, tower = false) {
    const base = terrain(x, s)
    const tint = palette[Math.floor(rand() * palette.length)]
    const w = tower ? 6 : 5.2 + rand() * 3, h = tower ? 9 : 3.9 + rand() * 2.3
    const glass = evening ? 0xffbf60 : 0x375370
    const sill = evening ? glow : paint
    const c = Math.cos(yaw), k = Math.sin(yaw)
    function block(color, dx, y, z, width, tall, deep, tilt = 0, mat = paint, shape = box) {
      add(color, x + c * dx + k * z, base + y, s + k * dx - c * z, width, tall, deep, 0, yaw, tilt, shape, mat)
    }
    districts.push([x, s])
    block(0x635c5c, 0, -1.4, 0, w + 0.25, 4.8, 6.25)
    block(tint, 0, (h + 0.8) / 2, 0, w, h - 0.8, 6)
    block(cream, 0, h - 0.22, 0, w + 0.12, 0.19, 6.12)
    for (const side of [-1, 1]) {
      block(cream, side * (w / 2 - 0.075), (h + 0.8) / 2, 0, 0.19, h - 0.8, 6.12)
      // Layer the outer trim and crossbars over deep-set, lit panes.
      const dx = w * 0.28 * side
      for (const y of tower ? [2.55, 5.1, 7.6] : [h - 1.45]) {
        block(cream, dx, y, 3.02, 1.36, 1.5, 0.1)
        block(glass, dx, y, 3.09, 1.1, 1.26, 0.07, 0, sill)
        block(cream, dx, y, 3.14, 0.09, 1.32, 0.07)
        block(cream, dx, y, 3.14, 1.17, 0.085, 0.07)
        block(snow, dx, y - 0.65, 3.17, 1.56, 0.15, 0.36)
      }
      for (const z of [-1.44, 1.44]) {
        block(cream, side * (w / 2 + 0.03), h - 1.45, z, 0.11, 1.51, 1.52)
        block(glass, side * (w / 2 + 0.1), h - 1.45, z, 0.08, 1.23, 1.25, 0, sill)
        block(cream, side * (w / 2 + 0.17), h - 1.45, z, 0.07, 1.27, 0.09)
      }
    }
    block(blue, 0, 2.15, 3.06, 1.17, 2.42, 0.14)
    block(0xc68548, 0, 0.48, 3.44, 1.98, 1.02, 1)
    block(snow, 0, 0.99, 3.44, 2.06, 0.09, 1)
    block(cream, 0, 3.33, 3.2, 1.56, 0.18, 0.58)
    if (tower) {
      block(blue, 0, h + 4.6, 0, 10.7, 9.6, 10.7, 0, paint, spire)
      block(snow, 0, h + 5.35, 0, 10.9, 9.8, 10.9, 0, paint, spire)
      block(gold, 0, h + 10.7, 0, 0.16, 2.8, 0.16)
      block(red, -1, h + 11.4, 0, 2, 0.72, 0.13)
    } else {
      // Diamond inset closes the gable under two slopes of roof snow.
      block(tint, 0, h - 0.06, 0, w * 0.71, w * 0.71, 5.96, Math.PI / 4)
      for (const side of [-1, 1]) {
        const slope = -side * Math.PI / 4
        block(blue, side * w / 4, h + w / 4, 0, w * 0.71 + 1.25, 0.23, 6.96, slope)
        block(snow, side * (w / 4 + 0.12), h + w / 4 + 0.42, 0, w * 0.71 + 1.39, 0.59, 7.07, slope)
      }
      block(0x673e34, w * 0.28, h + w / 4 + 0.64, -1.3, 0.78, 3.8, 0.78)
      block(blue, w * 0.28, h + w / 4 + 2.42, -1.3, 1, 0.24, 1)
    }
  }
  for (const side of [-1, 1]) {
    for (let s = 12; s < LENGTH + 22; s += 18 + rand() * 14) {
      const offset = 24 + 14 * rand()
      cabin(side * offset, s, -side * (0.25 + 1.2 * rand()))
      if (offset < 28 && !low) cabin(side * (offset + 12), s - 8, -side * 0.47)
    }
  }
  for (const x of [-24, -12, 0, 12, 24]) cabin(x, LENGTH + 32 + rand() * 8, -x * 0.025, x === -12)

  for (let i = 0; i < (low ? 455 : 850); i++) {
    const s = -28 + rand() * (LENGTH + 132)
    const x = (rand() < 0.5 ? -1 : 1) * (21.5 + 83 * rand() ** 2.1)
    if (districts.some(([a, b]) => Math.abs(a - x) < 6 && Math.abs(b - s) < 6)) continue
    pine(x, s)
  }

  // Short fence sections follow the snow and leave the shop fronts conspicuous.
  const pennants = []
  for (const side of [-1, 1]) {
    const x = side * (WIDTH + 0.86)
    for (let s = -6; s <= LENGTH; s += 3) {
      const y = terrain(x, s), dy = terrain(x, s + 3) - y
      const pitch = Math.atan2(dy, 3), span = Math.hypot(dy, 3)
      add(blue, x, y + 0.52, s, 0.16, 1.36, 0.16)
      add(snow, x, y + 1.21, s, 0.21, 0.11, 0.21)
      if (s < LENGTH) {
        add(s % 18 < 9 ? red : blue, x, y + dy / 2 + 0.58, s + 1.5, 0.11, 0.77, span, pitch)
        add(snow, x, y + dy / 2 + 0.97, s + 1.5, 0.18, 0.09, span, pitch)
      }
      if (s % 24 === 0) {
        add(blue, x, y + 2.2, s, 0.12, 4.4, 0.12)
        add(gold, x, y + 2.88, s, 0.19, 0.15, 0.19)
        add(blue, x, y + 3.8, s, 0.68, 0.15, 0.68)
        add(0xffd483, x, y + 4.22, s, 0.48, 0.72, 0.48, 0, 0, 0, box, glow)
        add(blue, x, y + 4.63, s, 0.78, 0.16, 0.78)
        add(snow, x, y + 4.78, s, 0.81, 0.2, 0.81)
      }
    }
    for (const s of [3, 69, 165, 258, LENGTH - 3]) {
      const y = terrain(x, s)
      add(blue, x, y + 2.97, s, 0.09, 6.1, 0.09)
      add(gold, x, y + 6.02, s, 0.16, 0.16, 0.16)
      const group = new T.Group()
      const move = flutter(group, x, y + 5.19, s, 2.28, 1.16, {
        color: side > 0 ? red : gold,
        wind: { along: -1, cross: 0 },
      })
      scene.add(group)
      pennants.push({ group, move, s })
    }
  }
  const color = new T.Color()
  const sections = []
  for (const { geometry, material, instances, start } of groups.values()) {
    const batch = new T.InstancedMesh(geometry, material, instances.length)
    instances.forEach(([matrix, tint], i) => {
      batch.setMatrixAt(i, matrix)
      if (tint != null) batch.setColorAt(i, color.set(tint))
    })
    if (material === leaves) batch.customDepthMaterial = depth
    batch.castShadow = batch.receiveShadow = geometry !== far && geometry !== distantTrunk && material !== glow
    scene.add(batch)
    sections.push({ start, batch })
  }
  return (t, s) => {
    // At a fog density of at least .012 the far boundary is >99% haze.
    for (const part of sections) part.batch.visible = part.start < s + 190 && part.start + 76 > s - 52
    time.value = t
    for (const flag of pennants) {
      const distance = flag.s - s
      flag.group.visible = distance > -42 && distance < 185
      if (flag.group.visible) flag.move(t)
    }
  }
}

export function hillside(scene, { mobile, tier, evening, reduced }) {
  const low = mobile || tier === 0
  street(scene, low, evening)
  ramps(scene)
  const update = scenery(scene, low, evening)
  return (r, time) => update(reduced.matches ? 0 : time, r.s)
}
