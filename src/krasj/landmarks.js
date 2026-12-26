import * as T from 'three/webgpu'
import { attribute, cameraViewMatrix, positionView, uniform, vec4, smoothstep, max, length } from 'three/tsl'
import { keepSightline } from '../forest.js'
import { joinery, surfaceUV } from './joinery.js'
import { rng } from '../alpine.js'
import { OBJECTS, LENGTH, SEA_LEVEL, bounds, height, slope, routeX } from './layout.js'
import { HZ } from './physics.js'

const { sin, cos, PI, atan, atan2, hypot, exp } = Math
const spruce = 0xbe793e,
  oak = 0x663421,
  beam = 0x914323,
  iron = 0x224260,
  gold = 0xffb62e
const red = 0xd53923,
  blue = 0x146f82,
  snow = 0xfaffff,
  linen = 0xffebc7,
  basalt = 0x697b86
const sides = [-1, 1]
const oakTile = 0,
  blank = 1

// Use one print sheet across the district batches. The board faces are in
// Norwegian like the signs on the buildings, independent of HUD language.
const signs = ['BEKKEJUVET', 'TORGET', 'SAGBRUKET', 'BRYGGA']
function ink() {
  const paper = document.createElement('canvas')
  paper.width = paper.height = 512
  const ctx = paper.getContext('2d')
  const rand = rng(3846)
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, 512, 512)
  for (let i = 0; i < 370; i++) {
    const x = rand() * 610 - 115,
      y = rand() * 118
    ctx.strokeStyle = i % 5 ? '#59261131' : '#6727110f'
    ctx.lineWidth = 0.3 + rand() * 1.7
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.quadraticCurveTo(x + 70, y + rand() * 11 - 5, x + 162, y)
    ctx.stroke()
  }
  for (const [i, name] of signs.entries()) {
    const y = 128 + 96 * i
    ctx.fillStyle = '#142f45'
    ctx.fillRect(0, y, 512, 96)
    ctx.strokeStyle = '#ffcf73'
    ctx.lineWidth = 2
    ctx.strokeRect(10, y + 9, 492, 78)
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = '#fff4d6'
    ctx.font = '900 55px "Barlow Condensed",sans-serif'
    ctx.fillText(name, 256, y + 49, 383)
    for (const px of [37, 475]) {
      ctx.save()
      ctx.translate(px, y + 48)
      ctx.rotate(PI / 4)
      ctx.strokeRect(-9, -9, 18, 18)
      ctx.fillRect(-4, -4, 8, 8)
      ctx.restore()
    }
  }
  const map = new T.CanvasTexture(paper)
  map.colorSpace = T.SRGBColorSpace
  return map
}

