import * as T from 'three/webgpu'
import {
  attribute,
  length,
  mix,
  normalMap,
  positionGeometry,
  smoothstep,
  texture,
  uv,
  vec2,
  vec3,
} from 'three/tsl'
import { calderaMap } from '../../gpu/caldera.js'
import { freshPowder, snowCrust } from './powder.js'
import { skiPrint } from './ski-print.js'
import { chimneyPosition, ERUPT } from './chimney.js'
import { rng } from '../../alpine.js'
import { spruceCrown } from '../../forest.js'
import { cutout } from '../../gpu/cutout.js'
import { OBJECTS, SILL } from './layout.js'
import { ground, START, LIP } from './physics.js'

const { sin, cos, PI } = Math
const sides = [-1, 1]
const snow = 0xf5fbff,
  green = 0x194d41,
  brass = 0xad773f,
  iron = 0x39292a,
  red = 0x843825
const white = [993, 994, 1, 1],
  rock = [5, 5, 498, 732],
  glass = [520, 5, 498, 485]
const grain = [520, 822, 498, 148],
  check = [521, 505, 492, 299]

// One print sheet for basalt, warm glass, plaid and stained timber.
function atlas() {
  const random = rng(811)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 1024
  const c = canvas.getContext('2d')
  c.fillStyle = '#fff'
  c.fillRect(0, 0, 1024, 1024)
  // Use the packed pigment channel as a stencil. Compositing the two
  // tones once keeps the entire approach in its single atlas draw.
  function print(tag, x, y, w, h, dark, light) {
    c.save()
    c.beginPath()
    c.rect(x, y, w, h)
    c.clip()
    c.clearRect(x, y, w, h)
    c.drawImage(calderaMap(tag).image, x, y, w, h)
    c.globalCompositeOperation = 'source-in'
    c.fillStyle = light
    c.fillRect(x, y, w, h)
    c.globalCompositeOperation = 'destination-over'
    c.fillStyle = dark
    c.fillRect(x, y, w, h)
    c.restore()
  }
  print('basalt', 0, 0, 510, 748, '#3e3638', '#eee6df')
  print('walnut', 514, 816, 510, 162, '#b9947e', '#fffdf4')

  const warmth = c.createRadialGradient(794, 299, 5, 781, 284, 331)
  for (const [t, color] of [
    [0, '#fffadf'],
    [0.39, '#ffdeb2'],
    [0.83, '#bc9780'],
    [1, '#685d67'],
  ])
    warmth.addColorStop(t, color)
  c.fillStyle = warmth
  c.fillRect(514, 0, 510, 498)
  for (let i = 0; i < 4700; i++) {
    c.fillStyle = i % 2 ? '#ffffffff' : '#f3af7655'
    c.fillRect(520 + random() * 495, 488 - random() ** 4 * 474, 1 + random(), 1 + random())
  }
  c.fillStyle = '#a83822'
  c.fillRect(514, 500, 510, 309)
  for (let i = 0; i < 17; i++) {
    c.fillStyle = i % 2 ? '#58212699' : '#d6754b6a'
    c.fillRect(518 + i * 31, 500, 16, 309)
    c.fillStyle = '#ffecafad'
    c.fillRect(520 + i * 31, 500, 2, 309)
    c.fillStyle = '#5c131978'
    c.fillRect(514, 500 + i * 19, 510, 7)
    c.fillStyle = '#ffe49cb9'
    c.fillRect(514, 501 + i * 19, 510, 1)
  }
  const map = new T.CanvasTexture(canvas)
  map.name = 'Hytta · glass, carving and rock'
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 4
  return map
}

// Bake the stock pieces and the freeform drifts into the same indexed mesh.
function joinery() {
  const positions = [],
    colors = [],
    normals = [],
    uvs = [],
    lights = [],
    indices = []
  const transform = new T.Object3D(),
    normal = new T.Matrix3()
  const p = new T.Vector3(),
    tint = new T.Color()
  const box = new T.BoxGeometry()
  function part(color, x, y, s, w, h, d, tile = white, rotation = [0, 0, 0], shape = box, glow = 0) {
    const { position, normal: n, uv, color: shades } = shape.attributes
    const base = positions.length / 3
    transform.position.set(x, y, -s)
    transform.rotation.set(...rotation)
    transform.scale.set(w, h, d)
    transform.updateMatrix()
    normal.getNormalMatrix(transform.matrix)
    tint.setHex(color)
    for (let i = 0; i < position.count; i++) {
      p.fromBufferAttribute(position, i).applyMatrix4(transform.matrix)
      positions.push(p.x, p.y, p.z)
      p.fromBufferAttribute(n, i).applyNormalMatrix(normal)
      normals.push(p.x, p.y, p.z)
      if (shades) colors.push(shades.getX(i) * tint.r, shades.getY(i) * tint.g, shades.getZ(i) * tint.b)
      else colors.push(tint.r, tint.g, tint.b)
      lights.push(tint.r * glow, tint.g * glow, tint.b * glow)
      const u = uv.getX(i),
        v = uv.getY(i)
      const timber = shape === log && tile === grain
      uvs.push(
        (tile[0] + tile[2] * (timber ? v : u)) / 1024,
        1 - (tile[1] + tile[3] * (1 - (timber ? 0.5 + position.getX(i) : v))) / 1024,
      )
    }
    for (let i = 0; i < (shape.index?.count ?? position.count); i++)
      indices.push(base + (shape.index?.array[i] ?? i))
  }
  function finish(material) {
    const geo = new T.BufferGeometry()
    geo.setIndex(indices)
    for (const [name, data] of Object.entries({
      position: positions,
      color: colors,
      normal: normals,
      uv: uvs,
      glow: lights,
    }))
      geo.setAttribute(name, new T.Float32BufferAttribute(data, name === 'uv' ? 2 : 3))
    if (!material) {
      material = new T.MeshLambertNodeMaterial({ map: atlas(), vertexColors: true })
      material.emissiveNode = texture(material.map).rgb.mul(attribute('glow', 'vec3'))
    }
    const mesh = new T.Mesh(geo, material)
    mesh.name = 'Hytta · tilløp og gavl'
    mesh.receiveShadow = true
    return mesh
  }
  return { part, finish, offset: () => indices.length }
}

