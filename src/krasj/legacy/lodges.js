import * as T from 'three/webgpu'
import { attribute, cameraViewMatrix, positionLocal, positionView, texture, uniform, vec4, smoothstep, max, length } from 'three/tsl'
import { rng } from '../../alpine.js'
import { keepSightline } from '../../forest.js'
import { HOUSES, height } from './layout.js'

const pine = 0x99512b, oak = 0x51271b, cream = 0xffebbf, white = 0xffffff, slate = 0x233041
const paint = { lodge: 0xb12317, cafe: 0x00665d, bakery: 0xd24922, shop: 0x1f467c, hotel: 0x81402d }
const plain = [990, 1004, 4, 4]
const grain = [2, 2, 1020, 380]
const planks = [2, 386, 1020, 252]
const rug = [2, 642, 1020, 60]
const board = (i) => [5 + (i % 2) * 512, 708 + 96 * Math.floor(i / 2), 502, 88]

// A single print sheet for the village. The grain runs across the floor,
// around the log walls and through the gable, with knots and worn edges.
function printSheet() {
  const random = rng(311)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 1024
  const c = canvas.getContext('2d')
  c.fillStyle = 'white'
  c.fillRect(0, 0, 1024, 1024)
  for (const [offset, n, size] of [[0, 16, 24], [384, 32, 8]]) {
    for (let i = 0; i < n; i++) {
      const y = offset + i * size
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
        const x = random() * 1024, v = y + size * random()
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
  }
  // Runner in the middle of the hall, with a woven diamond border.
  c.fillStyle = '#a02c23'
  c.fillRect(0, 640, 1024, 64)
  for (const y of [647, 697]) {
    c.fillStyle = '#ffe3a6'
    c.fillRect(0, y - 1, 1024, 2)
    for (let i = 0; i < 64; i++) {
      c.save()
      c.translate(i * 16, y)
      c.scale(2.3, 1)
      c.rotate(Math.PI / 4)
      c.fillRect(-3, -3, 6, 6)
      c.restore()
    }
  }
  for (let x = 56; x < 1024; x += 114) {
    c.save()
    c.translate(x, 672)
    c.scale(3.4, 1)
    c.fillStyle = '#ffc483'
    for (let i = 0; i < 8; i++) {
      c.rotate(Math.PI / 4)
      c.beginPath()
      c.moveTo(2, 0)
      c.lineTo(8, -2.5)
      c.lineTo(14, 0)
      c.lineTo(8, 2.5)
      c.fill()
    }
    c.restore()
  }
  for (const [i, house] of HOUSES.entries()) {
    const [x, y, w, h] = board(i)
    c.fillStyle = '#142337'
    c.fillRect(x - 4, y - 4, w + 8, h + 8)
    c.strokeStyle = '#fec365'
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
  const map = new T.CanvasTexture(canvas)
  map.name = 'Fjellvik · painted timber and signs'
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 4
  return map
}

// Bake all the joinery of one house into one indexed drawing, sharing the
// same vertex layout and atlas. Coordinates are local to its front door.
function shell(house, index, stock, compact, evening) {
  const { w, h, d, kind } = house
  const wall = paint[kind]
  const eave = h + (kind === 'hotel' ? 1.2 : 0)
  const peak = kind === 'cafe' || kind === 'bakery' ? 2 : 3.15
  const half = w / 2, mid = -d / 2
  const positions = [], normals = [], colors = [], uvs = [], light = [], indices = []
  const transform = new T.Object3D(), normal = new T.Matrix3(), p = new T.Vector3(), tint = new T.Color()
  function part(color, x, y, z, width, tall, depth, tile = plain, angle = 0, shape = stock.box, glow = 0) {
    const { position, uv, normal: n } = shape.attributes
    const base = positions.length / 3
    // Low amber spill from the lamps, baked into the same surface batch.
    if (evening && !glow) glow = tile === planks || tile === rug ? 0.23 : 0.053
    transform.position.set(x, y, z)
    transform.rotation.set(0, tile === rug ? Math.PI / 2 : 0, angle)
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
      light.push(tint.r * glow, tint.g * glow * 0.78, tint.b * glow * 0.45)
      uvs.push((tile[0] + tile[2] * uv.getX(i)) / 1024, 1 - (tile[1] + tile[3] * (1 - uv.getY(i))) / 1024)
    }
    for (const i of shape.index.array) indices.push(base + i)
  }
  const bulb = (x, y, z) => part(0xffbe57, x, y, z, 0.19, 0.23, 0.19, plain, 0, stock.lamp, evening ? 3.4 : 1.2)
  const side = [-1, 1]
  part(0xe3a968, 0, -0.046, mid, w, 0.13, d, planks)
  if (kind !== 'shop') part(white, 0, 0.026, mid, d - 0.85, 0.01, 3.95, rug)
  // Transverse joists with suspended brass lamps. The lowest beam leaves
  // the whole four-unit window clear, even on the ramp approaches.
  for (const z of [-0.1, mid, -d + 0.1]) {
    part(oak, 0, eave - 0.14, z, w, 0.32, 0.33)
    for (const s of side) {
      part(pine, s * (half - 0.7), eave - 0.75, z, 1.8, 0.2, 0.23, plain, -s * 0.77)
      if (z === mid) {
        part(slate, s * 2.1, eave - 0.6, z, 0.05, 1.05, 0.05)
        part(0xc77326, s * 2.1, eave - 1.11, z, 0.68, 0.26, 0.68, plain, 0, stock.shade)
        bulb(s * 2.1, eave - 1.3, z)
      }
    }
  }
  for (const s of side) {
    const x = s * half
    // Racers can enter the arcade from either side. Keep the windows
    // upstairs, leaving the two bays below each row open.
    const upper = (eave + 4) / 2
    part(wall, x, upper, mid, 0.24, eave - 4, d, grain)
    part(oak, x, 4.05, mid, 0.33, 0.23, d)
    for (const z of [0, -d * 0.5, -d]) {
      part(cream, x, eave / 2, z, 0.37, eave + 0.22, 0.38)
      part(slate, x, 0.24, z, 0.42, 0.55, 0.43)
    }
    for (const z of [-2.5, -6.9, -12.1, -16.5]) {
      // Recessed room lights and dark battens on both faces of each wall.
      part(oak, x, upper, z, 0.3, 1.68, 2.69)
      part(0xffc066, x, upper, z, 0.33, 1.4, 2.43, plain, 0, stock.box, evening ? 1.15 : 0.42)
      part(cream, x, upper, z, 0.39, 1.45, 0.095)
      part(cream, x, upper + 0.15, z, 0.39, 0.089, 2.48)
      part(cream, x, upper - 0.8, z, 0.61, 0.15, 2.96)
      part(white, x + s * 0.22, upper - 0.68, z, 0.21, 0.14, 2.8)
    }
    part(cream, x, 0.03, mid, 0.26, 0.05, d)
    const tilt = -s * Math.atan2(peak, half)
    const span = Math.hypot(half, peak) + 0.38
    part(slate, x / 2, eave + peak / 2, mid, span, 0.32, d + 1.68, plain, tilt)
    part(0xf6faff, x / 2, eave + peak / 2 + 0.31, mid, span, 0.52, d + 1.56, plain, tilt)
    for (const z of [0.86, -d - 0.86]) {
      part(wall, x / 2, eave + peak / 2, z, span, 0.43, 0.11, plain, tilt)
      part(cream, x / 2, eave + peak / 2 + 0.15, z + Math.sign(z) * 0.06, span, 0.1, 0.04, plain, tilt)
    }
  }
  for (const z of [0, -d]) {
    part(wall, 0, (4 + eave) / 2, z, w, eave - 4, 0.26, grain)
    part(wall, 0, eave, z, w, peak, 0.26, grain, 0, stock.gable)
    const wy = eave + 0.79
    if (peak > 2) {
      part(cream, 0, wy, z, 1.26, 1.26, 0.34, plain, Math.PI / 4)
      part(0xffa340, 0, wy, z, 1.04, 1.04, 0.37, plain, Math.PI / 4, stock.box, 1.3)
      part(oak, 0, wy, z, 1.56, 0.084, 0.39)
      part(oak, 0, wy, z, 0.084, 1.56, 0.39)
    }
    part(cream, 0, eave - 0.25, z, w, 0.21, 0.4)
    const face = z === 0 ? 1 : -1
    part(oak, 0, 4.11, z, w, 0.23, 0.69)
    if (z === 0) {
      part(white, 0, 4.27, 0.44, 9.32, 0.11, 0.39)
      part(cream, 0, 5.14, 0.27, 8.03, 1.53, 0.2)
      part(white, 0, 5.14, 0.39, 7.91, 1.4, 0.07, board(index), 0, stock.box, evening ? 0.68 : 0.29)
      part(white, 0, 5.95, 0.35, 8.15, 0.15, 0.43)
    }
    for (const s of side) {
      part(0x10223a, 4.56 * s, 4.77, z + face * 0.34, 0.32, 0.75, 0.34)
      part(0xffab37, 4.56 * s, 4.77, z + face * 0.34, 0.35, 0.51, 0.37, plain, 0, stock.box, 1.7)
    }
  }
  // A landmark above each entrance that reads before the lettering.
  if (kind === 'shop') {
    for (const s of side) {
      part(cream, 2.93 * s, eave + 0.47, 0.23, 2.55, 0.21, 0.24, plain, s * 0.5)
      part(0xfa4420, 2.93 * s, eave + 0.47, 0.36, 1.11, 0.15, 0.1, plain, s * 0.5)
    }
  } else if (kind === 'hotel') {
    for (let i = -2; i <= 2; i++)
      part(0xffb545, 0.87 * i, 6.45, 0.26, 0.4, 0.4, 0.18, plain, Math.PI / 4, stock.box, 1.65)
  } else if (kind === 'bakery') {
    part(0xf3b551, 0, 6.59, 0.22, 2.64, 0.81, 0.25, plain, 0, stock.lamp, 0.54)
    for (let i = -1; i <= 1; i++) part(oak, i * 0.47, 6.71, 0.33, 0.095, 0.4, 0.05, plain, -0.48)
  } else if (kind === 'cafe') {
    part(cream, 0, 6.55, 0.26, 1.23, 0.68, 0.27, plain, 0, stock.box, 0.54)
    part(cream, 0, 6.2, 0.26, 1.8, 0.1, 0.29)
    part(cream, 0.75, 6.62, 0.26, 0.53, 0.45, 0.16)
    part(wall, 0.75, 6.62, 0.36, 0.24, 0.23, 0.07)
  }
  // A striped valance on the food stalls, roof snow and a chimney pot.
  if (kind === 'cafe' || kind === 'bakery') {
    for (let j = -8; j <= 8; j++)
      part(j % 2 ? cream : wall, j * 0.55, 4.2, 0.68, 0.55, 0.25, 1.24)
  }
  const chimney = eave + peak * 0.68 + 1.65
  part(0x66342a, -2.65, chimney - 1.21, mid + 5.1, 1.02, 2.42, 0.89, grain)
  part(slate, -2.65, chimney, mid + 5.1, 1.24, 0.21, 1.14)
  part(white, -2.65, chimney + 0.18, mid + 5.1, 1.29, 0.23, 1.18)
  const stride = compact ? 2 : 1
  for (let i = -10; i <= 10; i += stride) bulb(i * 0.47, eave + peak - 0.25 - Math.abs(i) * peak * 0.094, 0.59)
  const geo = new T.BufferGeometry()
  geo.setIndex(indices)
  for (const [name, data] of Object.entries({ position: positions, normal: normals, color: colors, glow: light, uv: uvs }))
    geo.setAttribute(name, new T.Float32BufferAttribute(data, name === 'uv' ? 2 : 3))
  return geo
}

export function lodges(scene, { mobile, tier, evening }) {
  const stock = {
    box: new T.BoxGeometry(),
    lamp: new T.SphereGeometry(0.5, 6, 4),
    shade: new T.CylinderGeometry(0.14, 0.5, 1, 8),
    gable: new T.BoxGeometry(),
  }
  const p = stock.gable.attributes.position
  for (let i = 0; i < p.count; i++) {
    const top = p.getY(i) > 0
    p.setXY(i, top ? 0 : p.getX(i), +top)
  }
  const material = new T.MeshLambertNodeMaterial({ map: printSheet(), vertexColors: true })
  material.emissiveNode = texture(material.map).rgb.mul(attribute('glow', 'vec3'))
  // Cut only architecture between the lens and the skier. This works in
  // reverse on replay and keeps physical shadows when a wall is cut away.
  const rider = uniform(new T.Vector3())
  const eye = cameraViewMatrix.mul(vec4(rider, 1)).xyz
  const depth = positionView.z.negate()
  const distance = max(eye.z.negate(), 0.01)
  const axis = positionView.xy.sub(eye.xy.mul(depth.div(distance)))
  const along = smoothstep(distance.sub(0.6), distance.add(0.25), depth)
  const across = smoothstep(depth.mul(0.38), depth.mul(0.55), length(axis))
  const floor = smoothstep(0.07, 0.16, positionLocal.y).oneMinus()
  keepSightline(material, max(floor, max(along, across)))
  const houses = HOUSES.map((house, i) => {
    const mesh = new T.Mesh(shell(house, i, stock, mobile || tier === 0, evening), material)
    mesh.position.set(house.x, height(house.s), -house.s)
    mesh.name = house.name
    mesh.castShadow = mesh.receiveShadow = true
    scene.add(mesh)
    return { mesh, s: house.s }
  })
  return (r) => {
    rider.value.set(r.x, r.y + 0.86, -r.s)
    for (const { mesh, s } of houses) mesh.visible = s - r.s < 165 && r.s - s < 52
  }
}