// Static pieces share one mesh per neighbourhood. Only parts with relative
// motion (a boat, cable car, suspended timbers and bunting) get a pivot.
function kit(scene, evening, light, relief) {
  const material = new T.MeshLambertNodeMaterial({
    map: ink(),
    vertexColors: true,
  })
  // RGB is self-lighting. W keeps walkable boards and painted lines solid
  // as the chase camera cuts away overhanging roofs.
  const detail = attribute('detail', 'vec4')
  joinery(material, relief)
  material.emissiveNode = detail.xyz
  light.tint(material, 1.1, true)
  const rider = uniform(new T.Vector3())
  const eye = cameraViewMatrix.mul(vec4(rider, 1)).xyz
  const d = positionView.z.negate()
  const axis = positionView.xy.sub(eye.xy.mul(d.div(max(eye.z.negate(), 0.01))))
  keepSightline(
    material,
    max(
      detail.w,
      max(
        smoothstep(eye.z.negate().sub(0.65), eye.z.negate(), d),
        smoothstep(d.mul(0.36), d.mul(0.56), length(axis)),
      ).mul(smoothstep(1.8, 3.35, d)),
    ),
  )

  const block = new T.BoxGeometry()
  const cylinder = new T.CylinderGeometry(0.5, 0.5, 1, 10)
  const pennant = new T.CylinderGeometry(0.5, 0, 1, 4)
  const bulbShape = new T.SphereGeometry(0.5, 6, 4)
  const obj = new T.Object3D(),
    p = new T.Vector3(),
    n = new T.Matrix3(),
    tint = new T.Color()
  const tiles = [[4, 4, 504, 110], [2, 122, 4, 2], ...signs.map((_, i) => [4, 132 + i * 96, 504, 88])]
  const position = [],
    normal = [],
    uv = [],
    color = [],
    details = [],
    weights = [],
    indices = []
  const batches = []
  function part(
    paint,
    x,
    y,
    s,
    w,
    h,
    depth,
    { rx = 0, ry = 0, rz = 0, shape = block, tile = blank, glow = 0, solid = false } = {},
  ) {
    const a = shape.attributes,
      base = position.length / 3
    const [u, v, du, dv] = tiles[tile]
    obj.position.set(x, y, -s)
    obj.scale.set(w, h, depth)
    obj.rotation.set(rx, ry, rz, 'YXZ')
    obj.updateMatrix()
    n.getNormalMatrix(obj.matrix)
    tint.setHex(paint)
    const timber = paint === oak || paint === spruce || paint === beam
    for (let i = 0; i < a.position.count; i++) {
      p.fromBufferAttribute(a.position, i).applyMatrix4(obj.matrix)
      position.push(p.x, p.y, p.z)
      p.fromBufferAttribute(a.normal, i).applyNormalMatrix(n)
      normal.push(p.x, p.y, p.z)
      color.push(tint.r, tint.g, tint.b)
      weights.push(timber ? 0.92 : 0)
      details.push(tint.r * glow, tint.g * glow, tint.b * glow, +solid)
      uv.push((u + a.uv.getX(i) * du) / 512, 1 - (v + (1 - a.uv.getY(i)) * dv) / 512)
    }
    for (const i of shape.index.array) indices.push(base + i)
  }
  function finish(name, x, y, s, animate) {
    const geometry = new T.BufferGeometry()
    for (const [key, values] of Object.entries({
      position,
      normal,
      uv,
      color,
      detail: details,
    })) {
      geometry.setAttribute(
        key,
        new T.Float32BufferAttribute(values, key === 'uv' ? 2 : key === 'detail' ? 4 : 3),
      )
      values.length = 0
    }
    surfaceUV(geometry, weights)
    weights.length = 0
    geometry.setIndex(indices)
    indices.length = 0
    geometry.translate(-x, -y, s)
    const mesh = new T.Mesh(geometry, material)
    mesh.position.set(x, y, -s)
    mesh.name = name
    mesh.castShadow = mesh.receiveShadow = true
    scene.add(mesh)
    batches.push({ mesh, s, animate })
  }
  const bulb = (x, y, s) =>
    part(0xffad36, x, y, s, 0.19, 0.22, 0.19, {
      shape: bulbShape,
      glow: evening ? 4 : 1,
    })
  const board = (name, x, y, s, w) => {
    part(oak, x, y, s, w + 0.1, w / 5 + 0.11, 0.24)
    part(snow, x, y, s - 0.13, w, w / 5, 0.05, {
      tile: 2 + signs.indexOf(name),
    })
    part(snow, x, y + w / 10 + 0.1, s, w + 0.19, 0.12, 0.39)
  }
  function post(x, s, y, width, paint = oak) {
    const h = height(s, x) - 0.75
    part(paint, x, (y + h) / 2, s, width, y - h, width, { tile: oakTile })
  }
  return { rider, part, cylinder, pennant, bulb, board, post, finish, batches }
}

const crossing = 116
export const BRIDGE = { s: crossing, x: routeX(crossing, -1) }