const lump = new T.IcosahedronGeometry(0.5, 0)
const log = new T.CylinderGeometry(0.5, 0.5, 1, 12)
const spike = new T.ConeGeometry(0.5, 1, 6)
// Fixed small-paned bays and high attic lights. The central sashes are
// independent moving parts and occupy the full opening between the jambs.
function windowBay(part, x, y, w, h, cols, rows, light) {
  part(iron, x, y, 17.51, w + 0.23, h + 0.24, 0.19, grain)
  part(0xd8b381, x, y, 17.4, w + 0.13, h + 0.13, 0.14, grain)
  part(0xffc783, x, y, 17.29, w, h, 0.105, glass, undefined, undefined, light)
  for (let i = 0; i <= cols; i++) {
    const edge = i === 0 || i === cols
    part(green, x + w * (i / cols - 0.5), y, 17.208, edge ? 0.12 : 0.068, h + 0.11, 0.08, grain)
  }
  for (let i = 0; i <= rows; i++) {
    const edge = i === 0 || i === rows
    part(green, x, y + h * (i / rows - 0.5), 17.19, w + 0.12, edge ? 0.12 : 0.068, 0.114, grain)
  }
  part(0x885032, x, y - h * 0.5 - 0.14, 17.27, w + 0.48, 0.17, 0.66, grain)
  part(snow, x, y - h * 0.5 - 0.041, 17.08, w + 0.41, 0.091, 0.33)
}

function curtain(part, side) {
  const cloth = new T.PlaneGeometry(42, 17)
  const { position, uv } = cloth.attributes
  const tie = side < 0 ? 0.34 : 0.42
  for (let i = 0; i < position.count; i++) {
    const v = uv.getY(i),
      u = uv.getX(i)
    const fold = cos(u * PI * 11 + 0.63 * sin(5 * v))
    const pinch = Math.exp(-((v - tie) ** 2) * 44)
    const width = (0.76 - 0.42 * pinch) * (side < 0 ? 0.96 : 1.08)
    const x = 5.29 + (u - 0.5) * width + side * 0.04 * sin(5 * v)
    position.setXYZ(
      i,
      side * 5.29 + (x - 5.29),
      0.34 + v * 5.57 + 0.034 * fold,
      -17.31 + 0.093 * fold * (1 - 0.64 * pinch) + 0.033 * sin(8 * v),
    )
  }
  cloth.computeVertexNormals()
  part(0xfbe7c8, 0, 0, 0, 1, 1, 1, check, undefined, cloth, 0.18)
  part(brass, side * 5.29, 0.34 + tie * 5.57, 17.285, 0.452, 0.105, 0.218, grain)
}

// A sagging set of painted boards with iron hinge straps.
function shutter(part) {
  const tilt = -0.105
  const board = (color, u, v, w, h, s) =>
    part(
      color,
      -6.38 + u * cos(tilt) - v * sin(tilt),
      3.62 + v * cos(tilt) + u * sin(tilt),
      s,
      w,
      h,
      0.094,
      grain,
      [0, 0, tilt],
    )
  for (let i = -2; i <= 2; i++) board(i % 2 ? green : 0x296050, i * 0.214, 0, 0.204, 3.08, 17.22)
  for (const dy of [-1.16, 1.16]) {
    board(0x38725e, 0, dy, 1.11, 0.17, 17.139)
    board(iron, -0.24, dy, 0.64, 0.072, 17.068)
  }
}

function porch(part) {
  // Short side veranda nestled between the drift and the right log corner.
  part(0x76462d, 8.47, 0.43, 16.31, 4.37, 0.33, 2.73, grain)
  part(snow, 8.46, 0.61, 16.26, 4.45, 0.17, 2.74)
  for (const x of [6.47, 10.41]) {
    const h = x > 10 ? 6.59 : 2.07
    part(0x754025, x, h * 0.5, 15.12, 0.26, h, 0.26, grain)
    part(green, x, 1.76, 15.12, 0.29, 0.17, 0.28)
    if (x < 10) part(snow, x, h + 0.037, 15.12, 0.32, 0.14, 0.31)
  }
  for (let i = 1; i <= 11; i++) {
    const x = 6.47 + i * 0.328
    part(0x955334, x, 1.16, 15.12, 0.137, 1.16, 0.152, grain)
    part(0xbb8053, x, 1.44, 15.12, 0.171, 0.098, 0.17)
  }
  part(0x804126, 8.44, 1.76, 15.12, 4.14, 0.16, 0.285, grain)
  part(snow, 8.44, 1.87, 15.12, 4.21, 0.103, 0.297)
  part(0x58321d, 9.78, 6.28, 15.26, 0.23, 1.94, 0.24, grain, [0, 0, 0.67])
  part(0x58321d, 10.41, 6.64, 16.35, 0.32, 0.28, 2.86, grain)
}

// From the high start the skier sees the full roof. Snow gathers in
// windrows and in the lee of the two raised roof windows.
function roofSnow(part, side, tilt) {
  const cap = new T.BoxGeometry(11.9, 0.56, 35.17, 9, 1, 30)
  const a = cap.attributes.position
  const station = side > 0 ? 34 : 29
  for (let i = 0; i < a.count; i++) {
    const u = a.getX(i) * side
    const s = 33.68 - a.getZ(i)
    if (a.getY(i) < 0) continue
    const wind = sin(1.14 * s + u * 0.31) + cos(2.34 * s - 0.63 * u) + sin(0.91 * u + s * 0.44)
    const drift = 0.35 * Math.exp(-0.31 * ((s - station - 2) ** 2 + u ** 2))
    a.setY(i, a.getY(i) + (0.11 * wind + drift) * ease(s, 16, 20) * ease(u, -5.95, -3))
  }
  cap.computeVertexNormals()
  part(snow, side * 5.59, 8.87, 33.68, 1, 1, 1, white, tilt, cap)
  const pane = (color, u, v, s, w, h, d, tile = white, glow = 0, shape) => {
    const x = side * (5.59 + (u + 0.3 * v) / Math.hypot(1, 0.3))
    const y = 8.87 + (v - 0.3 * u) / Math.hypot(1, 0.3)
    part(color, x, y, station + s, w, h, d, tile, tilt, shape, glow)
  }
  pane(0x995c3d, 0, 0.34, 0, 1.85, 0.65, 2.75, grain)
  pane(0xffc27c, 0, 0.68, 0, 1.55, 0.07, 2.47, glass, 1.62)
  pane(green, 0, 0.72, 0, 0.086, 0.075, 2.52)
  for (const end of sides) {
    pane(green, 0, 0.72, end * 0.42, 1.62, 0.075, 0.073)
    pane(green, end * 0.84, 0.7, 0, 0.12, 0.09, 2.69)
    pane(snow, 0, 0.7, end * 1.3, 1.94, 0.15, 0.28)
    pane(snow, end * 0.96, 0.49, side * 0.08, 0.77, 0.59, 3.65, white, 0, lump)
    pane(snow, 0, 0.41, end * 1.47, 3.01, 0.69, 1.32, white, 0, lump)
  }
}

