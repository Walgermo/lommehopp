import * as T from 'three/webgpu'
import { attribute, cameraViewMatrix, positionView, texture, uniform, uv, vec4, smoothstep, max, length } from 'three/tsl'
import { rng } from '../alpine.js'
import { keepSightline } from '../forest.js'
import { joinery, surfaceUV } from './joinery.js'
import { HOUSES, OBJECTS, height } from './layout.js'
import { HZ } from './physics.js'

const pine = 0x99512b,
  oak = 0x51271b,
  cream = 0xffebbf,
  white = 0xffffff,
  slate = 0x233041
const brass = 0xe89536,
  snow = 0xf5faff
const paint = { lodge: 0xb12317, cafe: 0x00665d, hotel: 0x173956 }
const plain = [990, 990, 4, 4]
const canvasTile = [...plain]
const grain = [2, 2, 1020, 186]
const menu = [522, 804, 486, 156]
const fan = [8, 904, 436, 112]
const gilt = [462, 974, 496, 40]
const floors = {
  cafe: [3, 195, 334, 504],
  lodge: [345, 195, 334, 504],
  hotel: [687, 195, 334, 504],
}
const board = (i) => [5 + (i % 2) * 512, 708 + 96 * Math.floor(i / 2), 502, 88]
const sides = [-1, 1]

// Separate materials underfoot help the rider recognise the room during
// a tumble. Bake the wear, lamp pools and edge shadows once into the atlas.
function floorPrint(c, kind, random) {
  const [left, top, w, h] = floors[kind]
  c.save()
  c.translate(left, top)
  c.beginPath()
  c.rect(-2, -2, w + 4, h + 4)
  c.clip()
  if (kind === 'lodge') {
    for (let x = -3; x < w; x += 11) {
      const y = Math.floor(random() * 300)
      c.fillStyle = '#61351b'
      c.fillRect(x, -2, 11, h + 4)
      c.fillStyle = 'hsl(32,58%,' + (46 + 16 * random()) + '%)'
      c.fillRect(x, -2, 10, h + 4)
      c.fillStyle = '#66361388'
      c.fillRect(x, y, 10, 1)
      c.fillRect(x, y + 185, 10, 1)
    }
    c.fillStyle = '#8c231e'
    c.fillRect(95, 11, 144, h - 22)
    for (const x of [102, 232]) {
      c.fillStyle = '#ffe3a6'
      c.fillRect(x, 18, 2, h - 36)
      for (let i = 0; i < 26; i++) {
        c.save()
        c.translate(x, 26 + i * 18)
        c.rotate(Math.PI / 4)
        c.fillRect(-3, -3, 6, 6)
        c.restore()
      }
    }
    for (let y = 52; y < h; y += 80) {
      c.save()
      c.translate(w / 2, y)
      c.fillStyle = '#ffc483'
      for (let i = 0; i < 8; i++) {
        c.rotate(Math.PI / 4)
        c.beginPath()
        c.moveTo(4, 0)
        c.lineTo(15, -4)
        c.lineTo(26, 0)
        c.lineTo(15, 4)
        c.fill()
      }
      c.restore()
    }
  } else {
    const cafe = kind === 'cafe'
    const size = cafe ? 23 : 42
    c.fillStyle = cafe ? '#947457' : '#685541'
    c.fillRect(-2, -2, w + 4, h + 4)
    for (let i = -1; i < w / size + 1; i++) {
      for (let j = -1; j < h / size + 1; j++) {
        c.fillStyle = cafe ? ((i + j) % 2 ? '#c68359' : '#ffdbab') : random() > 0.5 ? '#a5b8bc' : '#97acb7'
        c.fillRect(i * size, j * size, size - 1, size - 1)
        if (!cafe) {
          c.fillStyle = '#304a64'
          c.fillRect(i * size - 3, j * size - 3, 6, 6)
        }
      }
    }
    if (!cafe) {
      c.fillStyle = '#173451'
      c.strokeStyle = '#edbd6d'
      c.lineWidth = 5
      for (const x of [16, 300]) c.fillRect(x, 0, 18, h)
      c.strokeRect(25, 9, 284, h - 18)
      c.save()
      c.translate(w / 2, h / 2)
      c.beginPath()
      c.arc(0, 0, 110, 0, Math.PI * 2)
      c.fill()
      c.stroke()
      c.fillStyle = '#edbd6d'
      for (let i = 0; i < 8; i++) {
        c.rotate(Math.PI / 4)
        c.beginPath()
        c.moveTo(0, 0)
        c.lineTo(40, -13)
        c.lineTo(92, 0)
        c.lineTo(40, 13)
        c.fill()
      }
      c.restore()
    }
  }
  for (const x of [60, w - 60]) {
    for (const y of [80, h - 80]) {
      const glow = c.createRadialGradient(x, y, 0, x, y, 102)
      glow.addColorStop(0, '#ffcd75bf')
      glow.addColorStop(1, '#ffcd7500')
      c.fillStyle = glow
      c.fillRect(x - 102, y - 102, 204, 204)
    }
  }
  const shade = c.createLinearGradient(0, 0, w, 0)
  for (const x of [0, 0.21, 0.79, 1]) shade.addColorStop(x, x === 0 || x === 1 ? '#301828aa' : '#30182800')
  c.fillStyle = shade
  c.fillRect(-2, -2, w + 4, h + 4)
  // Snow dragged off the threshold by the lunch crowd.
  c.fillStyle = '#f3faff66'
  for (let i = 0; i < 300; i++) {
    c.fillRect(random() * w, h - random() ** 3 * 46, 1 + 4 * random(), 2)
  }
  // Only the four permanent post feet touch the floor. Movable tables
  // and luggage use the prop shadow batch so their contacts leave too.
  for (const x of [0, w]) for (const y of [0, h]) {
    const contact = c.createRadialGradient(x, y, 4, x, y, 39)
    contact.addColorStop(0, '#170d19ee')
    contact.addColorStop(0.37, '#30182977')
    contact.addColorStop(1, '#30182900')
    c.fillStyle = contact
    c.fillRect(x - 39, y - 39, 78, 78)
  }
  c.restore()
}