function bridge({ part, board, bulb, post, finish }) {
  // The deck spans both sides of the frozen cut. Keep the approach open
  // even if a skier is kicked up by the crate tower under the crossing.
  const { s, x } = BRIDGE
  const y = height(s, x) + 6.7
  part(beam, x, y, s, 22.8, 0.49, 3.3, { tile: oakTile })
  part(snow, x, y + 0.3, s, 22.9, 0.24, 3.37)
  for (const side of sides) {
    const abutment = x + 10.55 * side
    post(abutment, s, y, 2.3, basalt)
    part(iron, abutment, y - 0.56, s, 2.7, 0.65, 3.2)
    // A shallow stair wraps back onto the high snow bank.
    for (let i = 0; i < 8; i++) {
      const sx = abutment + side * (1.15 + 0.51 * i),
        stair = y + 0.19 - i * 0.39
      if (stair <= height(s, sx) - 0.5) break
      part(oak, sx, stair, s, 0.56, 0.45, 2.6, { tile: oakTile })
      part(snow, sx, stair + 0.3, s, 0.56, 0.16, 2.63)
    }
    part(iron, abutment, y + 2.72, s - 1.5, 0.18, 1.23, 0.18)
    part(gold, abutment, y + 3.33, s - 1.5, 0.41, 0.57, 0.41, { glow: 1.8 })
    part(iron, abutment, y + 3.65, s - 1.5, 0.65, 0.13, 0.65)
    part(snow, abutment, y + 3.78, s - 1.5, 0.66, 0.19, 0.66)
    for (const edge of sides) {
      const z = s + 1.44 * edge
      part(oak, x + 8.7 * side, y - 1.46, z, 4.35, 0.47, 0.48, {
        rz: -side * 0.67,
        tile: oakTile,
      })
      part(red, x, y + 1.99, z, 22.7, 0.22, 0.31)
      part(snow, x, y + 2.17, z, 22.8, 0.17, 0.36)
      for (let i = 0; i < 5; i++) {
        const cx = x + (i + 0.5) * side * 2.2
        for (const r of sides) part(beam, cx, y + 1.1, z, 2.55, 0.16, 0.16, { rz: r * 0.59 })
        part(red, cx + side * 1.1, y + 1.2, z, 0.22, 2, 0.22)
      }
    }
  }
  for (let i = -10; i <= 10; i++) {
    part(oak, x + i, y - 0.1, s, 0.28, 0.55, 3.86)
    if (Math.abs(i) >= 4) bulb(x + i, y - 0.47, s - 1.85)
  }
  board('BEKKEJUVET', x, y + 0.58, s - 2.02, 6.9)
  finish('Bekkejuvet • timber trestle', x, y, s)
}

function market({ part, board, post, bulb, finish }) {
  // Two open, scalloped canvas roofs staggered along the diagonal square.
  for (const [x, s, angle, paint] of [
    [6, 170, -0.24, red],
    [-5, 192, 0.3, blue],
  ]) {
    const y = height(s, x) + 5.1
    for (let i = -5; i <= 5; i++) {
      const dx = cos(angle) * i * 0.69,
        ds = sin(angle) * i * 0.69
      const col = i % 2 ? linen : paint
      for (const side of sides) {
        const cx = x + dx - side * sin(angle),
          z = s + ds + side * cos(angle)
        part(col, cx, y, z, 0.694, 0.16, 2.28, { ry: angle, rx: -side * 0.42 })
        part(col, cx - side * sin(angle), y - 0.57, z + side * cos(angle), 0.693, 0.38, 0.13, { ry: angle })
        if (!(i % 2)) bulb(cx, y - 0.87, z + side * cos(angle))
      }
    }
    for (const side of sides) {
      const px = x + side * cos(angle) * 3.59,
        ps = s + side * sin(angle) * 3.59
      post(px, ps, y + 0.47, 0.16)
      part(oak, px, y - 0.48, ps, 0.16, 0.19, 4.1, { ry: angle })
    }
    if (s === 170) {
      for (const offset of sides) part(oak, x + offset * 1.5, y - 0.03, s - 1.89, 0.12, 0.16, 1.91)
      board('TORGET', x, y + 0.08, s - 2.82, 4.55)
    }
  }
  finish('Torget • awnings', 0, height(181), 181)
}