// The cap seats 10 mm into the painted beam. Keep the crown below the
// gameplay sill across the opening, with deeper drifts beyond the jambs.
export function sillSnow(random) {
  const sill = new T.PlaneGeometry(1, 1, 102, 8)
  const { position, uv } = sill.attributes
  // Keep the four original corner samples independent of subdivision,
  // so changing this mesh never moves the woodpile or the forest floor.
  const loads = Array.from({ length: 4 }, random)
  const depths = Array.from({ length: 4 }, random)
  const { lerp } = T.MathUtils
  const blend = (a, u, v) => lerp(lerp(a[0], a[1], u), lerp(a[2], a[3], u), v)
  for (let i = 0; i < position.count; i++) {
    const u = uv.getX(i)
    const x = (u - 0.5) * 10.72
    const v = uv.getY(i)
    const angle = v * PI
    const load = 0.051 + 0.12 * ease(Math.abs(x), 5, 5.3) + 0.009 * sin(x * 4) + 0.005 * cos(9 * x)
    const depth = 0.581 + 0.009 * sin(3 * x) + 0.006 * cos(9.5 * x)
    const height = load + 0.005 * blend(loads, u, v)
    const radius = depth + 0.01 * blend(depths, u, v)
    position.setXYZ(i, x, SILL - 0.07 + sin(angle) * height, -17.66 + radius * cos(angle))
  }
  sill.computeVertexNormals()
  return sill
}

function facade(part, random) {
  const fir = [0xb26336, 0xa04b27, 0x99512e, 0xba6033, 0xc77840]
  const wood = () => fir[Math.floor(random() * fir.length)]
  const lay = [0, 0, PI / 2]
  part(0x582718, 0, 6.54, 17.9, 20, 1.06, 0.36)
  for (let i = 0; i < 11; i++) {
    const y = 6.18 + i * 0.36
    const span = Math.min(20.65, ((10.28 - y) * 2) / 0.3)
    part(wood(), 0, y, 17.83, 0.435, span, 0.53, grain, lay, log)
  }
  for (const side of sides) {
    part(0x50251a, side * 7.6, 2.9, 17.9, 4.96, 6.28, 0.34)
    for (let i = 0; i < 17; i++) {
      const y = 0.06 + 0.36 * i
      part(wood(), 7.7 * side, y, 17.83, 0.438, 5.25, 0.55, grain, lay, log)
      part(wood(), 9.87 * side, y + 0.18, 17.79, 0.46, i % 2 ? 1.5 : 1.08, 0.46, grain, [PI / 2, 0, 0], log)
      part(
        0xffb873,
        9.87 * side,
        y + 0.18,
        i % 2 ? 17.026 : 17.236,
        0.35,
        0.03,
        0.35,
        white,
        [PI / 2, 0, 0],
        log,
      )
    }
    windowBay(
      part,
      side * 8.12,
      3.62,
      side < 0 ? 2.36 : 2.84,
      3.02,
      side < 0 ? 2 : 3,
      3,
      side < 0 ? 1.84 : 2.36,
    )
    part(green, side * 4.99, 3.16, 17.8, 0.38, 6.12, 0.61, grain)
    part(0x487763, side * 4.85, 3.12, 17.47, 0.07, 5.81, 0.066, grain)
    curtain(part, side)

    // Snow-laden bargeboards, with thin icicles in the sheltered eaves.
    const tilt = [0, 0, -side * Math.atan(0.3)]
    const roof = (color, y, s, h, d, tile) => part(color, 5.59 * side, y, s, 11.9, h, d, tile, tilt)
    roof(0x48251d, 8.46, 33.68, 0.37, 35, grain)
    roofSnow(part, side, tilt)
    roof(red, 8.44, 16.15, 0.4, 0.21, grain)
    roof(0xba8758, 8.46, 16.018, 0.091, 0.08)
    for (let i = 0; i < 28; i++) {
      const u = 0.2 + i * 0.4,
        y = 10.12 - 0.3 * u
      part(snow, side * u, y + 0.3, 16.09, 0.97, 0.29 + random() * 0.28, 0.55, white, tilt, lump)
      if (random() < 0.52) {
        const len = 0.19 + random() * 0.56
        part(0xb4daff, side * u, y + 0.1 - len / 2, 15.995, 0.114, len, 0.14, white, [PI, 0, 0], spike, 0.16)
      }
    }
    for (let i = 1; i <= 5; i++) {
      const u = side * (2.14 + i * 1.61)
      part(0x73361d, u, 9.65 - 0.3 * Math.abs(u), 16.97, 0.36, 0.41, 1.68, grain)
    }
  }
  part(0x61341b, 0, -0.42, 17.92, 20.4, 1.01, 0.75, grain)
  for (const y of [0.06, 0.42]) part(0x733a21, 0, y, 17.83, 0.438, 10.25, 0.55, grain, lay, log)
  part(green, 0, SILL - 0.175, 17.66, 10.8, 0.23, 1.07, grain)
  part(0x487763, 0, SILL - 0.15, 17.11, 10.6, 0.05, 0.05)
  part(snow, 0, 0, 0, 1, 1, 1, white, undefined, sillSnow(random))
  // A single line of fixed lights continues the rhythm of the side bays.
  part(green, 0, 6, 17.73, 10.23, 0.2, 0.64, grain)
  part(0x487763, 0, 5.96, 17.39, 10.26, 0.058, 0.087)
  for (let j = -1; j <= 1; j++) {
    windowBay(part, j * 3.2, 6.552, 3.035, 0.681, 3, 1, 1.17 + j * 0.23)
  }
  windowBay(part, -0.62, 8.181, 2.21, 1.43, 3, 2, 1.45)
  shutter(part)
  porch(part)
  // Birch rounds stacked below the left-hand shutter, with cut ends
  // facing the hill and a cap of fresh powder on the top course.
  const round = new T.CylinderGeometry(0.5, 0.5, 1, 7)
  for (let row = 0; row < 6; row++) {
    const y = 0.16 + row * 0.18
    for (let i = 0; i < 10 - row; i++) {
      const x = -6.5 + (i + row * 0.5 - 4.5) * 0.207
      const s = 16.51 + 0.12 * random()
      const d = 0.192 + 0.018 * random()
      const turn = [PI / 2, random(), 0]
      part(wood(), x, y, s, d, 0.53, d, grain, turn, round)
      part(0xe4b675, x, y, s - 0.268, d * 0.84, 0.012, d * 0.84, white, turn, round)
      if (!i || i === 9 - row || row === 5)
        part(snow, x, y + 0.102, s, 0.31, 0.097, 0.65, white, undefined, lump)
    }
  }
}