// The remaining space below the three name boards fits a chalk menu,
// Grand's sunburst marquetry and a shared strip of bevelled gold leaf.
function details(c) {
  const [x, y, w, h] = menu
  c.fillStyle = '#0c2c30'
  c.fillRect(x - 4, y - 4, w + 8, h + 8)
  c.strokeStyle = '#e4bd88'
  c.lineWidth = 3
  c.strokeRect(x + 6, y + 6, w - 12, h - 12)
  c.font = 'italic 800 55px "Barlow Condensed", Helvetica, sans-serif'
  for (const [i, item] of ['KAKAO', 'VAFLER'].entries()) {
    const cy = y + 45 + 65 * i
    c.fillStyle = '#fff7dc'
    c.fillText(item, x + 138, cy, 225)
    c.fillRect(x + 255, cy, 87, 3)
    c.fillStyle = '#ffbd4f'
    c.fillText(i ? '55,-' : '45,-', x + 407, cy, 104)
  }
  const [fx, fy, fw, fh] = fan
  c.save()
  c.translate(fx + fw / 2, fy + fh)
  c.fillStyle = '#11263d'
  c.fillRect(-fw / 2 - 4, -fh - 4, fw + 8, fh + 8)
  c.strokeStyle = '#efa747'
  c.scale(1.95, 1)
  for (let i = 1; i < 16; i++) {
    const a = (Math.PI * i) / 16
    c.beginPath()
    c.moveTo(0, 0)
    c.lineTo(99 * Math.cos(a), -99 * Math.sin(a))
    c.stroke()
  }
  for (const r of [25, 82, 104]) {
    c.beginPath()
    c.arc(0, 0, r, Math.PI, 2 * Math.PI)
    if (r === 25) {
      c.fillStyle = '#f9bc5a'
      c.fill()
    }
    c.stroke()
  }
  c.restore()
  const [gx, gy, gw, gh] = gilt
  const shine = c.createLinearGradient(0, gy, 0, gy + gh)
  const stops = ['#753719', '#ffde85', '#fff2b4', '#e69e40', '#a1582b', '#ffcf52', '#753719']
  stops.forEach((color, i) => shine.addColorStop(i / (stops.length - 1), color))
  c.fillStyle = shine
  c.fillRect(gx - 4, gy - 4, gw + 8, gh + 8)
}