// The gondola cabin translates along its haul rope. Its swing pivots at
// the hanger, so the roof never detaches as the cabin eases into the stop.
function cable({ part, cylinder, post, finish }) {
  const s = 220,
    y = height(s, 10) + 12.1
  const right = bounds(s).right + 1
  part(iron, (right - 42) / 2, y, s, right + 42, 0.079, 0.079)
  for (const x of [right, -42]) {
    post(x, s, y, 0.72, iron)
    part(snow, x, y + 0.42, s, 2, 0.22, 1.28)
    part(red, x, y, s, 1.9, 0.67, 1.19)
    for (const side of sides)
      part(iron, x + side * 0.57, y, s - 0.65, 0.48, 0.12, 0.48, {
        shape: cylinder,
        rx: PI / 2,
      })
  }
  finish('Grand • haul rope', 0, y, s)
  const x = 2
  part(iron, x, y, s, 1.6, 0.21, 0.25)
  for (const side of sides) {
    part(iron, x + side * 0.6, y - 0.78, s, 0.14, 1.72, 0.16, {
      rz: side * 0.32,
    })
    part(iron, x + side * 1.24, y - 2.82, s, 0.13, 2.6, 2.23)
  }
  part(red, x, y - 3.54, s, 3.89, 1.16, 2.38)
  part(iron, x, y - 2.34, s, 3.78, 1.46, 2.18)
  for (let i = -1; i <= 1; i++) {
    part(0x3f779b, x + i * 1.22, y - 2.32, s - 1.1, 1.07, 1.14, 0.08)
    part(0x82adc5, x + i * 1.22 - 0.26, y - 2.32, s - 1.15, 0.14, 1.17, 0.01, {
      rz: -0.25,
    })
  }
  part(linen, x, y - 3.36, s, 3.94, 0.22, 2.42)
  part(iron, x, y - 4.12, s, 3.72, 0.23, 2.19)
  part(red, x, y - 1.49, s, 4, 0.33, 2.55)
  part(snow, x, y - 1.25, s, 3.96, 0.2, 2.46)
  finish('Grand • cable car', x, y, s, (car, r, time, quiet) => {
    const phase = quiet ? 0 : 0.63 * time
    car.position.x = x + 6 * sin(phase)
    car.rotation.z = 0.053 * sin(phase)
  })
}

function elapsed(r, time, id) {
  if (r.broken[id]) {
    for (const hit of r.events) if (hit.id === id) return Math.max(0, time - hit.tick / HZ)
  }
  return 0
}