// Wrap mill marks around the pipe with the height coordinate following
// the rolled lip over its top edge and into the soot-darkened lining.
function weatheredSteel(map) {
  const material = new T.MeshStandardNodeMaterial({ vertexColors: true, metalness: 0.62 })
  const radius = length(positionGeometry.xz)
  const v = positionGeometry.y.sub(radius)
  const stains = texture(map, vec2(uv().x.mul(4), v.mul(0.62)))
  const scratches = texture(calderaMap('steel'), vec2(uv().x.mul(3), v.mul(1.6)))
  const wear = stains.b.mul(0.34).add(scratches.a.mul(0.66))
  const soot = smoothstep(0.251, 0.275, radius).oneMinus().mul(0.45)
  material.normalNode = normalMap(vec3(scratches.rg, 1), vec2(0.85))
  material.roughnessNode = scratches.b.add(soot).min(1)
  material.colorNode = mix(vec3(0.5, 0.52, 0.59), vec3(1.19, 1.24, 1.4), smoothstep(0.2, 0.8, wear)).mul(
    soot.oneMinus(),
  )
  return material
}

// Keep the mouth in the same coordinates as the flight. The skier passes
// through a 49 cm clear bore, including below the snowy cap.
function chimney(stone, map) {
  const { x, y, z } = chimneyPosition(ERUPT, new T.Vector3())
  const course = (tint, h, w, d, offset) => {
    for (const side of sides) {
      const wall = (w - 0.52) / 2,
        back = (d - 0.52) / 2
      stone(tint, x, y + offset, -z + side * (0.26 + back / 2), w, h, back, rock)
      stone(tint, x + side * (0.26 + wall / 2), y + offset, -z, wall, h, 0.52, rock)
    }
  }
  course(0xb9a89b, 2.83, 1.07, 1.14, -1.89)
  for (let i = 0; i < 6; i++) course(i % 2 ? 0xd5c2b8 : 0xb9a89b, 0.29, 1.12, 1.19, -2.46 + 0.32 * i)
  course(0x746f72, 0.18, 1.31, 1.37, -0.47)
  stone(snow, x, y - 2.28, -z - 0.1, 2.69, 0.97, 3.53, white, [0, 0, -0.29], lump)
  stone(0x030303, x, y - 1.53, -z, 0.54, 0.08, 0.54)

  const { part, finish } = joinery()
  const turn = (color, profile) => {
    const shape = new T.LatheGeometry(
      profile.map(([r, h]) => new T.Vector2(r, h)),
      64,
    )
    part(color, 0, 0, 0, 1, 1, 1, [0, 0, 1024, 1024], undefined, shape)
  }
  // Rolled rim, soot-darkened liner, raised seams and a riveted storm collar.
  turn(0x424445, [
    [0.298, -0.47],
    [0.298, -0.028],
  ])
  turn(0x8f989e, [
    [0.298, -0.028],
    [0.305, -0.025],
    [0.307, -0.018],
    [0.302, -0.01],
    [0.263, -0.001],
    [0.254, 0],
    [0.248, -0.004],
    [0.245, -0.012],
    [0.245, -0.019],
  ])
  turn(0x0c0909, [
    [0.245, -0.019],
    [0.245, -1.5],
  ])
  turn(0x67696b, [
    [0.297, -0.25],
    [0.319, -0.247],
    [0.32, -0.24],
    [0.305, -0.227],
    [0.305, -0.179],
    [0.301, -0.175],
    [0.298, -0.175],
  ])
  turn(0x777473, [
    [0.298, -0.09],
    [0.302, -0.087],
    [0.302, -0.082],
    [0.298, -0.079],
  ])
  for (let j = 0; j < 12; j++) {
    const a = (j * PI) / 6
    part(
      0xb7b5ad,
      0.307 * sin(a),
      -0.204,
      -0.307 * cos(a),
      0.014,
      0.012,
      0.014,
      white,
      [PI / 2, a, 0, 'YXZ'],
      log,
    )
  }
  const flue = finish(weatheredSteel(map))
  flue.position.set(x, y, z)
  flue.name = 'Hytta · skorstein'

  // Wind-blown powder curls over the square coping but melts near the pipe.
  const segments = 80
  const cap = new T.PlaneGeometry(1, 1, segments, 7)
  const { position, uv } = cap.attributes
  const color = []
  for (let i = 0; i < position.count; i++) {
    const a = uv.getX(i) * 2 * PI
    const dx = sin(a),
      dz = cos(a)
    const reach = 0.698 / (dx ** 8 + dz ** 8) ** (1 / 8)
    const gust = 0.035 * sin(3 * a) + 0.018 * cos(6 * a) + 0.008 * sin(17 * a) + 0.005 * cos(29 * a)
    const [r, h, shade] = [
      [0.297, -0.391, 0.26],
      [0.328, -0.348 + gust * 0.44, 0.43],
      [0.376, -0.279 + gust, 0.71],
      [0.29 + reach * 0.35, -0.211 + gust, 0.97],
      [reach * 0.92, -0.24 + gust, 1],
      [reach + gust * 0.3, -0.285 + gust, 0.93],
      [reach + 0.01, -0.364 + gust * 0.58, 0.76],
      [reach * 0.92, -0.41 + gust * 0.5, 0.5],
    ][Math.floor(i / (segments + 1))]
    position.setXYZ(i, r * dx, h, r * dz)
    color.push(shade * 0.91, shade, Math.sqrt(shade) * 1.08)
  }
  cap.computeVertexNormals()
  cap.setAttribute('color', new T.Float32BufferAttribute(color, 3))
  stone(snow, x, y, -z, 1, 1, 1, white, undefined, cap)
  return flue
}