// A single print sheet for the village. The grain runs across the floor,
// around the log walls and through the gable, with knots and worn edges.
function printSheet() {
  const random = rng(311)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 1024
  const c = canvas.getContext('2d')
  c.fillStyle = 'white'
  c.fillRect(0, 0, 1024, 1024)
  const size = 24
  for (let i = 0; i < 8; i++) {
    const y = i * size
    const g = c.createLinearGradient(0, y, 0, y + size)
    const l = 86 + 12 * random()
    g.addColorStop(0, '#886044')
    g.addColorStop(0.12, 'white')
    g.addColorStop(0.4, 'hsl(36,40%,' + l + '%)')
    g.addColorStop(0.92, 'hsl(32,34%,' + (l - 10) + '%)')
    g.addColorStop(1, '#633527')
    c.fillStyle = g
    c.fillRect(0, y, 1024, size)
    c.strokeStyle = '#43180830'
    for (let j = 0; j < size * 3; j++) {
      const x = random() * 1024,
        v = y + size * random()
      c.beginPath()
      c.moveTo(x, v)
      c.quadraticCurveTo(x + 46, v + random() * 5 - 2.5, x + 126, v)
      c.stroke()
    }
    const x = 20 + random() * 970
    for (const r of [1, 2, 4]) {
      c.beginPath()
      c.ellipse(x, y + size * 0.46, r * 3, r, 0.02, 0, Math.PI * 2)
      c.stroke()
    }
  }
  for (const [i, house] of HOUSES.entries()) {
    floorPrint(c, house.kind, random)
    const [x, y, w, h] = board(i)
    c.fillStyle = house.kind === 'cafe' ? '#00665d' : house.kind === 'hotel' ? '#102138' : '#50170c'
    c.fillRect(x - 4, y - 4, w + 8, h + 8)
    c.strokeStyle = house.kind === 'hotel' ? '#fff4cf' : '#fec365'
    c.lineWidth = 3
    c.strokeRect(x + 5, y + 5, w - 10, h - 10)
    c.font = '900 59px "Barlow Condensed", Helvetica, sans-serif'
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.fillStyle = '#fff3c8'
    c.fillText(house.name.toUpperCase(), x + w / 2, y + h / 2 + 1, w - 100)
    for (const offset of [28, w - 28]) {
      c.save()
      c.translate(x + offset, y + h / 2)
      c.rotate(Math.PI / 4)
      c.fillStyle = '#ffb940'
      c.fillRect(-9, -9, 18, 18)
      c.restore()
    }
  }
  details(c)
  const map = new T.CanvasTexture(canvas)
  map.name = 'Fjellvik · painted timber and signs'
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 4
  return map
}

