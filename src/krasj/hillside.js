import * as T from 'three/webgpu'
import {
  Fn, positionView, length, attribute, vec2, vec3, float, positionLocal, normalViewGeometry, cameraViewMatrix,
  normalize, fwidth, abs, mix, smoothstep, step, floor, mod, sin, cos, max, uniform,
  texture, uv, vertexColor, positionWorld, positionViewDirection, dot,
} from 'three/tsl'
import { rng } from '../alpine.js'
import { MODEL_TREE_FAR, MODEL_TREE_NEAR, modelTreeHeight } from '../diorama-scale.js'
import { forestKit, keepSightline } from '../forest.js'
import { flutter, VILLAGE_WIND } from '../cloth.js'
import { fb3, valueNoise } from '../gpu/noise.js'
import { calderaMap } from '../gpu/caldera.js'
import { snowGrain, snowSparkle } from '../gpu/snow-surface.js'
import { surfaceFinish } from './joinery.js'
import { ISLANDS } from './islands.js'
import { RAMPS } from './layout.js'
import { LENGTH, SEA_LEVEL, height, bounds, creek, routeX } from './terrain.js'

const red = 0xc51e26, blue = 0x102c4f, gold = 0xffae19, snow = 0xe8f4ff, cream = 0xffeed4

function edge(side, s) {
  const limit = bounds(s)
  return side < 0 ? limit.left : limit.right
}