// The collision surface continues into the woods, with deeper drifts on
// the lee side of the rock outcrops. No seam at the limit of steering.
const ease = T.MathUtils.smoothstep
const snowman = OBJECTS.find((o) => o.kind === 'snowman')
function bank(s, x) {
  const d = Math.max(0, Math.abs(x) - 4.65)
  const shoulder = ease(d, 0, 1.7)
  const drift =
    0.58 + 0.24 * sin(s * 1.18 + x * 0.39) + 0.15 * cos(x * 2.2 - s * 0.79) + 0.24 * sin(s * 0.54 - x * 0.7)
  const ridge = 0.16 * sin(s * 2.7 + x * 1.9) * cos(s * 0.57 + x * 0.92)
  const apron = ground(s, T.MathUtils.clamp(x, -5, 5))
  // Vary the height and width of the wooded shoulders independently.
  // The wind scours one flank while the opposite bank curls into the run.
  if (s <= LIP) {
    const swell = ease(-s, 0, 9) * (0.55 + 0.64 * sin(0.32 * s + 0.14 * x) + 0.28 * cos(x + 0.48 * s))
    return apron + shoulder * (drift + ridge + swell - 0.1 * d)
  }
  // Continue past the cabin on both sides, keeping the slab below the floor.
  const valley = -0.3 + ease(d, 5.8, 9) * (drift + ridge - 0.1 * d) - 0.15 * Math.max(0, s - 44)
  if (s >= 18) return valley
  // Round over the cornice into a powder hollow outside the window.
  // Vary the reach of the overhang across the slope.
  const width = 0.91 + 0.28 * sin(x * 1.6) + 0.19 * cos(x * 0.68) + 0.08 * cos(3 * x)
  const drop = ease(s, LIP + width * 0.23, LIP + width * 1.37)
  // Follow the pitch of the last ski contact into a rounded, uneven crest.
  const crown = 0.31 * (s - LIP) * Math.exp(-4 * ((s - LIP) / width) ** 2)
  const basin = 0.62 + 0.13 * sin(x * 1.43 + s * 0.82) + 0.05 * cos(2 * s - 2.25 * x)
  const dip = drop * basin * (1 - 0.7 * ease(s, 15.5, 18)) * (1 - shoulder)
  const base = apron + shoulder * (drift + ridge - 0.1 * d) + crown - dip
  // The snowman sits on a pile of powder beside the open sash.
  const r = Math.hypot(x - snowman.x, (s - snowman.s) * 0.91)
  const mound = T.MathUtils.lerp(base, Math.max(base, snowman.y - 0.035 * r * r), 1 - ease(r, 0.53, 1.62))
  return T.MathUtils.lerp(mound, valley, ease(s, 17.35, 18))
}

function slope(part, random, wells, compact, map) {
  const stones = outcrops(part, random, compact)
  // Keep height error below 1.3 mm under the 20 cm ski, then widen
  // the cells outside the steering corridor. Sample the lip exactly.
  const center = 18
  const fringe = compact ? 16 : 21
  const nx = 2 * (center + fringe)
  const stations = []
  for (let i = 24; i > 0; i--) stations.push(18 + i * (0.45 + i * 0.12))
  for (let i = 18 * 7; i >= (START - 1) * 7; i--) stations.push(i / 7)
  for (let s = START - 1.5; s > START - 13; s -= 0.5) stations.push(s)
  const ns = stations.length - 1
  const geo = new T.PlaneGeometry(1, 1, nx, ns)
  const { position } = geo.attributes
  const color = [],
    spill = []
  for (let i = 0; i < position.count; i++) {
    const j = (i % (nx + 1)) - nx / 2
    const over = Math.max(0, Math.abs(j) - center)
    const x = j / 6 + Math.sign(j) * (over * 0.1 + 24 * (over / fringe) ** 3 + 66 * (over / fringe) ** 10)
    const s = stations[Math.floor(i / (nx + 1))]
    let y = bank(s, x)
    const edge = ease(Math.abs(x), 3.5, 8)
    let shade = 0
    for (const tree of wells) {
      const ds = tree.s - s
      if (ds > 11 || ds < -5) continue
      const dx = x - tree.x
      const r2 = dx * dx + ds * ds
      if (r2 < 22) {
        y -= 0.41 * Math.exp(-r2 * 1.34) * ease(Math.abs(x), 4.55, 5.4)
        shade += 0.38 * Math.exp(-r2 * 0.24) + 0.28 * Math.exp(-r2 * 1.3)
      }
      // Compact views keep the baked estimate. Full crowns intercept
      // the key light directly, so only keep their contact hollows.
      if (compact && dx > 0 && dx < tree.height * 1.48 && tree.x < 0) {
        const across = ds - 0.5 * dx + 0.13 * sin(6 * dx + tree.s)
        const falloff = 1 - dx / (tree.height * 1.48)
        const bough = 1.05 + 0.78 * sin(3.4 * dx - tree.s + 0.7 * across)
        shade += 0.37 * Math.sqrt(falloff) * Math.exp((-across * across) / (0.18 + bough * falloff))
      }
    }
    if (edge > 0) {
      for (const stone of stones) {
        const q = ((x - stone.x) ** 2 + (s - stone.s) ** 2) / stone.w ** 2
        if (q > 4) continue
        y += stone.h * 0.21 * Math.exp(-q * 1.8) * ease(Math.abs(x), 4.55, 5.4)
        shade += 0.44 * Math.exp(-q * 2.3)
      }
    }
    position.setXYZ(i, x, y, -s)
    // Cool skylight in the hollows, warm bounce below the casement leaves.
    const lamp = Math.exp(-((Math.abs(x) - 8.12) ** 2 + (s - 16.7) ** 2) * 0.51)
    const door = Math.exp(-((s - 17.35) ** 2 * 0.46 + x * x * 0.04))
    spill.push(0.31 * lamp + 0.14 * door)
    const exposure = Math.max(0.32, 1 - shade * 1.38 - 0.17 * edge)
    const relief = 0.056 * sin(x * 3 + s * 0.82) * sin(s * 4.3) + 0.033 * sin(s * 11 - x * 4)
    color.push((0.87 + relief) * exposure, (0.94 + relief) * exposure, 1.03 * Math.sqrt(exposure))
  }
  geo.setAttribute('color', new T.Float32BufferAttribute(color, 3))
  geo.setAttribute('spill', new T.Float32BufferAttribute(spill, 1))
  geo.computeVertexNormals()
  const print = skiPrint()
  const mesh = new T.Mesh(geo, freshPowder(map, compact, print.map))
  mesh.name = 'Hytta · fokksnø'
  mesh.receiveShadow = true
  // The distant snow shares the exact edge vertices and normals of the
  // close grid. Step over two rows at a time, except around the cornice.
  const apron = stations.findIndex((s) => s <= LIP - 2)
  const far = new T.BufferGeometry()
  for (const [name, value] of Object.entries(geo.attributes)) far.setAttribute(name, value)
  const indices = Array.from(geo.index.array.subarray(0, apron * nx * 6))
  const stride = 3
  for (let row = apron; row + stride <= ns; row += stride) {
    for (let i = 0; i < nx; i++) {
      const a = row * (nx + 1) + i
      const b = a + stride * (nx + 1)
      indices.push(a, b, a + 1, b, b + 1, a + 1)
    }
  }
  far.setIndex(indices)
  const distant = new T.Mesh(far, mesh.material)
  distant.receiveShadow = true
  mesh.add(distant)
  function crop(behind, run) {
    print.update(run)
    let rows = ns
    while (rows > 0 && stations[rows - 1] < behind) rows--
    let coarse = 0
    while (apron + (coarse + 1) * stride < rows && stations[apron + (coarse + 1) * stride] > behind + 14)
      coarse++
    const split = coarse ? apron + stride * coarse : 0
    distant.visible = coarse > 0
    far.setDrawRange(0, (apron + coarse) * nx * 6)
    geo.setDrawRange(split * nx * 6, (rows - split) * nx * 6)
  }
  return { mesh, crop }
}