// Bake all the joinery of one house into one indexed drawing, sharing the
// same vertex layout and atlas. Coordinates are local to its front door.
function batch(stock, evening) {
  const positions = [],
    normals = [],
    colors = [],
    uvs = [],
    weights = [],
    light = [],
    indices = []
  const transform = new T.Object3D(),
    normal = new T.Matrix3(),
    p = new T.Vector3(),
    tint = new T.Color()
  function part(color, x, y, z, width, tall, depth, tile = plain, angle = 0, shape = stock.box, glow = 0) {
    const { position, uv, normal: n } = shape.attributes
    const base = positions.length / 3
    // Low amber spill from the lamps, baked into the same surface batch.
    const floor = tile === floors.cafe || tile === floors.hotel || tile === floors.lodge
    const timber = tile === grain || color === oak || color === pine || color === paint.lodge || color === paint.cafe
    const weight = floor ? (tile === floors.lodge ? 1 : -1) : tile === canvasTile ? 2 : timber ? 0.9 : 0
    if (evening && !glow) glow = floor ? 0.23 : 0.053
    transform.position.set(x, y, z)
    transform.rotation.set(0, 0, angle)
    transform.scale.set(width, tall, depth)
    transform.updateMatrix()
    normal.getNormalMatrix(transform.matrix)
    tint.setHex(color)
    for (let i = 0; i < position.count; i++) {
      p.fromBufferAttribute(position, i).applyMatrix4(transform.matrix)
      positions.push(p.x, p.y, p.z)
      p.fromBufferAttribute(n, i).applyNormalMatrix(normal)
      normals.push(p.x, p.y, p.z)
      colors.push(tint.r, tint.g, tint.b)
      weights.push(weight)
      light.push(tint.r * glow, tint.g * glow * 0.78, tint.b * glow * 0.45, +floor)
      uvs.push((tile[0] + tile[2] * uv.getX(i)) / 1024, 1 - (tile[1] + tile[3] * (1 - uv.getY(i))) / 1024)
    }
    for (let i = 0; i < (shape.index?.count ?? position.count); i++) indices.push(base + (shape.index?.array[i] ?? i))
  }
  const bulb = (x, y, z) => part(0xffbe57, x, y, z, 0.19, 0.23, 0.19, plain, 0, stock.lamp, evening ? 3.4 : 1.2)
  function finish() {
    const geo = new T.BufferGeometry()
    geo.setIndex(indices)
    for (const [name, data] of Object.entries({
      position: positions,
      normal: normals,
      color: colors,
      glow: light,
      uv: uvs,
    }))
      geo.setAttribute(name, new T.Float32BufferAttribute(data, name === 'uv' ? 2 : name === 'glow' ? 4 : 3))
    surfaceUV(geo, weights)
    return geo
  }
  return { part, bulb, finish }
}

// The lodge has a steep gable, while the café has a shallow barrel vault.
// Matching the snow and fascia to the same section keeps their edges flush.
function roof({ w, h, d, kind }, { part, bulb }, stock, compact) {
  const cafe = kind === 'cafe'
  const count = cafe ? 12 : 2
  const rise = cafe ? 1.94 : 3.8
  const points = []
  for (let i = 0; i <= count; i++) {
    const t = (2 * i) / count - 1
    points.push([t * w * 0.5, rise * (1 - Math.abs(cafe ? t * t : t))])
  }
  // Fill the end wall with the ridge profile.
  const wall = new T.Shape(points.map(([x, y]) => new T.Vector2(x, y)))
  const gable = new T.ExtrudeGeometry(wall, {
    depth: 0.22,
    bevelEnabled: false,
  })
  for (const z of [-d - 0.11, -0.11]) part(paint[kind], 0, h, z, 1, 1, 1, plain, 0, gable)
  for (let i = 1; i <= count; i++) {
    const [x0, y0] = points[i - 1]
    const [x1, y1] = points[i]
    const x = (x0 + x1) * 0.5,
      y = h + (y0 + y1) * 0.5
    const tilt = Math.atan2(y1 - y0, x1 - x0)
    const span = Math.hypot(x1 - x0, y1 - y0) + (cafe ? 0.13 : 0.5)
    part(slate, x, y, -d / 2, span, 0.31, d + 1.85, plain, tilt)
    part(snow, x, y + 0.35, -d / 2, span, 0.55, d + 1.72, plain, tilt)
    part(cream, x, y, 0.94, span, 0.18, 0.11, plain, tilt)
    const bulbs = compact ? 1 : cafe ? 2 : 10
    for (let n = 0; n < bulbs; n++) {
      const t = (n + 0.5) / bulbs
      bulb(x0 + t * (x1 - x0), h + y0 + t * (y1 - y0) - 0.2, 0.92)
    }
  }
  if (cafe) {
    // An enamel cup and saucer below the snow cornice.
    part(cream, 0, 6.78, 0.26, 1.31, 0.76, 0.27, plain, 0, stock.box, 0.52)
    part(cream, 0, 6.36, 0.26, 1.96, 0.1, 0.29)
    part(cream, 0.75, 6.8, 0.26, 0.61, 0.45, 0.16)
    part(paint.cafe, 0.82, 6.8, 0.37, 0.3, 0.25, 0.07)
  } else {
    // Carved crossed skis and tall brick flue on the traditional red lodge.
    for (const side of sides) {
      part(cream, 0, 7.21, 0.27, 0.29, 3.1, 0.28, plain, side * 0.95)
      part(brass, side * 1.16, 8.03, 0.43, 0.34, 0.41, 0.18, plain, side * 0.95)
    }
    part(0x873e29, -2.65, 8.74, -3, 1.02, 3, 0.89, grain)
    part(slate, -2.65, 10.24, -3, 1.24, 0.21, 1.14)
    part(snow, -2.65, 10.42, -3, 1.29, 0.23, 1.18)
    part(slate, -2.65, 10.64, -3, 0.78, 0.26, 0.78, plain, 0, stock.disc)
    part(0x121b21, -2.65, 10.78, -3, 0.66, 0.04, 0.66, plain, 0, stock.disc)
  }
}