function mill({ part, post, cylinder, board, finish }) {
  const { x, base, s, id } = OBJECTS.find((o) => o.zone === 'mill' && o.kind === 'support')
  // A counterweighted derrick with its free end resting on the destructible
  // strut. After release the counterweight sinks and raises the arm.
  const hinge = x - 6.55,
    y = base + 4
  for (const row of [-0.75, 0.75]) {
    post(hinge, s + row, y + 0.76, 0.51, beam)
    part(iron, hinge, y + 0.13, s + row, 0.71, 0.94, 0.63)
    part(iron, hinge, y + 0.13, s + row, 0.4, 0.64, 0.4, {
      shape: cylinder,
      rx: PI / 2,
    })
  }
  // Crib of strapped, bark-on logs behind the winch.
  const yard = bounds(s).left - 0.62
  const ground = height(s, yard)
  for (let i = 0; i < 4; i++)
    for (let j = 0; j < 4 - i; j++) {
      const cx = yard + (j - (3 - i) * 0.5) * 0.92,
        cy = ground + 0.06 + i * 0.78
      part(beam, cx, cy, s, 0.93, 5.92, 0.93, { rx: PI / 2, shape: cylinder })
      part(spruce, cx, cy, s - 2.99, 0.74, 0.08, 0.74, {
        rx: PI / 2,
        shape: cylinder,
      })
      part(oak, cx + 0.02, cy, s - 3.04, 0.2, 0.03, 0.2, {
        rx: PI / 2,
        shape: cylinder,
      })
    }
  // Work lights have fixed stays independent of the winch.
  part(iron, hinge + 3.8, y + 1.55, s - 1.56, 8.7, 0.085, 0.085)
  part(iron, hinge, y + 0.9, s - 1.56, 0.14, 1.4, 0.14)
  part(iron, hinge, y + 0.45, s - 1.13, 0.14, 0.14, 1.04)
  for (const fixture of [-20, -17, -14]) {
    part(iron, fixture, y + 1.48, s - 1.56, 0.62, 0.17, 0.54)
    part(gold, fixture, y + 1.32, s - 1.56, 0.48, 0.2, 0.41, { glow: 2.3 })
  }
  // The downhill end of the mill has a rack of cut planks and a static circular saw.
  const stackX = bounds(s + 8).left - 1.2,
    stackY = height(s + 8, stackX)
  for (let i = 0; i < 6; i++) {
    part(i % 2 ? spruce : beam, stackX + sin(i) * 0.23, stackY + 0.23 * i, s + 8, 5.64, 0.22, 2.18, {
      tile: oakTile,
    })
  }
  for (const dx of [-1.7, 1.7]) part(iron, stackX + dx, stackY + 0.54, s + 8, 0.12, 1.51, 2.21)
  const cx = hinge - 0.62,
    cy = y - 1.68
  part(iron, cx, cy, s - 1.06, 1.95, 0.15, 1.95, { rx: PI / 2, shape: cylinder })
  for (let i = 0; i < 16; i++) {
    const a = (i * PI) / 8
    part(basalt, cx + 0.94 * cos(a), cy + 0.94 * sin(a), s - 1.07, 0.37, 0.3, 0.11, { rz: a + 0.77 })
  }
  part(gold, cx, cy, s - 1.18, 0.42, 0.28, 0.42, { rx: PI / 2, shape: cylinder })
  finish('Sagbruket • log yard', x, base, s)
  part(spruce, hinge + 1.86, y, s, 11.34, 0.55, 1.05, { tile: oakTile })
  part(snow, hinge + 1.86, y + 0.34, s, 11.37, 0.16, 1.11)
  for (const anchor of [-3.12, 6.58]) {
    part(iron, hinge + anchor, y, s, 0.48, 0.78, 1.21)
    const tilt = atan2(2, anchor)
    part(iron, hinge + anchor / 2, y + 1.26, s, hypot(2, anchor), 0.09, 0.09, {
      rz: -tilt,
    })
  }
  part(red, hinge, y + 1.04, s, 0.32, 2.72, 0.32)
  part(iron, hinge - 3.12, y - 1, s, 1.19, 1.63, 1.5)
  part(gold, hinge - 3.12, y - 0.8, s, 1.21, 0.24, 1.55)
  board('SAGBRUKET', hinge + 3.12, y + 0.42, s - 0.8, 5)
  finish('Sagbruket • release', hinge, y, s, (arm, r, time, quiet) => {
    const t = elapsed(r, time, id)
    arm.rotation.z = (quiet ? 0.24 : 0.5) * (1 - exp(-6 * t) * (cos(9 * t) + 0.67 * sin(9 * t)))
  })
}