// Distorted granite and its smoother cornice share the same basic outline.
function outcrops(part, random, compact) {
  const stones = []
  const twig = new T.CylinderGeometry(0.19, 0.5, 1, 5, 1, true)
  const locations = [
    [-5.8, 1.1, 1.65],
    [6.1, 2.2, 1.94],
    [-6.25, 6.3, 2.46],
    [5.63, 7.82, 1.52],
    [7.37, 9.2, 2.24],
    [-5.75, 11.45, 1.55],
    [8.25, 12.7, 1.96],
    [-8.17, 14.9, 2.78],
    [5.96, -4.1, 2.04],
    [-6.69, -8.3, 3.15],
    [-5.57, -11.1, 1.26],
    [6.31, -16.6, 2.54],
    [5.49, -18.2, 1.22],
    [-5.88, -23.4, 1.86],
    [6.75, -29.5, 3.29],
    [-6.11, -34.9, 2.07],
    [5.83, -37.1, 1.65],
  ]
  for (const [cx, cs, span] of locations) {
    const sign = Math.sign(cx)
    for (let k = 0; k < (compact ? 3 : 5); k++) {
      const w = span * (k === 0 ? 1 : 0.19 + random() * 0.4)
      const h = w * (0.48 + random() * 0.32)
      const x = cx + (k === 0 ? 0 : (random() - 0.33) * sign * 0.67)
      const s = cs + (k === 0 ? 0 : (k % 2 ? 1 : -1) * span * (0.31 + random() * 0.39))
      const y = bank(s, x) + h * 0.08
      const tilt = [random() * 0.18, random() * 0.71, random() * 0.42 - 0.21]
      const seed = random() * 30
      stones.push({ x, s, w, h })
      for (const cap of [false, true]) {
        const fine = !compact && w > 1.2
        const shape = new T.SphereGeometry(0.5, fine ? 11 : 8, fine ? 7 : 5)
        const a = shape.attributes.position
        for (let i = 0; i < a.count; i++) {
          const u = a.getX(i),
            v = a.getY(i),
            z = a.getZ(i)
          const dent = sin((u + z) * 8 + seed) * cos(v * 7 + u * 5 - seed)
          const scale = 1 + dent * (cap ? 0.063 : 0.16)
          const round = (t) => Math.sign(t) * Math.abs(t) ** (cap ? 0.83 : 0.65)
          a.setXYZ(i, 0.5 * round(2 * u) * scale, 0.5 * round(2 * v) * scale, 0.5 * round(2 * z) * scale)
        }
        shape.computeVertexNormals()
        if (cap) part(0xe6f4ff, x - 0.02, y + h * 0.39, s, w * 1.04, h * 0.78, w * 0.88, white, tilt, shape)
        else part(0x868b98, x, y, s, w, h, w * 0.85, rock, tilt, shape)
      }
    }
    // The tips of the birches emerge in small ragged clumps.
    for (let i = 0; i < 2; i++) {
      const startX = cx - sign * (0.17 + random() * 0.31)
      const startS = cs + span * (random() - 0.5) * 1.62
      for (let shoot = 0; shoot < 3; shoot++) {
        let x = startX + random() * 0.09,
          s = startS + random() * 0.11,
          y = bank(s, x) - 0.2
        let lean = (random() - 0.5) * 1.61
        const step = 0.13 + 0.12 * random()
        for (let n = 0; n < 3; n++) {
          const dx = -sin(lean) * step,
            dy = cos(lean) * step
          const w = 0.035 - 0.008 * n
          part(0x533832, x + dx * 0.5, y + dy * 0.5, s, w, step + 0.019, w, white, [0, 0, lean], twig)
          x += dx
          y += dy
          if (n === 1) {
            const branch = lean + (random() > 0.5 ? 0.57 : -0.63)
            part(
              0x684535,
              x - sin(branch) * step * 0.49,
              y + cos(branch) * step * 0.49,
              s,
              0.021,
              step,
              0.021,
              white,
              [0, 0, branch],
              twig,
            )
            if (random() > 0.6) part(snow, x, y + 0.011, s, 0.082, 0.042, 0.045, white, undefined, lump)
          }
          lean += random() * 0.84 - 0.42
        }
      }
    }
  }
  return stones
}