// Grand has two setback wings over a brass canopy and a tall clock tower.
function grand({ w, d }, { part, bulb }, stock) {
  const navy = paint.hotel
  part(navy, 0, 7.62, -d / 2, w, 3.38, d)
  part(brass, 0, 9.24, -d / 2, w + 0.5, 0.21, d + 0.5)
  part(snow, 0, 9.56, -d / 2, w + 0.48, 0.49, d + 0.48)
  for (const side of sides) {
    for (let j = 0; j < 3; j++) {
      const x = side * (2.5 + j * 1.23)
      part(cream, x, 7.56, 0.05, 1.12, 2.13, 0.25)
      part(brass, x, 7.56, 0.17, 0.94, 1.97, 0.08, plain, 0, stock.box, 1.45)
      part(slate, x, 7.95, 0.22, 1, 0.12, 0.05)
    }
  }
  part(navy, 0, 9.43, -2, 3.92, 6.4, 5.2)
  for (const side of sides) part(brass, side * 1.73, 9.37, 0.6, 0.16, 6.36, 0.12)
  for (let i = 0; i < 3; i++) {
    part(i === 1 ? brass : snow, 0, 12.7 + i * 0.28, -2, 4.41 - i * 0.79, 0.31, 5.71 - i * 0.9)
  }
  for (let j = 0; j < 12; j++) {
    const a = (j * Math.PI) / 6
    bulb(Math.sin(a) * 1.21, 10.6 + Math.cos(a) * 1.21, 0.74)
  }
  part(cream, 0.37, 10.85, 0.7, 1, 0.13, 0.16, plain, 0.59)
  part(cream, -0.29, 10.81, 0.7, 0.79, 0.13, 0.16, plain, -0.61)
  for (let i = -2; i <= 2; i++) {
    part(brass, 0.63 * i, 7.35, 0.77, 0.33, 0.33, 0.18, plain, Math.PI / 4, stock.box, 2)
  }
  part(brass, 0, 4.26, 1.02, w + 0.2, 0.25, 2.19)
  part(snow, 0, 4.44, 1.1, w + 0.22, 0.16, 2.12)
  for (let i = -8; i <= 8; i++) bulb(i * 0.69, 4.22, 2.15)
}