function harbour({ part, cylinder, board, post, pennant, bulb, finish }) {
  const { x, s, base, id } = OBJECTS.find((o) => o.kind === 'bell')
  // Boards thinly overlay the playable snow to keep ski contacts faithful.
  for (let i = 0; i < 54; i++) {
    const ds = 338 + i * 0.5
    const rx = atan(slope(ds, 11))
    part([spruce, 0xab6738, 0x99512d][i % 3], 11.5, height(ds, 11) - 0.078, ds, 9, 0.2, 0.49, {
      rx,
      solid: true,
      tile: oakTile,
    })
  }
  // Match the two 5/6 m checker bands of the snow shader. Trim the
  // first and last painted cells to the deck edge.
  for (let i = 8; i <= 19; i++) {
    const left = Math.max(7, i / 1.2),
      right = Math.min(16, (i + 1) / 1.2)
    for (const j of [-1, 0])
      part(
        (i + j) % 2 ? snow : iron,
        (left + right) / 2,
        height(LENGTH, 11) + 0.026,
        LENGTH + (j + 0.5) / 1.2,
        right - left,
        0.01,
        1 / 1.2,
        { solid: true },
      )
  }
  for (let j = 0; j < 20; j++)
    part(spruce, 21, base - 0.11, 348 + j * 0.5, 10.12, 0.24, 0.487, { solid: true, tile: oakTile })
  for (const sx of [16.4, 20.9, 25.6])
    for (const ds of [348, 357.5]) {
      part(beam, sx, base - 0.46, ds, 0.62, 2.82, 0.62, { shape: cylinder })
      part(iron, sx, base + 0.57, ds, 0.65, 0.16, 0.65, { shape: cylinder })
      part(gold, sx, base + 0.8, ds, 0.64, 0.15, 0.64, { shape: cylinder, glow: 2.5 })
      part(snow, sx, base + 1.01, ds, 0.67, 0.16, 0.67, { shape: cylinder })
    }
  // Harbour light, reinforced base, gallery rail and lantern housing.
  for (let i = 0; i < 4; i++) {
    const size = 3 - i * 0.21
    part(i % 2 ? red : snow, 23, base + 0.92 + i * 1.84, 353, size, 1.84, size, { shape: cylinder })
    part(iron, 23, base + 1 + i * 1.84, 353 - 0.5 * size, 0.44, 0.69, 0.15)
  }
  part(iron, 23, base + 7.44, 353, 3.34, 0.31, 3.34, { shape: cylinder })
  part(gold, 23, base + 8.43, 353, 1.89, 1.79, 1.89, {
    shape: cylinder,
    glow: 1.6,
  })
  for (let i = 0; i < 8; i++) {
    const a = (i * PI) / 4
    part(iron, 23 + cos(a), base + 8.5, 353 + sin(a), 0.12, 1.89, 0.12)
  }
  part(iron, 23, base + 9.3, 353, 2.28, 0.33, 2.28, { shape: cylinder })
  part(red, 23, base + 9.94, 353, 3.12, 1.22, 3.12, {
    shape: pennant,
    rx: PI,
    ry: PI / 4,
  })
  for (const offset of sides) part(iron, 23 + 0.77 * offset, base + 4.57, 352.01, 0.15, 0.19, 1.8)
  for (let i = 0; i < 6; i++) {
    const a = (PI * i) / 3
    part(iron, 23 + 1.52 * cos(a), base + 7.85, 353 + 1.52 * sin(a), 0.073, 0.77, 0.073)
    part(iron, 23 + 1.32 * cos(a + PI / 6), base + 8.22, 353 + 1.32 * sin(a + PI / 6), 0.081, 0.081, 1.56, {
      ry: a + PI / 6,
    })
  }
  board('BRYGGA', 22.98, base + 4.57, 351.06, 5)
  const line = s + 6
  for (const side of sides) {
    post(x + side * 8.5, line, base + 7.18, 0.21, iron)
    part(gold, x + side * 8.5, base + 7.25, line, 0.4, 0.4, 0.4, {
      shape: cylinder,
    })
  }
  finish('Brygga • shore', x, base, line)
  // The line tears free on impact and tumbles past the rider.
  for (let i = -12; i <= 12; i++) {
    const dx = i * 0.68,
      y = base + 6 + dx * dx * 0.014
    part(iron, x + dx, y, line, 0.72, 0.046, 0.055, { rz: atan(0.028 * dx) })
    part([red, gold, blue][(i + 12) % 3], x + dx, y - 0.5, line, 0.67, 1, 0.099, { shape: pennant })
    if (i % 2 === 0) bulb(x + dx, y + 0.06, line)
  }
  finish('Klokka • pennants', x, base + 6, line, (flags, r, time, quiet) => {
    const t = elapsed(r, time, id)
    flags.position.y = base + 6 - Math.min(5.97, t * t * 10)
    flags.position.z = -line - Math.min(t, 0.75) * (quiet ? 1 : 5)
    flags.rotation.x = Math.min(1.55, t * 2.3)
    flags.rotation.z = quiet ? 0 : t * Math.sin(10 * t) * exp(-3 * t)
  })
}