// All the needle cutouts share one draw, keeping alpha testing off the
// opaque architecture. Taper each trunk into the last whorl of shoots.
function firs(part, compact, wells) {
  const { geometry, map, normalMap } = spruceCrown(compact)
  const needles = new T.MeshLambertNodeMaterial({
    map,
    normalMap,
    normalScale: new T.Vector2(0.35, 0.35),
    side: T.DoubleSide,
    vertexColors: true,
    alphaTest: 0.34,
  })
  cutout(needles)
  const rows = compact ? 2 : 3
  const random = rng(602)
  function plant(x, s, height, clearance = 5.1) {
    const width = Math.min(
      height * (0.82 + random() * 0.34),
      (Math.abs(x) - clearance) * 2.25,
      s < 18 ? (17.6 - s) * 2.35 : Infinity,
    )
    wells.push({ x, s, height, width, yaw: random() * PI * 2, depth: width * (0.85 + random() * 0.19) })
  }
  for (let row = 0; row < rows; row++) {
    for (const side of sides) {
      for (let j = 0; j < 4; j++) {
        const s = 2.1 + j * 3.95 + random() * 1.25 - row * 0.53
        const x = side * (8.2 + random() * 1.85 + row * 3.75 + (j === 3 ? 1.9 : 0))
        const height = (row === 0 && j === 2 ? 4 : 6.3) + row * 1.45 + random() * 3.3
        plant(x, s, height, 5.45)
      }
    }
  }
  // Alternate wider glades with young firs crowding the edges of the chute.
  for (const side of sides) {
    for (let i = 0; i < 11; i++) {
      const s = -1.7 - i * 3.8 + (random() - 0.5) * 2.1
      const x = 7.35 + random() * 2.5 + side * sin(0.39 * s)
      plant(side * x, s, 6.4 + random() * 4.7)
      if (i % 3 === (side > 0 ? 0 : 1)) plant(side * 5.98, s - 1.7, 2.2 + random() * 1.2)
      if (!compact && i % 2 === 0) plant(side * (x + 4.5), s - 1.3, 10 + random() * 4.5)
    }
    for (let i = 0; i < (compact ? 5 : 9); i++) {
      plant(side * (15.8 + 9 * random()), 19 + i * 4.5, 8 + random() * 6, 11.6)
    }
  }
  // Order crowns from the valley up to cheaply skip those behind the lens.
  wells.sort((a, b) => b.s - a.s)
  const trees = new T.InstancedMesh(geometry, needles, wells.length)
  trees.name = 'Hytta · snøtunge graner'
  trees.receiveShadow = true
  const trunk = new T.CylinderGeometry(0.004, 0.024, 1, 7, 1, true)
  const transform = new T.Object3D()
  wells.forEach(({ x, s, height, width, depth, yaw }, i) => {
    const y = bank(s, x) - 0.39
    part(0x614138, x, y + height * 0.46, s, height, height * 0.99, height, grain, undefined, trunk)
    transform.position.set(x, y, -s)
    transform.rotation.y = yaw
    transform.scale.set(width, height, depth)
    transform.updateMatrix()
    trees.setMatrixAt(i, transform.matrix)
  })
  trees.computeBoundingSphere()
  return trees
}

// A Norwegian spruce drops long narrow cones. Build them on their side,
// with whorls of overlapping scales partly buried in the snow. Fallen
// twigs lie flat while shoots emerge only beyond the steering corridor.
function forestFloor(material) {
  const { part, finish, offset } = joinery()
  const random = rng(953)
  // The thin, exposed tips catch more diffuse light than the dark scales
  // pressed against the cone. Only the start-line cone needs this detail.
  const bract = new T.SphereGeometry(0.5, 8, 4)
  const edge = []
  const skin = bract.attributes.position
  for (let i = 0; i < skin.count; i++) {
    const tip = ease(skin.getZ(i), 0.18, 0.5)
    edge.push(0.63 + 1.3 * tip, 0.59 + 1.6 * tip, 0.55 + 1.8 * tip)
    skin.setX(i, skin.getX(i) * (0.86 + 0.37 * tip))
  }
  bract.setAttribute('color', new T.Float32BufferAttribute(edge, 3))
  bract.computeVertexNormals()
  const smallBract = new T.SphereGeometry(0.5, 4, 2)
  const twig = new T.CylinderGeometry(0.22, 0.5, 1, 5, 1, true)
  const needle = new T.ConeGeometry(0.5, 1, 3, 1, true)
  const axis = new T.Vector3(0, 1, 0)
  const dir = new T.Vector3(),
    q = new T.Quaternion(),
    rotation = new T.Euler()
  const contacts = []
  function contact(x, s, yaw, w, d) {
    const pitch = Math.atan((ground(s + 0.04, x) - ground(s - 0.04, x)) / 0.08)
    const roll = Math.atan((ground(s, x + 0.04) - ground(s, x - 0.04)) / 0.08)
    const frame = new T.Quaternion().setFromEuler(new T.Euler(pitch, yaw, roll, 'XZY'))
    const pos = new T.Vector3(x, ground(s, x) + 0.0024, -s)
    contacts.push(new T.Matrix4().compose(pos, frame, new T.Vector3(w, 1, d)))
    return frame
  }
  function rod(color, x, y, s, dx, dy, ds, radius, shape = twig) {
    const length = dir.set(dx, dy, -ds).length()
    rotation.setFromQuaternion(q.setFromUnitVectors(axis, dir.normalize()))
    part(color, x + dx / 2, y + dy / 2, s + ds / 2, radius, length, radius, white, rotation, shape)
  }

  function cone(x, s, yaw, size) {
    const h = ground(s, x) + size * 0.007
    const frame = contact(x, s, yaw, 0.115 * size, 0.185 * size)
    const p = new T.Vector3()
    const tilt = new T.Quaternion()
    const close = s < START + 1
    const count = close ? 8 : 6
    const rings = close ? 9 : 7
    part(
      0x43261b,
      x,
      h,
      s,
      0.026 * size,
      0.026 * size,
      0.1 * size,
      white,
      rotation.setFromQuaternion(frame),
      bract,
    )
    for (let i = 0; i < rings; i++) {
      const u = (i + 0.5) / rings
      const w = Math.pow(sin(PI * u), 0.43) * (1.12 - 0.32 * u)
      for (let j = 0; j < count; j++) {
        const a = ((j + i * 0.46) * 2 * PI) / count
        p.set(-sin(a) * 0.014 * w, cos(a) * 0.014 * w, (u - 0.5) * 0.1)
          .multiplyScalar(size)
          .applyQuaternion(frame)
        if (h + p.y < ground(s - p.z, x + p.x) - 0.003) continue
        tilt.setFromEuler(rotation.set(-0.44 - random() * 0.24, 0, a, 'ZXY')).premultiply(frame)
        const color = random() < 0.3 ? 0xc08c5f : random() < 0.5 ? 0x854b2a : 0xa26842
        part(
          color,
          x + p.x,
          h + p.y,
          s - p.z,
          (size * w * 0.119) / count,
          size * 0.006,
          size * 0.021,
          white,
          rotation.setFromQuaternion(tilt),
          close ? bract : smallBract,
        )
      }
    }
  }

  function sprig(x, s, yaw, length) {
    const dx = length * cos(yaw),
      ds = length * sin(yaw)
    const h = ground(s, x) + 0.002
    const dy = ground(s + ds, x + dx) - h + 0.004
    contact(x + dx / 2, s + ds / 2, yaw, length * 1.7, 0.06)
    rod(0x633822, x, h, s, dx, dy, ds, 0.004)
    const n = s < START + 1 ? 120 : 64
    for (let i = 0; i < n; i++) {
      const t = (i + random()) / n
      const a = yaw + (i % 2 ? 1 : -1) * (0.44 + 0.95 * random())
      const span = (0.012 + random() * 0.011) * (1 - t ** 4 * 0.5)
      rod(
        random() > 0.5 ? 0x497745 : 0x204937,
        x + t * dx,
        h + t * dy,
        s + t * ds,
        span * cos(a),
        (random() - 0.24) * span,
        span * sin(a),
        0.0025,
        needle,
      )
    }
  }

  // Scale cues at rest, within the close lens even on narrow phones.
  const sections = [{ s: START, first: 0 }]
  cone(0.107, START + 0.073, -1.13, 0.9)
  sprig(-0.152, START + 0.052, 0.69, 0.102)
  sprig(-0.152, START + 0.052, -0.38, 0.075)
  sprig(-0.152, START + 0.052, 1.41, 0.068)
  for (let s = START + 0.9; s < LIP - 0.8; s += 0.53 + random() * 1.1) {
    sections.push({ s, first: offset() })
    const side = random() > 0.5 ? 1 : -1
    const x = side * (0.23 + random() * 2.24)
    // Keep raised objects beyond the outside ski edge at full lock.
    const verge = side * 2.84 + x * 0.045
    if (random() < 0.16) cone(verge, s, random() * PI, 0.75 + 0.26 * random())
    else if (random() < 0.38) sprig(verge, s, random() * PI, 0.073 + random() * 0.074)
    for (let j = 0; j < 6; j++) {
      const px = x + random() * 0.35 - 0.175,
        ps = s + random() * 0.35
      const a = random() * PI,
        d = 0.016 + 0.019 * random()
      const dx = d * cos(a),
        ds = d * sin(a)
      const h = ground(ps, px)
      rod(j % 2 ? 0x5e572a : 0x845431, px, h + 0.001, ps, dx, ground(ps + ds, px + dx) - h, ds, 0.002, needle)
      if (j % 2) part(snow, px, h, ps, d * 0.65, d * 0.37, d * 0.6, white, undefined, lump)
    }
    const bankX = side * (2.96 + random() * 0.93)
    const y = ground(s, bankX)
    for (let i = 0; i < 3; i++) {
      const h = 0.09 + random() * 0.24,
        dx = (random() - 0.5) * 0.33
      const ds = (random() - 0.5) * 0.18
      rod(0x653a2a, bankX, y - 0.045, s, dx, h, ds, 0.011)
      rod(
        0x9d5533,
        bankX + 0.68 * dx,
        y - 0.045 + h * 0.68,
        s + 0.68 * ds,
        -dx * 0.41,
        h * 0.29,
        ds * 0.3,
        0.005,
      )
      if (!i)
        part(
          snow,
          bankX + 0.65 * dx,
          y - 0.032 + h * 0.68,
          s + 0.7 * ds,
          0.056,
          0.026,
          0.042,
          white,
          undefined,
          lump,
        )
    }
  }
  const mesh = finish(material)
  const total = mesh.geometry.index.count
  mesh.name = 'Hytta · kongler og granbar'
  const shade = new T.MeshBasicNodeMaterial({ color: 0x142845, transparent: true, depthWrite: false })
  shade.opacityNode = smoothstep(0.04, 0.5, length(uv().sub(0.5)))
    .oneMinus()
    .mul(0.63)
  const shadows = new T.InstancedMesh(new T.PlaneGeometry().rotateX(-PI / 2), shade, contacts.length)
  contacts.forEach((matrix, i) => shadows.setMatrixAt(i, matrix))
  mesh.add(shadows)
  // Only submit the immediate few metres of fine geometry to the GPU.
  function crop(s) {
    const first = sections.find((row) => row.s > s - 2)?.first ?? total
    const end = sections.find((row) => row.s > s + 7)?.first ?? total
    mesh.geometry.setDrawRange(first, end - first)
    mesh.visible = first < end
  }
  return { mesh, crop }
}