// The drinks shelf rests on the exit lintel above the breakable glass.
function coffeeShelf({ d }, { part }, stock) {
  const z = -d + 0.55
  part(pine, 0, 4.22, z, 9.2, 0.19, 0.97)
  part(white, 0, 4.24, z + 0.49, 9.24, 0.1, 0.04, gilt)
  part(cream, 0, 5.06, z, 4.7, 1.53, 0.2)
  part(white, 0, 5.06, z + 0.11, 4.54, 1.4, 1, menu, 0, stock.panel, 0.57)
  for (const side of sides) {
    for (let i = 0; i < 2; i++) {
      const x = side * (2.92 + 0.9 * i)
      part(cream, x, 4.36, z, 0.8, 0.09, 0.8, plain, 0, stock.disc)
      for (let j = 0; j < 3 - i; j++) {
        const y = 4.62 + 0.35 * j
        part(j === 1 ? 0xe32c20 : cream, x, y, z, 0.59, 0.44, 0.59, plain, 0, stock.cup)
        part(cream, x + side * 0.31, y, z, 1, 1, 1, plain, 0, stock.handle)
        part(paint.cafe, x, y + 0.2, z, 0.61, 0.056, 0.61, plain, 0, stock.disc)
      }
    }
  }
}

function shell(house, index, stock, compact, evening) {
  const { w, h, d, kind } = house
  const kit = batch(stock, evening)
  const { part, bulb } = kit
  const hotel = kind === 'hotel'
  const trim = hotel ? brass : cream
  const half = w / 2,
    mid = -d / 2
  part(white, 0, -0.044, mid, w, 0.13, d, floors[kind])
  for (const z of [-d * 0.28, -d * 0.7]) part(hotel ? brass : oak, 0, h - 0.13, z, w, 0.3, 0.24)
  // Open sides leave the arcade behind the posts usable as a bailout.
  for (const side of sides) {
    const x = side * half
    part(paint[kind], x, 5, mid, 0.24, 2, d, grain)
    part(hotel ? brass : oak, x, 4.08, mid, 0.38, 0.22, d)
    for (const z of [0, -d]) {
      part(trim, x, h / 2, z, 0.37, h + 0.22, 0.38)
      part(slate, x, 0.24, z, 0.42, 0.55, 0.43)
      const face = z === 0 ? -1 : 1
      part(trim, x, 3.17, z + face * 0.8, 0.32, 1, 1, plain, 0, face > 0 ? stock.front : stock.back)
      part(hotel ? slate : oak, x, 2.52, z, 0.41, 0.18, 0.45)
      if (kind === 'lodge') part(oak, x - side * 0.59, 4.73, z, 1.75, 0.2, 0.23, plain, side * 0.77)
    }
    if (hotel) {
      // The gallery rails sit above the existing open sides.
      for (const y of [4.45, 5.52]) part(white, x, y, mid, 0.61, 0.16, d, gilt)
      for (let i = 0; i <= 20; i++) part(brass, x, 5, -d * i / 20, 0.48, 1.06, 0.09)
    }
    const panels = hotel ? 5 : 3
    for (let i = 0; i < panels; i++) {
      const z = (-(i + 0.5) * d) / panels
      const wy = hotel ? 7.5 : 5.05
      part(oak, x, wy, z, 0.31, 1.68, 2.69)
      part(0xffbf56, x, wy, z, 0.34, 1.4, 2.43, plain, 0, stock.box, evening ? 1.12 : 0.52)
      part(trim, x, wy, z, 0.39, 1.45, 0.095)
      part(trim, x, wy + 0.15, z, 0.39, 0.089, 2.48)
      part(snow, x + side * 0.22, wy - 0.68, z, 0.21, 0.14, 2.8)
      // Pendants stay high enough to keep the side exits open.
      if (hotel) {
        part(0xffc66d, x, 3.61, z, 0.57, 0.72, 0.57, plain, 0, stock.disc, evening ? 2.9 : 1.3)
        for (const y of [3.21, 3.96]) part(white, x, y, z, 0.71, 0.14, 0.71, gilt, 0, stock.disc)
        for (const edge of sides) part(oak, x + edge * 0.2, 3.61, z + 0.2, 0.046, 0.72, 0.046)
      } else if (kind === 'cafe') {
        for (let j = -2; j <= 2; j++) {
          part(j % 2 ? cream : 0xef4521, x, 3.79, z + j * 0.52, 0.61, 0.43, 0.52, canvasTile)
        }
        bulb(x, 3.5, z)
      } else {
        part(trim, x, 3.74, z, 0.21, 0.55, 1.1)
        part(brass, x, 3.68, z, 0.26, 0.27, 0.72, plain, 0, stock.box, 0.68)
      }
    }
    for (const z of [-d * 0.28, -d * 0.7]) {
      const lx = 3.25 * side
      part(slate, lx, 5.35, z, 0.045, 1.4, 0.045)
      part(hotel ? brass : pine, lx, 4.7, z, 0.78, 0.3, 0.78, plain, 0, stock.shade)
      bulb(lx, 4.49, z)
    }
  }
  for (const z of [0, -d]) {
    part(paint[kind], 0, 5, z, w, 2, 0.26, grain)
    part(hotel ? white : oak, 0, 4.11, z, w, 0.23, 0.69, hotel ? gilt : plain)
    part(trim, 0, h - 0.16, z, w, 0.21, 0.4)
    for (const side of sides) {
      const x = side * (half - 0.42),
        front = z === 0 ? 0.34 : z - 0.34
      part(slate, x, 5, front, 0.32, 0.75, 0.34)
      part(0xffab37, x, 5, front, 0.35, 0.51, 0.37, plain, 0, stock.box, 1.7)
    }
  }
  part(snow, 0, 4.27, 0.44, w - 0.68, 0.11, 0.39)
  const y = hotel ? 5.23 : 5.11
  part(trim, 0, y, 0.27, 8.03, 1.53, 0.2)
  part(white, 0, y, 0.39, 7.91, 1.4, 0.07, board(index), 0, stock.box, evening ? 0.68 : 0.3)
  if (hotel) {
    for (const x of [-3, 3]) part(white, x, 5, 0.14 - d, 5.84, 1.52, 1, fan, 0, stock.panel, 0.92)
    grand(house, kit, stock)
  } else {
    if (kind === 'cafe') coffeeShelf(house, kit, stock)
    roof(house, kit, stock, compact)
  }
  return kit.finish()
}