// Side streets roll into the forest. The vertices under a ski, including
// the floor of the creek and local foundation pads, follow the simulation.
function street(scene, low, evening, lamps, light) {
  const shoulder = [32, 34, 37, 41, 46, 52, 60, 71, 84, 102, 124, 155, 189]
  const xs = shoulder.map(x => -x).reverse()
  for (let i = -30; i <= 30; i += low ? 1 : 0.75) xs.push(i)
  xs.push(...shoulder)
  const rows = []
  function stepSize(s) {
    if (s < -8 || s >= LENGTH + 8) return 4
    return !low && ((s >= 70 && s <= 142) || (s >= 165 && s <= 184) || (s >= 220 && s <= 258)) ? 0.5 : 1
  }
  for (let s = -100; s <= LENGTH + 22; s += stepSize(s)) rows.push(s)
  // Count rows first so the street can be written directly into its upload buffers.
  const count = rows.length * xs.length
  const positions = new T.BufferAttribute(new Float32Array(count * 3), 3)
  const tracks = new T.BufferAttribute(new Float32Array(count * 4), 4)
  const pools = evening ? new Float32Array(count) : null
  const Index = count >= 65536 ? Uint32Array : Uint16Array
  const indices = new Index((rows.length - 1) * (xs.length - 1) * 6)
  let i = 0, k = 0
  for (const s of rows) {
    const { left, right } = bounds(s)
    const a = routeX(s, -1), b = routeX(s, 1)
    const near = pools ? lamps.filter(l => Math.abs(s - l.s) < 6) : []
    for (const x of xs) {
      positions.setXYZ(i, x, height(s, x), -s)
      tracks.setXYZW(i, x - a, x - b, Math.min(x - left, right - x), creek(s, x))
      if (pools) {
        let strength = 0
        for (const l of near) strength = Math.max(strength, 1 - ((l.x - x) ** 2 + (l.s - s) ** 2) / 32)
        pools[i] = strength ** 2
      }
      const j = i - xs.length
      if (x !== xs[0] && j > 0) {
        indices[k++] = j - 1
        indices[k++] = j
        indices[k++] = i
        indices[k++] = j - 1
        indices[k++] = i
        indices[k++] = i - 1
      }
      i++
    }
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', positions)
  geometry.setAttribute('piste', tracks)
  if (pools) geometry.setAttribute('pools', new T.BufferAttribute(pools, 1))
  geometry.setIndex(new T.BufferAttribute(indices, 1))
  geometry.computeVertexNormals()

  const mat = new T.MeshPhongNodeMaterial()
  const p = vec2(positionLocal.x, positionLocal.z.negate())
  const track = attribute('piste', 'vec4')
  const px = max(fwidth(p.x), fwidth(p.y))
  const drift = fb3(p.mul(vec2(0.52, 0.24)))
  const crust = valueNoise(p.mul(vec2(8.3, 5.7)))
  const edgeSnow = drift.sub(0.5).mul(1.85)
  const bank = smoothstep(-1, 2.2, track.z.add(edgeSnow)).oneMinus()
  const ice = smoothstep(0.11, 0.91, track.w.add(edgeSnow.mul(0.24)))
  // The compressed corduroy fans into two routes. Use signed lateral
  // distances so the texture follows both banks around each turn.
  const u = mix(track.x, track.y, step(abs(track.y), abs(track.x)))
  const trail = smoothstep(2.5, 4.6, abs(u).add(edgeSnow)).oneMinus()
  const comb = u.mul(83).add(crust.mul(0.28))
  const groom = smoothstep(0.012, 0.042, fwidth(u)).oneMinus().mul(trail).mul(ice.oneMinus())
  // The same grain as the mountain. The groomer packs it, the creek is bare ice.
  const grain = snowGrain(p).toVar()
  const loose = ice.oneMinus().mul(trail.mul(0.35).oneMinus())
  mat.colorNode = Fn(() => {
    const shade = max(bank, trail.oneMinus().mul(0.78))
    const tint = mix(vec3(0.89, 0.95, 0.985), vec3(0.6, 0.75, 0.92), shade)
    const density = float(0.81).add(crust.mul(0.074)).add(drift.mul(0.18))
    const col = tint.mul(density).mul(mix(float(1), grain.z, ice.oneMinus())).mul(groom.mul(cos(comb)).mul(0.063).add(1)).toVar()
    // A pair of carved tracks and churned powder guide the eye over
    // the crest. Fade the narrow cuts as they become subpixel.
    const rut = abs(abs(u.add(sin(p.y.mul(0.43)).mul(0.48))).sub(1.55))
    const cut = smoothstep(0.045, px.add(0.12), rut).oneMinus().mul(smoothstep(0.06, 0.23, px).oneMinus())
    col.mulAssign(float(1).sub(cut.mul(0.145)))
    const fault = p.x.mul(0.49).add(p.y.mul(0.74)).add(drift.mul(2.1)).add(crust.mul(0.06))
    const fissure = smoothstep(0.004, px.add(0.036), abs(mod(fault, 4).sub(2))).oneMinus()
      .mul(smoothstep(0.03, 0.22, px).oneMinus())
    const frost = drift.mul(0.51).add(crust.mul(0.12)).add(fissure.mul(0.27))
    const blueIce = mix(vec3(0.055, 0.26, 0.48), vec3(0.6, 0.96, 1), frost)
    col.assign(mix(col, blueIce, ice).mul(evening ? 1 : 0.8))
    const checker = mod(floor(p.x.mul(1.2)).add(floor(p.y.sub(LENGTH).mul(1.2))), 2)
    const finish = step(abs(p.y.sub(LENGTH)), 1 / 1.2).mul(step(0, track.z))
    return mix(col, mix(vec3(0.015, 0.043, 0.095), vec3(1), checker), finish.mul(0.87))
  })()
  mat.emissiveNode = light.glow.mul(ice.mul(0.68).add(0.91)).mul(crust.mul(0.24).add(0.88))
  if (evening) mat.emissiveNode = mat.emissiveNode.add(vec3(0.29, 0.125, 0.035).mul(attribute('pools', 'float')))
  const relief = grain.xy.mul(loose)
  mat.normalNode = normalize(
    normalViewGeometry
      .add(cameraViewMatrix.element(0).xyz.mul(sin(comb).mul(groom).mul(0.19).sub(relief.x)))
      .add(cameraViewMatrix.element(2).xyz.mul(relief.y)),
  )
  mat.shininessNode = bank.oneMinus().mul(24).add(10).add(ice.mul(51))
  mat.specularNode = vec3(bank.oneMinus().mul(0.014).add(0.005).add(ice.mul(0.31)))
  snowSparkle(mat, low ? 0 : 1, loose)
  const mesh = new T.Mesh(geometry, mat)
  mesh.receiveShadow = true
  scene.add(mesh)

  // Cull rows well into the haze on approach. Preserve room for playback and orbit photos.
  const stride = (xs.length - 1) * 6
  return s => {
    const first = rows.findIndex(row => row >= s - 62)
    const last = rows.length - 1
    geometry.setDrawRange(first * stride, (last - first) * stride)
  }
}

// Low forested headlands frame the distant alpine skyline. Their silhouettes
// share one mesh tinted to the current sky. Applying exp2 fog this far
// away would flatten the distant shore into a wall.
function headlands(scene, evening) {
  const rand = rng(4579)
  const positions = [], colors = [], indices = []
  const haze = scene.fog.color
  const shade = new T.Color(evening ? 0x08152e : 0x1c4163)
  const color = new T.Color()
  for (let layer = 0; layer < 3; layer++) {
    const start = positions.length / 3
    const base = 510 - 44 * layer
    const darkness = 0.14 + 0.15 * layer
    for (let x = -215; x <= 215; x += 0.53) {
      const a = x + 137 * layer
      const s = base + 11 * Math.sin(a * 0.07) + 5 * Math.sin(a * 0.18)
      const face = 7 * Math.cos(a * 0.038) + 4 * Math.sin(a * 0.057) + 1.1 * Math.sin(0.43 * a)
      const hill = Math.max(-6, face + 10 - 7.5 * layer + Math.min(16, Math.abs(x) * 0.13))
      const trees = 0.6 + rand() ** 2 * 3.0
      const j = positions.length / 3
      const timber = darkness * (0.99 + 0.04 * rand() + 0.08 * Math.sin(a * 0.45))
      for (const [y, strength] of [[0, darkness], [hill, timber], [hill + trees, timber * 0.77]]) {
        positions.push(x, SEA_LEVEL + y, -s)
        color.copy(haze).lerp(shade, strength)
        colors.push(color.r, color.g, color.b)
      }
      if (j > start) {
        for (let i = j; i <= j + 1; i++) indices.push(i - 3, i, i - 2, i, i + 1, i - 2)
      }
    }
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  geometry.setIndex(indices)
  scene.add(new T.Mesh(geometry, new T.MeshBasicNodeMaterial({ fog: false, vertexColors: true })))
}

const skerries = [[-24, 379, 14], [5, 406, 9], [41, 384, 11], [-53, 413, 22]]

function fjord(scene, evening, light) {
  headlands(scene, evening)
  const t = uniform(0)
  const mat = new T.MeshPhongNodeMaterial({ shininess: 72, specular: 0x8899aa })
  const p = positionWorld.xz
  // Break up long parallel crests with a slower cross-swell. Fade the
  // shortest waves as their footprint shrinks below a pixel.
  const swell = valueNoise(p.mul(vec2(0.19, 0.52)).add(vec2(t.mul(0.09), t.mul(-0.25))))
  const wind = vec2(p.x.add(p.y.mul(0.21)), p.y.sub(p.x.mul(0.12)))
  const detail = smoothstep(0.08, 0.68, fwidth(wind.y)).oneMinus()
  const ripples = valueNoise(wind.mul(vec2(0.82, 3.4)).add(vec2(t.mul(-0.31), swell.mul(1.65).add(t.mul(0.6)))))
  const texture = swell.mul(0.38).add(mix(0.5, ripples, detail).mul(0.62))
  const grazing = dot(normalViewGeometry, positionViewDirection).abs().oneMinus()
  // Darken sheltered water at the feet of the same rock clusters that fringe the bay.
  let shelter = float(0)
  for (const [x, s, spread] of skerries) {
    const q = p.sub(vec2(x, -s - 1)).div(vec2(spread * 0.62, 7))
    shelter = max(shelter, smoothstep(0.20, 2.10, dot(q, q).add(texture.sub(0.5).mul(0.7))).oneMinus())
  }
  const sky = smoothstep(0.40, 1.12, grazing.add(texture.sub(0.5).mul(0.8)))
  mat.colorNode = mix(vec3(0.009, 0.103, 0.16), vec3(0.28, 0.56, 0.72), sky).mul(shelter.mul(-0.66).add(1))
  mat.normalNode = normalize(normalViewGeometry.add(cameraViewMatrix.element(2).xyz.mul(texture.sub(0.5).mul(0.27))))
  mat.emissiveNode = vec3(0.54, 0.78, 0.96).mul(smoothstep(0.73, 0.94, texture)).mul(evening ? 0.09 : 0.54)
  // Let only the harbour lights reach the rippled water. No second
  // camera or duplicate village geometry is needed for these reflections.
  const shore = light.glow.mul(smoothstep(0.25, 0.72, texture).mul(1.4).add(0.15))
  mat.emissiveNode = mat.emissiveNode.add(shore)
  const mesh = new T.Mesh(new T.PlaneGeometry(420, 226).rotateX(-Math.PI / 2), mat)
  mesh.position.set(0, SEA_LEVEL, -439)
  mesh.receiveShadow = true
  scene.add(mesh)
  return time => { t.value = time }
}

// Dusted ice lip with weathered course paint and edge markers.
// Its extra lower strip is reserved for the exposed sides of the wedges.
function rampPaint() {
  const c = document.createElement('canvas')
  c.width = 512
  c.height = 640
  const ctx = c.getContext('2d')
  const rand = rng(1937)
  for (let y = 0; y < 640; y += 32) {
    ctx.fillStyle = ['#e5f5ff','#eef9ff','#ebf6ff','#ebf5ff'][Math.floor(rand() * 4)]
    ctx.fillRect(0, y, 512, 32)
    ctx.fillStyle = '#bed7ec'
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
    ctx.fillStyle = rand() < 0.5 ? '#377eca1a' : '#ffeed315'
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

function ramps(scene, light) {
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
      return [x + side * w / 2, height(along, x + side * w / 2) + (floor ? -0.08 : 0.012 + h * t * t), -along]
    }
    for (let i = 0; i < 24; i++) {
      const j = i + 1
      for (let k = 0; k < 10; k++) {
        const a = k / 5 - 1, b = (k + 1) / 5 - 1
        quad(point(i, a), point(i, b), point(j, b), point(j, a), 0.2 + i / 30, 0.2 + j / 30, k / 10, (k + 1) / 10)
      }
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
  mesh.material.emissiveNode = light.glow
  mesh.castShadow = mesh.receiveShadow = true
  scene.add(mesh)
}

// Batched kit. Split into short blocks so a camera inside the village
// doesn't draw the whole forest behind it for every shadow cascade.
function scenery(scene, low, evening, lamps) {
  const rand = rng(1731)
  const { clearance, fir, leaves, depth, wood, trunk, distantTrunk, time } = forestKit(low, {}, undefined, VILLAGE_WIND)
  const near = fir(false, low)
  const far = fir(true, low)
  const box = new T.BoxGeometry()
  const spire = new T.ConeGeometry(0.5, 1, 4).rotateY(Math.PI / 4)
  const paint = new T.MeshPhongNodeMaterial({ shininess: 15, specular: 0x171717 })
  if (!low) {
    const siding = texture(calderaMap('cedar'), uv().mul(vec2(2.7, 1.6)))
    surfaceFinish(paint, siding, attribute('siding', 'float'), true)
  }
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
  function pine(x, s, close) {
    const h = modelTreeHeight(rand, close ? MODEL_TREE_NEAR : MODEL_TREE_FAR)
    const w = h * (0.64 + 0.28 * rand())
    const base = height(s, x) - 0.32
    add(null, x, base, s, w, h, w, 0, rand() * 6.28, 0, close ? near : far, leaves)
    add(null, x, base, s, h, h, h, 0, 0, 0, close ? trunk : distantTrunk, wood)
  }

  // Stepped foundations keep the uphill doors clear of the full pitch.
  const palette = [0x9b2a27, 0xcc4023, 0xe79c33, 0x226264, 0x573225]
  const districts = []
  function cabin(x, s, yaw, tower = false) {
    const base = height(s, x)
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
  // Leave room for the market stalls, mill, cable platform and bridge.
  // No streets run through the upper shoulder or out onto the fjord.
  const setback = s => (s >= 107 && s <= 124) || (s >= 151 && s <= 261) ? 6 : 0
  const village = [
    [-1, 61, 17], [1, 89, 12], [1, 105, 25], [1, 132, 16], [-1, 142, 18],
    [-1, 163, 21], [-1, 177, 13], [1, 160, 12], [1, 178, 19, true],
    [1, 197, 14], [-1, 209, 22], [1, 227, 20], [-1, 233, 15],
    [-1, 263, 19], [1, 265, 12], [1, 302, 13], [-1, 318, 18],
    [-1, 334, 10], [-1, 350, 22],
  ]
  for (const [side, s, set, tower] of village) {
    cabin(edge(side, s) + side * set, s, -side * (0.14 + 1.12 * rand()), tower)
    if (!low && !tower && set < 16) cabin(edge(side, s) + side * (set + 15), s - 7, -side * 0.48)
  }
  for (let i = 0; i < (low ? 370 : 540); i++) {
    const side = rand() < 0.5 ? -1 : 1
    const s = -34 + rand() * (side < 0 ? 390 : 359)
    const set = 2.7 + setback(s) + 84 * rand() ** 1.58
    const x = edge(side, s) + side * set
    if (!districts.some(([a, b]) => Math.abs(a - x) < 6 && Math.abs(b - s) < 6)) pine(x, s, set < 7)
  }

  // Folded slate boulders with wind-packed snow crowns. A single
  // geometry with vertex colours keeps the white along every ridge.
  const tor = new T.IcosahedronGeometry(1, 1)
  const coords = tor.attributes.position, stone = []
  for (let i = 0; i < coords.count; i++) {
    const x = coords.getX(i), y = coords.getY(i), z = coords.getZ(i)
    const ridge = y + 0.2 * x - 0.12 * z
    const load = 0.13 * Math.sin(x * 11 - z * 4 + y) + 0.06 * Math.sin(9 * z - y * 2)
    coords.setXYZ(i, x * (1 + load), Math.min(0.76, y + load - x * 0.15), z * (1 + load))
    if (ridge > 0.28 + load) stone.push(0.9, 0.964, 1)
    else stone.push(0.065 + 0.05 * ridge, 0.112 + 0.045 * ridge, 0.18 + 0.1 * ridge)
  }
  tor.setAttribute('color', new T.Float32BufferAttribute(stone, 3))
  tor.computeVertexNormals()
  const slate = new T.MeshLambertNodeMaterial({ vertexColors: true })
  const exposed = smoothstep(0.23, 0.76, vertexColor().b).oneMinus()
  surfaceFinish(slate, texture(calderaMap('basalt'), uv().mul(vec2(3, 1.6))), exposed, !low)
  // Each rib follows the same tapered footprint as the skier deflection.
  // Overlap the slabs and keep the young spruces rooted inside the ridge.
  keepSightline(slate, max(
    smoothstep(5.8, 7.8, positionView.z.negate()),
    smoothstep(0.7, 2.8, length(positionView.xy)),
  ))
  clearance.value = 6.6
  const r = rng(501)
  for (const island of ISLANDS) {
    const { x, s, w, d } = island
    for (let j = 0; j < 25; j++) {
      const u = (j - 12) * 0.08
      const half = w * (1 - Math.abs(u))
      const v = s + d * u
      const cover = 0.28 + half * (0.55 + 0.63 * r())
      const b = height(v, x)
      add(null, x, b, v, 0.84 * half, cover, Math.min(1.95, half * 1.47), 0, 0.32 * (r() - 0.5), 0, tor, slate)
      for (const side of [-1, 1]) {
        const a = x + side * half * 0.67
        const h = half * (0.14 + r() * 0.5)
        add(null, a, height(v, a), v, 0.29 * half, h, Math.min(1.61, half * 0.53), 0, (r() - 0.5) * 0.24, 0, tor, slate)
      }
    }
    const flip = x > 0 ? 1 : -1
    for (const [offset, t, h] of [[0.1, -0.36, 6.8], [-0.28, -0.12, 8.2], [0.24, 0.1, 10], [0.04, 0.47, 5.8]]) {
      const a = x + offset * w * flip, v = s + t * d * flip
      const base = height(v, a) - 0.18
      add(null, a, base, v, h * 0.72, h, h * 0.72, 0, r() * 6.28, 0, near, leaves)
      add(null, a, base, v, h, h, h, 0, 0, 0, trunk, wood)
    }
  }
  for (const [side, start, length, size] of [
    [-1, 8, 17, 2.7], [1, 19, 16, 1.3], [-1, 43, 28, 5.4],
    [1, 56, 14, 2.5], [-1, 84, 21, 3.3], [1, 128, 9, 2],
    [-1, 272, 27, 4.3], [1, 286, 10, 2.2], [-1, 342, 18, 1.7],
  ]) {
    for (let i = 0; i < length; i++) {
      const s = start + rand() * length
      const w = size * (0.35 + rand())
      const x = edge(side, s) + side * (w * 1.3 + rand() ** 2 * 8)
      add(null, x, height(s, x), s, 0.89 * w, w * (0.53 + 1.05 * rand()), w, 0, 6.28 * rand(), 0, tor, slate)
    }
  }

  // Snow-covered skerries, clear of the playfield, fringe the bay.
  for (const [x, s, spread] of skerries) {
    for (let i = 0; i < 12; i++) {
      const w = 0.6 + 2.9 * rand()
      add(null, x + spread * (rand() - 0.5), SEA_LEVEL - 0.12, s + 6 * rand(), w, w * 0.55, w, 0, rand() * 6, 0, tor, slate)
    }
  }

  // Vanishing survey rails give way to broken stone walls and occasional
  // snow stakes. Span each segment in 3D so the post foot follows the bank.
  const pennants = []
  function fence(side, start, count, stoneWall = false) {
    const spacing = stoneWall ? 2.3 : 3.4
    let lastX, lastY
    for (let i = 0; i <= count; i++) {
      const s = start + i * spacing
      const x = edge(side, s) + side * 1.18
      const y = height(s, x)
      if (!stoneWall) {
        add(0x654632, x, y + 0.5, s, 0.26, 1.42, 0.25)
        add(snow, x, y + 1.22, s, 0.33, 0.15, 0.32)
      }
      if (i) {
        const dx = x - lastX, dy = y - lastY
        const rx = Math.atan2(dy, Math.hypot(dx, spacing)), ry = Math.atan2(-dx, spacing)
        const span = Math.hypot(dx, dy, spacing) + 0.07
        function rail(color, h, w, d) {
          add(color, x - dx * 0.5, y - dy * 0.5 + h, s - spacing * 0.5, w, d, span, rx, ry)
        }
        if (stoneWall) {
          rail(i % 2 ? 0x576579 : 0x647183, 0.23, 0.82, 0.92)
          rail(i % 2 ? 0x79879b : 0x6d7988, 0.78, 0.71, 0.34)
          rail(snow, 1.03, 0.83, 0.18)
        } else {
          rail(0x7e5335, 0.34, 0.14, 0.19)
          rail(0x97633f, 0.9, 0.14, 0.28)
          rail(snow, 1.07, 0.19, 0.09)
        }
      }
      lastX = x
      lastY = y
    }
  }
  fence(-1, -5, 4)
  fence(1, -5, 6)
  fence(-1, 33, 3)
  fence(1, 68, 7, true)
  fence(1, 104, 1)
  fence(-1, 134, 4)
  fence(1, 266, 6)
  fence(-1, 304, 8, true)
  for (const side of [-1, 1]) {
    const accents = side < 0 ? [2, 41, 73, 137, 268, 314] : [2, 43, 82, 149, 286, 320]
    for (const s of accents) {
      const x = edge(side, s) + side * 1.45
      const y = height(s, x)
      const color = side < 0 ? 0x0077ac : red
      add(blue, x, y + 1.75, s, 0.105, 3.84, 0.105)
      add(color, x, y + 3.1, s, 0.36, 1, 0.36)
      add(snow, x, y + 3.63, s, 0.44, 0.14, 0.44)
      if (s !== 2 && s !== 41 && s !== 82 && s !== 286) continue
      const group = new T.Group()
      const move = flutter(group, x, y + 2.8, s, 1.81, 0.92, { color, wind: VILLAGE_WIND })
      scene.add(group)
      pennants.push({ group, move, s })
    }
  }
  for (const { x, s } of lamps) {
    const y = height(s, x)
    add(blue, x, y + 2.1, s, 0.13, 4.6, 0.13)
    add(gold, x, y + 2.88, s, 0.19, 0.15, 0.19)
    add(blue, x, y + 3.8, s, 0.68, 0.15, 0.68)
    add(0xffd483, x, y + 4.22, s, 0.48, 0.72, 0.48, 0, 0, 0, box, glow)
    add(blue, x, y + 4.63, s, 0.78, 0.16, 0.78)
    add(snow, x, y + 4.78, s, 0.81, 0.2, 0.81)
  }
  const color = new T.Color()
  const sections = []
  for (const { geometry, material, instances, start } of groups.values()) {
    // Keep cedar off the snow, glass and metal sharing the cabin draw.
    const siding = !low && material === paint
    const batch = new T.InstancedMesh(siding ? geometry.clone() : geometry, material, instances.length)
    if (siding) {
      const weights = Float32Array.from(instances, ([, tint]) => palette.includes(tint) ? 0.83 : 0)
      batch.geometry.setAttribute('siding', new T.InstancedBufferAttribute(weights, 1))
    }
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
    for (const part of sections) part.batch.visible = part.start < s + 178 && part.start + 76 > s - 52
    time.value = t
    for (const flag of pennants) {
      const distance = flag.s - s
      flag.group.visible = distance > -42 && distance < 185
      if (flag.group.visible) flag.move(t)
    }
  }
}

export function hillside(scene, { mobile, tier, evening, reduced, light }) {
  const low = mobile || tier === 0
  const lamps = [[1, 12], [-1, 35], [1, 92], [-1, 146], [1, 266], [-1, 301], [1, 314], [-1, 330]]
    .map(([side, s]) => ({ x: edge(side, s) + side * 1.35, s }))
  const ground = street(scene, low, evening, lamps, light)
  const water = fjord(scene, evening, light)
  ramps(scene, light)
  const update = scenery(scene, low, evening, lamps)
  return (r, time) => {
    const t = reduced.matches ? 0 : time
    ground(r.s)
    water(t)
    update(t, r.s)
  }
}