// Small fishing smack moored at Brygga. Its buoyancy follows replay time
// and stops in reduced motion. The entire boat costs one moving draw.
function boat({ part, cylinder, bulb, finish }) {
  const x = 22.9,
    y = SEA_LEVEL,
    s = 345.9
  const hull = new T.CylinderGeometry(0.5, 0.36, 1, 16)
  // Pinch the waterline at the bow and broaden the transom.
  for (let i = 0; i < hull.attributes.position.count; i++) {
    const pos = hull.attributes.position
    const dx = pos.getX(i)
    pos.setZ(i, pos.getZ(i) * (1 + 0.76 * dx))
  }
  hull.computeVertexNormals()
  part(red, x, y + 0.09, s, 7.4, 1.12, 2.65, { shape: hull })
  part(linen, x, y + 0.67, s, 7.56, 0.23, 2.7, { shape: hull })
  part(iron, x, y + 0.81, s, 7.65, 0.12, 2.81, { shape: hull })
  part(spruce, x, y + 0.88, s, 6.99, 0.08, 2.54, { shape: hull, tile: oakTile })
  part(linen, x - 0.59, y + 1.76, s, 2.05, 1.78, 1.77)
  part(iron, x - 0.59, y + 2.13, s, 2.09, 0.81, 1.8)
  for (const j of [-1, 0, 1]) {
    part(blue, x - 0.59 + j * 0.65, y + 2.13, s - 0.91, 0.54, 0.65, 0.04)
    part(linen, x - 0.23 + j * 0.71, y + 2.13, s - 0.91, 0.07, 0.86, 0.08)
  }
  part(red, x - 0.59, y + 2.69, s, 2.4, 0.21, 2.08)
  part(snow, x - 0.59, y + 2.82, s, 2.45, 0.14, 2.12)
  part(iron, x - 0.26, y + 3.94, s, 0.12, 2.25, 0.12)
  part(iron, x - 0.26, y + 4.53, s, 1.38, 0.091, 0.11)
  bulb(x - 0.26, y + 5.12, s)
  part(gold, x + 1.79, y + 1.31, s, 1.47, 0.82, 1.41, { tile: oakTile })
  part(gold, x + 1.78, y + 2.2, s, 0.11, 2.98, 0.13, { rz: -0.31 })
  part(iron, x + 2.29, y + 2.67, s, 0.04, 1.67, 0.04)
  for (let i = -1; i <= 1; i++)
    part(iron, x + i * 1.49 + 0.55, y + 0.56, s - 1.28, 0.64, 0.83, 0.47, { shape: cylinder })
  part(iron, x - 2.41, y + 1.25, s, 0.27, 1.19, 0.27)
  part(red, x - 2.42, y + 1.77, s, 0.33, 0.26, 0.33)
  finish('Brygga • fishing smack', x, y, s, (mesh, r, time, quiet) => {
    mesh.position.y = y + (quiet ? 0 : 0.078 * sin(2.61 * time))
    mesh.rotation.x = quiet ? 0 : 0.037 * sin(time * 2.02)
    mesh.rotation.z = quiet ? 0 : 0.025 * cos(time * 1.83)
  })
}

export function landmarks(scene, { evening, reduced, light, tier }) {
  const materials = kit(scene, evening, light, tier > 0)
  bridge(materials)
  market(materials)
  cable(materials)
  mill(materials)
  harbour(materials)
  boat(materials)
  return (r, time) => {
    materials.rider.value.set(r.x, r.y + 0.86, -r.s)
    for (const { mesh, s, animate } of materials.batches) {
      mesh.visible = s - r.s < 184 && r.s - s < 46
      if (mesh.visible && animate) animate(mesh, r, time, reduced.matches)
    }
  }
}