// The log facade the skier breaks into, seen from either side. Deep in the
// room the outdoors is skipped, but a lens turned back towards the entry
// must still see that wall, its windows and the snow beyond them.
const entry = new T.Box3(new T.Vector3(-10.7, -0.6, -18.6), new T.Vector3(10.7, 10.7, -15.8))
const frustum = new T.Frustum()
const viewProjection = new T.Matrix4()
export function facesEntry(camera) {
  viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
  frustum.setFromProjectionMatrix(viewProjection)
  return frustum.intersectsBox(entry)
}

export function exterior({ scene, camera, mobile, tier, forestShadow }) {
  // Batch roof, sill and chimney deposits with the same snow shader.
  const cabin = joinery(),
    drifts = joinery()
  const part = (tint, ...args) => (tint === snow ? drifts : cabin).part(tint, ...args)
  const random = rng(435)
  facade(part, random)
  const compact = mobile || tier === 0
  const wells = []
  const trees = firs(part, compact, wells)
  const map = snowCrust()
  const powder = slope(part, random, wells, compact, map)
  if (!compact) {
    trees.material.receivedShadowNode = forestShadow
    powder.mesh.material.receivedShadowNode = forestShadow
  }
  const flue = chimney(part, map)
  const roof = drifts.finish(powder.mesh.material)
  roof.name = 'Hytta · snøfonner'
  roof.geometry.setAttribute(
    'spill',
    new T.BufferAttribute(new Float32Array(roof.geometry.attributes.position.count), 1),
  )
  const mesh = cabin.finish()
  const floor = forestFloor(mesh.material)
  mesh.add(trees, powder.mesh, floor.mesh, flue, roof)
  scene.add(mesh)
  return (run) => {
    const rooftop = camera.position.y > 9 && camera.position.z < -13
    const back = !rooftop && camera.position.z <= -23 && facesEntry(camera)
    mesh.visible = rooftop || back || camera.position.z > -23
    if (!mesh.visible) return
    const behind = rooftop || back ? START - 13 : -camera.position.z - 8
    powder.crop(behind, run)
    floor.crop(back ? LIP - 4 : -camera.position.z)
    let count = wells.length
    while (count > 0 && wells[count - 1].s < behind) count--
    trees.count = count
    trees.castShadow = !compact && run.s < 18
  }
}