function chandelier(stock, evening) {
  const { part, finish } = batch(stock, evening)
  part(slate, 0, -1.12, 0, 0.058, 2.26, 0.058)
  part(brass, 0, -2.22, 0, 1.26, 0.26, 1.26, plain, 0, stock.shade)
  part(0xffd789, 0, -2.37, 0, 0.73, 0.5, 0.73, plain, 0, stock.lamp, 1.64)
  return finish()
}

function awning(stock, evening) {
  const { part, finish } = batch(stock, evening)
  for (let i = 0; i < 18; i++) {
    const x = -0.52 * (i + 0.5)
    const canvas = i % 2 ? cream : 0xef582f
    part(canvas, x, 0.02, 0.68, 0.52, 0.16, 1.32, canvasTile)
    part(canvas, x, -0.13, 1.31, 0.52, 0.4, 0.12, canvasTile)
  }
  part(brass, -4.68, 0.07, 1.35, 9.42, 0.09, 0.11)
  return finish()
}

export function lodges(scene, { mobile, tier, evening, reduced, light }) {
  const stock = {
    box: new T.BoxGeometry(),
    front: new T.BoxGeometry(1, 2.45, 0.17).rotateX(0.78),
    back: new T.BoxGeometry(1, 2.45, 0.17).rotateX(-0.78),
    lamp: new T.SphereGeometry(0.5, 6, 4),
    shade: new T.CylinderGeometry(0.14, 0.5, 1, 8),
    disc: new T.CylinderGeometry(0.5, 0.5, 1, 8),
    cup: new T.CylinderGeometry(0.5, 0.34, 1, 8, 1, true),
    handle: new T.TorusGeometry(0.13, 0.035, 4, 8),
    panel: new T.PlaneGeometry(),
  }
  const material = new T.MeshLambertNodeMaterial({
    map: printSheet(),
    vertexColors: true,
  })
  const glow = attribute('glow', 'vec4')
  // Only the centre runner of the lodge floor is woven.
  const acrossRunner = uv(1).x.mul(1024).sub(floors.lodge[0] + 167).abs()
  const runner = smoothstep(71, 73, acrossRunner).oneMinus().mul(glow.a)
  joinery(material, tier > 0, runner)
  material.emissiveNode = texture(material.map).rgb.mul(glow.rgb)
  light.tint(material, 1.32, true)
  // Cut only architecture between the lens and the skier. This works in
  // reverse on replay and keeps physical shadows when a wall is cut away.
  const rider = uniform(new T.Vector3())
  const eye = cameraViewMatrix.mul(vec4(rider, 1)).xyz
  const depth = positionView.z.negate()
  const distance = max(eye.z.negate(), 0.01)
  const axis = positionView.xy.sub(eye.xy.mul(depth.div(distance)))
  const along = smoothstep(distance.sub(0.6), distance.add(0.25), depth)
  const across = smoothstep(depth.mul(0.38), depth.mul(0.55), length(axis))
  // Only floors remain opaque in the cutoff. Moving awnings also have
  // their local origin at y = 0, so use the explicit floor channel.
  keepSightline(material, max(glow.a, max(along, across.mul(smoothstep(0.4, 1.65, depth)))))
  const fixture = chandelier(stock, evening)
  const houses = HOUSES.map((house, i) => {
    const mesh = new T.Mesh(shell(house, i, stock, mobile || tier === 0, evening), material)
    mesh.position.set(house.x, height(house.s, house.x), -house.s)
    mesh.name = house.name
    mesh.castShadow = mesh.receiveShadow = true
    scene.add(mesh)
    const lamp = new T.Mesh(fixture, material)
    lamp.position.set(0, house.h, -house.d * 0.7)
    mesh.add(lamp)
    return { mesh, lamp, s: house.s, inside: (event) => OBJECTS[event.id].house === house.kind }
  })
  // The café blind drops on its broken left stay, then concertinas
  // towards the right post. Derive the response from the recorded tick
  // so rewinding through a window restores the blind and its shadow.
  const cafe = HOUSES.find((h) => h.kind === 'cafe')
  const stay = OBJECTS.find((o) => o.kind === 'support' && o.zone === 'cafe')
  const hitStay = (event) => event.id === stay.id
  const canopy = new T.Mesh(awning(stock, evening), material)
  canopy.position.set(cafe.x + 4.68, height(cafe.s, cafe.x) + 3.98, -cafe.s)
  canopy.castShadow = canopy.receiveShadow = true
  scene.add(canopy)
  return (r, time) => {
    rider.value.set(r.x, r.y + 0.86, -r.s)
    for (const { mesh, lamp, s, inside } of houses) {
      mesh.visible = s - r.s < 165 && r.s - s < 52
      lamp.visible = s - r.s < 46 && r.s - s < 32
      if (!lamp.visible) continue
      // The first strike in a room nudges the light above its exit.
      const shock = r.events.find(inside)
      const elapsed = shock ? Math.max(0, time - shock.tick / HZ) : 0
      lamp.rotation.z = reduced.matches ? 0 : 0.37 * Math.sin(10 * elapsed) * Math.exp(-2.2 * elapsed)
    }
    canopy.visible = cafe.s - r.s < 165 && r.s - cafe.s < 52
    if (!canopy.visible) return
    const hit = r.events.find(hitStay)
    const t = hit ? Math.max(0, time - hit.tick / HZ) : 0
    const slide = T.MathUtils.smoothstep(t, 0, 0.46)
    canopy.scale.x = 1 - 0.94 * slide
    canopy.rotation.z = reduced.matches ? 0 : Math.min(1, t * 8) * Math.exp(-t * 3) * 0.39 * Math.sin(12 * t)
  }
}
