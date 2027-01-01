import { detailEnabled } from '../../gpu/detail-policy.js'
import * as T from 'three/webgpu'
import { assets } from '../../core/assets.js'
import { kitchenWall } from './kitchenwall.js'
import { fireplace } from './fireplace.js'
import { oilFinish, tapestry } from './cabin-surface.js'
import { calderaFinish } from '../../gpu/caldera.js'
import { rng } from '../../alpine.js'

const sides = [-1, 1]
const trusses = [26 + 2 / 3, 34, 41 + 1 / 3]
const oak = 0xc4bea9,
  tar = 0x3c322f,
  band = 0x4a4642,
  trim = 0xe9eceb
const cream = 0xe4c898,
  brass = 0xd3a067,
  iron = 0x332e2b
const plain = 'hardware',
  lamps = 'glass and lamps'
const pi = Math.PI

// Albedo is sRGB. The matching OpenGL tangent normals and roughness are
// linear data. All dimensions below are real metres, including UV repeats.
async function materials(compact, pom) {
  async function surface(name, amount, roughness) {
    const load = async (suffix) => {
      const t = await assets.texture('/hytta/textures/' + name + '_' + suffix + '.webp', { priority: 'high' })
      if (suffix === 'relief') t.name = suffix
      if (suffix === 'diff') t.colorSpace = T.SRGBColorSpace
      t.wrapS = t.wrapT = T.RepeatWrapping
      t.anisotropy = compact ? 2 : 4
      return t
    }
    const relief = pom && (name === 'floor' || name === 'stone')
    const [map, normalMap, roughnessMap] = await Promise.all([
      load('diff'),
      load('nor_gl'),
      relief ? load('relief').catch(() => load('rough')) : load('rough'),
    ])
    const material = new T.MeshStandardNodeMaterial({
      vertexColors: true,
      map,
      normalMap,
      normalScale: new T.Vector2(amount, amount),
      roughnessMap,
      roughness,
    })
    material.userData.relief = relief && roughnessMap.name === 'relief'
    return material
  }
  const [oak, floor, slate, wool] = await Promise.all([
    surface('wood', 0.87, 0.88),
    surface('floor', 0.85, 0.78),
    surface('stone', 0.78, 1),
    surface('wool', 0.73, 1),
  ])
  const hardware = new T.MeshStandardNodeMaterial({ vertexColors: true, metalness: 0.58, roughness: 0.42 })
  if (!compact) {
    oilFinish(oak, floor)
    calderaFinish(hardware, 'brass', { repeat: [2, 2], strength: 0.74, contrast: 0.62, roughness: 0.46 })
  }
  tapestry(wool)
  return {
    oak,
    floor,
    slate,
    wool,
    hardware,
    [lamps]: new T.MeshBasicMaterial({ vertexColors: true }),
  }
}

// A small radius catches grazing light on the jambs, moulding and posts.
// Build in unit space, compensating for the later non-uniform scale.
function easedBlock(w, h, d) {
  const shape = new T.BoxGeometry(1, 1, 1, 3, 3, 3)
  const { position, normal, uv } = shape.attributes
  const radius = Math.min(0.005, 0.17 * Math.min(w, h, d))
  const outer = (x) => (Math.abs(x) > 0.4 ? Math.sign(x) : 0)
  const round = (x, r, k) => Math.sign(x) * (0.5 - r * (1 - Math.abs(outer(x)) * k))
  const inset = (u, r) => (u === 0 || u === 1 ? u : u < 0.5 ? r : 1 - r)
  // Keep a flat projection axis for the grain on each face.
  shape.userData.face = normal.clone()
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i),
      y = position.getY(i),
      z = position.getZ(i)
    const k = 1 / Math.hypot(outer(x), outer(y), outer(z))
    position.setXYZ(i, round(x, radius / w, k), round(y, radius / h, k), round(z, radius / d, k))
    uv.setXY(
      i,
      inset(uv.getX(i), radius / (normal.getX(i) ? d : w)),
      inset(uv.getY(i), radius / (normal.getY(i) ? d : h)),
    )
    normal.setXYZ(i, outer(x) * w, outer(y) * h, outer(z) * d)
  }
  return shape
}

function tassel(side, random, compact) {
  const tuft = new T.PlaneGeometry(1, 1, compact ? 1 : 2, compact ? 2 : 3).rotateX(-pi / 2)
  const { position } = tuft.attributes
  const contact = new Float32Array(position.count)
  const bend = random() - 0.5
  for (let i = 0; i < position.count; i++) {
    const t = 0.5 + side * position.getZ(i)
    const x = position.getX(i)
    const knot = Math.sin(t * pi)
    const rise = 0.002 * (1 - t) + 0.0007 * knot
    position.setX(i, x * (1 - 0.25 * knot - 0.42 * t ** 3) + bend * t ** 2)
    position.setY(i, 0.0002 + rise * (1 - 0.6 * Math.abs(x)))
    contact[i] = (0.6 + 0.4 * Math.min(t * 3, 1)) * (compact ? 0.84 : 1 - 0.62 * Math.abs(x))
  }
  tuft.computeVertexNormals()
  return tuft.setAttribute('contact', new T.BufferAttribute(contact, 1))
}

// Each wall is built in local metres, with positive Z facing the room.
// All objects using the same set of scans share one indexed drawing.
function joinery(scene, stock, random) {
  const frame = new T.Object3D(),
    piece = new T.Object3D()
  const normal = new T.Matrix3(),
    p = new T.Vector3(),
    tint = new T.Color()
  const batches = new Map()
  const courses = rng(2191)
  const mouldings = new Map()
  const block = new T.BoxGeometry()
  function wall(x, s, angle = 0) {
    frame.position.set(x, 0, -s)
    frame.rotation.y = angle
    frame.updateMatrix()
  }
  function part(color, x, y, z, w, h, d, surface = plain, shape = block, angle = 0, glow = 0) {
    const key = glow ? lamps : surface
    if (key === 'oak' && shape === block && y < 7) {
      const dimensions = [w, h, d].join()
      if (!mouldings.has(dimensions)) mouldings.set(dimensions, easedBlock(w, h, d))
      shape = mouldings.get(dimensions)
    }
    if (!batches.has(key))
      batches.set(key, {
        position: [],
        normal: [],
        color: [],
        uv: [],
        weave: [],
        index: [],
      })
    const batch = batches.get(key)
    const first = batch.position.length / 3
    const a = shape.attributes
    piece.position.set(x, y, z)
    piece.rotation.z = angle
    piece.scale.set(w, h, d)
    piece.updateMatrix()
    piece.matrix.premultiply(frame.matrix)
    normal.getNormalMatrix(piece.matrix)
    tint.setHex(color)
    // Select one of the 13 sawn boards, then offset and flip the grain.
    const u0 = random(),
      v0 = (Math.floor(random() * 13) + 0.055) / 13
    const grain = (random() > 0.5 ? 1 : -1) / (2.72 + 0.61 * random())
    const floorRow = key === 'floor' ? Math.floor(courses() * 16) : 0
    const span = key === 'floor' ? (courses() > 0.5 ? -w : w) / (3.52 + courses() * 0.62) : 0
    const field = shape.userData.field
    const across = Math.round(w / 0.58),
      along = Math.round(d / 0.58)
    for (let i = 0; i < a.position.count; i++) {
      p.fromBufferAttribute(a.position, i).applyMatrix4(piece.matrix)
      batch.position.push(p.x, p.y, p.z)
      const u = a.uv.getX(i),
        v = a.uv.getY(i)
      let light = glow || 1
      if (key === 'wool') batch.weave.push(u * across, v * along, field ? 1 : 0)
      if (a.color) {
        // The Blender kit has authored linen coordinates and patina.
        batch.uv.push(u, v * (key === 'wool' ? h / 5.22 : 1))
        if (key === 'wool') light *= 1.94
      } else if (key === 'oak') {
        // Turn the grain along the ridge beam and let sawn ends expose
        // short sections of grain instead of stretching a whole beam.
        const face = shape.userData.face ?? a.normal
        const faceX = Math.abs(face.getX(i)) > 0.99
        const faceY = Math.abs(face.getY(i)) > 0.99
        const ridge = d > w && d > 1
        const run = ridge && faceY ? v : u
        const cross = ridge && faceY ? u : v
        batch.uv.push(u0 + run * (faceX || (ridge && faceY) ? d : w) * grain, v0 + (cross * 0.89) / 13)
        if (a.contact) light *= a.contact.getX(i)
        else if (shape !== block && !shape.userData.face)
          light *= 0.6 + 0.4 * Math.min(1, Math.min(v, 1 - v) * 6)
      } else if (key === 'floor') {
        // The sixteen courses in the scan start 7 texels below the edge.
        batch.uv.push(u0 + u * span, 1 - 7 / 1024 - (floorRow + 0.978 - 0.956 * v) / 16)
        light *= a.contact.getX(i)
      } else if (key === 'wool') {
        if (h > 1.2 || shape === block) batch.uv.push((u * w) / 0.34, (v * h) / 0.34)
        else {
          batch.uv.push(p.x / 0.37, -p.z / 0.37)
          if (a.contact) light *= a.contact.getX(i)
          if (field) light *= 0.9 + 0.2 * random()
        }
        light *= 2.13
      } else batch.uv.push(u, v)
      if (!glow) {
        const edge = Math.min(10 - Math.abs(p.x), 50 + p.z)
        light *= 0.61 + 0.39 * Math.max(0, Math.min(1, edge * 1.35 + Math.min(p.y, 7 - p.y) * 1.35))
      }
      if (a.color) batch.color.push(a.color.getX(i) * light, a.color.getY(i) * light, a.color.getZ(i) * light)
      else batch.color.push(tint.r * light, tint.g * light, tint.b * light)
      p.fromBufferAttribute(a.normal, i).applyNormalMatrix(normal)
      batch.normal.push(p.x, p.y, p.z)
    }
    const indices = shape.index.array
    // Mirroring the left tieback also reverses its winding.
    if (w < 0) {
      for (let i = 0; i < indices.length; i += 3)
        batch.index.push(first + indices[i], first + indices[i + 2], first + indices[i + 1])
    } else for (const index of indices) batch.index.push(first + index)
  }
  function finish() {
    for (const [name, batch] of batches) {
      const geo = new T.BufferGeometry()
      geo.setIndex(batch.index)
      for (const attr of ['position', 'normal', 'color', 'uv'])
        geo.setAttribute(attr, new T.Float32BufferAttribute(batch[attr], attr === 'uv' ? 2 : 3))
      if (batch.weave.length) geo.setAttribute('weave', new T.Float32BufferAttribute(batch.weave, 3))
      const mesh = new T.Mesh(geo, stock[name])
      mesh.name = 'Hytta · ' + name
      mesh.receiveShadow = name !== lamps
      scene.add(mesh)
    }
  }
  return { wall, part, finish }
}

// Subdivide only around the feet of the decorations and bake their soft
// contact shadows into the oak. No decals to sort at grazing angles.
function sillTop(width, feet) {
  if (!feet.length) return
  const cuts = [-0.5, 0.5]
  for (const [x, , r] of feet) {
    for (const t of [-2, -1, 0, 1, 2]) cuts.push((x + t * r) / width)
  }
  cuts.sort((a, b) => a - b)
  const box = new T.BoxGeometry(1, 1, 1, cuts.length - 1, 1, 9)
  const { position, uv, normal } = box.attributes
  const contact = new Float32Array(position.count).fill(1)
  for (let i = 0; i < position.count; i++) {
    const u = cuts[Math.round((position.getX(i) + 0.5) * (cuts.length - 1))]
    position.setX(i, u)
    if (!normal.getX(i)) uv.setX(i, 0.5 + (normal.getZ(i) < 0 ? -u : u))
    if (normal.getY(i) <= 0) continue
    for (const [x, z, rx, rz] of feet) {
      const dx = (u * width - x) / rx
      const dz = (0.27 + position.getZ(i) * 0.51 - z) / rz
      contact[i] *= 1 - 0.93 * Math.exp(-(dx * dx + dz * dz))
    }
  }
  return box.setAttribute('contact', new T.BufferAttribute(contact, 1))
}

export async function interior({ scene, mobile, tier, renderer }) {
  const compact = mobile || tier === 0
  const random = rng(2907)
  const [stock, installFireplace, installKitchen, kit, advent] = await Promise.all([
    // The WebGL build held 60 Hz but repeatedly lost uncapped headroom.
    // Keep the full path available there via ?grafikk=ultra&realism=pom.
    materials(compact, !compact && tier === 2 && detailEnabled('pom', !!renderer?.backend?.isWebGPUBackend)),
    fireplace(),
    kitchenWall(),
    assets.model('/hytta/fittings.glb', { priority: 'high' }),
    assets.model('/hytta/advent.glb', { priority: 'high' }),
  ])
  const fittings = Object.fromEntries(kit.scene.children.map((m) => [m.name, m.geometry]))
  const ornaments = Object.fromEntries(advent.scene.children.map((m) => [m.name, m.geometry]))
  const { wall, part, finish } = joinery(scene, stock, random)
  const rod = new T.CylinderGeometry(0.5, 0.5, 1, compact ? 7 : 10)
  const globe = new T.SphereGeometry(0.5, compact ? 6 : 10, compact ? 4 : 7)
  // Only the last metre at each end needs extra vertices to darken
  // the joint with the wall. Grain and light are sampled per fragment.
  function board(rows) {
    const sheet = new T.PlaneGeometry(1, 1, 3, rows)
    const { position, uv } = sheet.attributes
    for (let i = 0; i < position.count; i++) {
      const u = [0, 0.035, 0.965, 1][i % 4]
      position.setX(i, u - 0.5)
      uv.setX(i, u)
    }
    return sheet
  }
  // Close to the toy, a printed groove reads as a stripe. Sink the
  // shoulders of each board by 1.2 mm and shade the lip of the joint.
  const floor = board(5).rotateX(-pi / 2)
  const edge = new Float32Array(floor.attributes.position.count)
  for (let i = 0; i < edge.length; i++) {
    const row = Math.floor(i / 4)
    const v = [0, 0.01, 0.024, 0.976, 0.99, 1][row]
    const side = Math.min(row, 5 - row)
    floor.attributes.position.setY(i, [-0.0012, -0.0002, 0][side])
    floor.attributes.position.setZ(i, v - 0.5)
    floor.attributes.uv.setY(i, 1 - v)
    edge[i] = [0.42, 0.91, 1][side]
  }
  floor.setAttribute('contact', new T.BufferAttribute(edge, 1))
  floor.computeVertexNormals()
  const rug = new T.PlaneGeometry().rotateX(-pi / 2)
  const log = board(6)
  // Broad hand-hewn centre, rounded shoulders and a narrow chink.
  const a = log.attributes.position
  for (let i = 0; i < a.count; i++) {
    const v = [0.5, 0.435, 0.33, 0, -0.33, -0.435, -0.5][Math.round((0.5 - a.getY(i)) * 6)]
    a.setXYZ(i, a.getX(i), v, 0.5 - 0.43 * (2 * v) ** 6)
  }
  log.computeVertexNormals()
  wall(0, 0)
  // Visible hairlines, backed by the dark subfloor so there are no cracks
  // to the sky at a grazing angle when the player tumbles.
  part(0x433329, 0, -0.004, -34, 20, 1, 32, plain, rug)
  const spacing = 1 / 6
  for (let i = 0; i < 192; i++)
    part(0xefeef4, 0, 0, -18 - (i + 0.5) * spacing, 20, 1, spacing - 0.0012, 'floor', floor)

  // Individual flat-weave rugs define the dining, reading and hearth
  // groups. The selvedges and borders are woven bands of the same wool.
  const fringe = rng(8841)
  const tufts = new Map(
    sides.map((side) => [side, Array.from({ length: 8 }, () => tassel(side, fringe, compact))]),
  )
  function runner(x, s, w, d, field, accent) {
    // The 3 mm pile matches the miniature ski's floor clearance.
    const strip = (cx, cs, width, depth, tint) => part(tint, cx, 0.003, -cs, width, 1, depth, 'wool', rug)
    const inset = 0.19
    const colors = [field, field, 0xf0dbc2, accent, field, accent, 0xf9e9d0, field, field]
    const widths = [0.14, 0.055, 0.016, 0.029, 0.035, 0.076, 0.021, 0.026, 0.115]
    part(0x53473e, x, 0.001, -s, w + 0.009, 1, d + 0.009, plain, rug)
    for (const side of sides) {
      let edge = 0
      for (const [i, width] of [0.035, 0.018, 0.026, 0.021, 0.09].entries()) {
        strip(
          x + side * (w / 2 - edge - width / 2),
          s,
          width,
          d,
          [accent, 0xffeacc, field, 0xf0dac2, accent][i],
        )
        edge += width
      }
      edge = 0
      for (const [i, depth] of widths.entries()) {
        strip(x, s + side * (d / 2 - edge - depth / 2), w - inset * 2, depth, colors[i])
        edge += depth
      }
      const threads = Math.round(w / (compact ? 0.048 : 0.024))
      for (let i = 0; i < threads; i++) {
        const length = 0.068 + 0.033 * fringe()
        part(
          fringe() < 0.5 ? 0xe5d6c4 : 0xf0e1ca,
          x + w * ((i + 0.43 + fringe() * 0.14) / threads - 0.5),
          0,
          -s + side * (d / 2 + length / 2 - 0.004),
          (w * 0.73) / threads,
          1,
          length,
          'wool',
          tufts.get(side)[Math.floor(fringe() * 8)],
        )
      }
    }
    const length = d - 2 * widths.reduce((a, b) => a + b, 0)
    part(field, x, 0.003, -s, w - inset * 2, 1, length, 'wool', weave)
  }
  const weave = new T.PlaneGeometry(1, 1, 24, 32).rotateX(-pi / 2)
  weave.userData.field = true
  runner(0, 29.875, 4.85, 20.65, 0x8d3431, 0x374a40)
  runner(-5.93, 23.5, 4.63, 4.78, 0xbfbcb3, 0x565d61)
  runner(-6.12, 29.48, 6.14, 5.62, 0xb0a290, 0x586362)
  runner(5.54, 34.4, 4.62, 5.1, 0x8e3531, 0xc1b49b)
  runner(0, 43.76, 6.8, 6.72, 0xe0c8a8, 0x873c2f)
  function lamp(x) {
    part(iron, x, 3.46, 0.36, 0.2, 0.63, 0.12)
    part(iron, x, 0, 0, 1, 1, 1, plain, fittings.sconce)
    part(cream, x, 0, 0, 1, 1, 1, plain, fittings.chimney, 0, 3.6)
  }
  // The thresholds are above the skirting, with the leaves recessed
  // behind two wide jambs. Only a sliver of light escapes the hallway.
  function doorway(x, hinge, lit) {
    part(iron, x, 1.23, 0.215, 1.12, 2.46, 0.04)
    part(oak, x, 0.037, 0.278, 1.35, 0.074, 0.34, 'oak')
    for (const side of sides) {
      part(trim, x + side * 0.599, 1.24, 0.247, 2.48, 0.144, 0.28, 'oak', undefined, pi / 2)
      part(oak, x + side * 0.517, 1.24, 0.297, 2.48, 0.032, 0.138, 'oak', undefined, pi / 2)
    }
    part(trim, x, 2.515, 0.245, 1.37, 0.19, 0.31, 'oak')
    part(oak, x, 2.632, 0.26, 1.42, 0.057, 0.36, 'oak')
    part(oak, x, 1.245, 0.247, 2.307, 0.982, 0.043, 'oak', undefined, pi / 2)
    // Three inset panels, a raised central field and blacksmith strap hinges.
    for (const [y, h] of [
      [0.55, 0.61],
      [1.12, 0.31],
      [1.85, 0.89],
    ]) {
      part(tar, x, y, 0.27, 0.743, h, 0.018)
      part(trim, x, y, 0.283, h - 0.034, 0.703, 0.018, 'oak', undefined, pi / 2)
      part(oak, x, y, 0.302, h - 0.093, 0.64, 0.031, 'oak', undefined, pi / 2)
    }
    for (const y of [0.316, 2.205]) {
      part(iron, x + hinge * 0.5, y, 0.355, 0.035, 0.17, 0.035, plain, rod)
      part(iron, x + hinge * 0.362, y, 0.324, 0.287, 0.049, 0.028)
      part(iron, x + hinge * 0.22, y, 0.324, 0.067, 0.067, 0.029, plain, undefined, pi / 4)
      for (const dx of [0.22, 0.42]) part(brass, x + hinge * dx, y, 0.341, 0.025, 0.025, 0.021, plain, globe)
    }
    part(iron, x - hinge * 0.424, 1.078, 0.316, 0.088, 0.21, 0.032)
    part(brass, x - hinge * 0.424, 1.128, 0.36, 0.069, 0.067, 0.09, plain, globe)
    part(brass, x - hinge * 0.369, 1.128, 0.402, 0.031, 0.166, 0.031, plain, rod, pi / 2)
    if (lit) part(0xffc475, x, 0.085, 0.263, 1, 0.018, 0.02, plain, undefined, 0, 1.35)
  }

  // Rutevev wall hangings between the windows, below the sconces.
  function hanging(x, base) {
    part(iron, x, 2.858, 0.427, 0.036, 1.24, 0.036, plain, rod, pi / 2)
    part(base, x, 2.122, 0.423, 1.01, 1.45, 0.034, 'wool')
    for (const y of [1.515, 2.734]) {
      part(0xe2bb88, x, y, 0.446, 1, 0.047, 0.008, 'wool')
      part(0xbe6842, x, y + 0.058, 0.446, 1, 0.026, 0.008, 'wool')
    }
    for (const side of sides) {
      part(0xd19965, x + side * 0.452, 2.12, 0.445, 0.022, 1.435, 0.008, 'wool')
      for (const y of [1.79, 2.46]) {
        part(0xcda580, x + side * 0.3, y, 0.452, 0.112, 0.112, 0.012, 'wool', undefined, pi / 4)
      }
    }
    for (const [size, tint, z] of [
      [0.548, 0xf3dfba, 0.447],
      [0.464, 0xb75a34, 0.458],
      [0.298, base, 0.469],
      [0.153, 0xe0ab69, 0.48],
    ]) {
      part(tint, x, 2.13, z, size, size, 0.01, 'wool', undefined, pi / 4)
    }
    for (let i = -9; i <= 9; i++) part(0xc5a68a, x + i * 0.051, 1.355, 0.418, 0.026, 0.124, 0.018, 'wool')
  }
  function windowBay(x, short, corner, { arch, pots = [], star } = {}) {
    for (const side of sides) {
      part(trim, x + side * 2.16, 3.3, 0.175, 3.83, 0.24, 0.24, 'oak', undefined, pi / 2)
      part(band, x + side * 2.03, 3.3, 0.228, 0.055, 3.62, 0.12)
      part(trim, x, 3.3 + side * 1.83, 0.18, 4.65, 0.2, 0.26, 'oak')
      part(band, x, 3.3 + side * 1.72, 0.23, 4.23, 0.055, 0.12)
      part(iron, x + side * 0.68, 3.3, 0.19, 0.071, 3.5, 0.079)
      part(band, x + side * 0.68, 3.3, 0.231, 0.03, 3.5, 0.039)
      part(brass, x + side * 2.89, 5.43, 0.39, 0.12, 0.12, 0.12, plain, globe)
      if (side === corner) continue
      // Cropped linen over the worktop and bookcases leaves the tops clear.
      const height = short ? 2.92 : 5.22
      const cx = x + side * 2.18
      part(cream, cx, 5.37, 0.46, side, height, 1, 'wool', fittings.folds)
      part(brass, cx, 5.37, 0.46, side, 1, 1, plain, fittings.rings)
      part(brass, cx + side * 0.23, 5.37 - 0.615 * height, 0.46, side, 1, 1, plain, fittings.cord)
    }
    part(iron, x, 3.3, 0.19, 4.14, 0.084, 0.083)
    part(band, x, 3.3, 0.234, 4.14, 0.031, 0.031)
    part(oak, x, 1.37, 0.27, corner ? 4.68 : 4.9, 0.14, 0.54, 'oak')
    part(iron, x, 5.43, 0.39, 0.06, 5.73, 0.06, plain, rod, pi / 2)
    const width = corner ? 4.64 : 4.83
    const sill = 1.4665
    const feet = []
    if (arch != null) {
      part(iron, x + arch, sill, 0.38, 1, 1, 1, plain, ornaments.arch)
      part(cream, x + arch, sill, 0.38, 1, 1, 1, plain, ornaments.flames, 0, 6.2)
      for (const side of sides) feet.push([arch + 0.192 * side, 0.38, 0.05, 0.078])
    }
    for (const [dx, size] of pots) {
      part(cream, x + dx, sill, 0.341, size, size, size, plain, ornaments.poinsettia)
      feet.push([dx, 0.341, 0.11 * size, 0.11 * size])
    }
    if (star) {
      const [y, size] = star
      const top = y + 0.43 * size
      part(brass, x, (top + 5.08) / 2, 0.305, 0.004, 5.08 - top, 0.004)
      part(cream, x, y, 0.305, size, size, size, plain, ornaments.paper, 0, 2.1)
    }
    part(trim, x, 1.45, 0.27, width, 0.033, 0.51, 'oak', sillTop(width, feet))
  }
  function logs(width) {
    part(tar, 0, 3.5, -0.13, width, 7, 0.24)
    const courses = 21
    const colors = [0xebe7e5, 0xfaf6ed, 0xf3f0ee, 0xe1e2e3]
    for (let row = 0; row < courses; row++) {
      const height = 7 / courses
      const color = colors[Math.floor(random() * colors.length)]
      part(color, 0, (row + 0.5) * height, 0, width, height - 0.003, 0.18 + random() * 0.051, 'oak', log)
    }
    part(oak, 0, 0.12, 0.123, width, 0.24, 0.146, 'oak')
    part(trim, 0, 0.256, 0.138, width, 0.043, 0.148, 'oak')
  }
  for (const side of sides) {
    wall(10 * side, 34, (-side * pi) / 2)
    logs(32)
    if (side > 0) doorway(14.43, -1, true)
    hanging(side * (34 - trusses[2]), side > 0 ? 0x453735 : 0x3f5a59)
    const ledges =
      side > 0
        ? [{ pots: [[0.96, 0.91]] }, {}, { star: [4.03, 1.1] }, { arch: -0.98 }]
        : [
            { star: [3.85, 0.89] },
            {
              arch: 0,
              pots: [
                [-1.16, 1],
                [1.24, 0.78],
              ],
            },
          ]
    for (const [i, s] of [23, 30 + 1 / 3, 37 + 2 / 3, 45].entries())
      windowBay(side * (34 - s), side > 0 ? s < 31 : s > 30 && s < 38, 0, ledges[i])
    for (const s of [18.4, ...trusses, 49.6]) {
      const x = side * (34 - s)
      part(oak, x, 3.5, 0.138, 7, 0.46, 0.33, 'oak', undefined, pi / 2)
      for (const y of [0.3, 6.48]) {
        part(band, x, y, 0.157, 0.48, 0.214, 0.354)
        for (const dx of [-0.16, 0.16]) part(brass, x + dx, y, 0.342, 0.044, 0.044, 0.032, plain, globe)
      }
      if (trusses.includes(s) && !(side > 0 && s === trusses[0])) lamp(x)
    }
  }
  wall(0, 0)
  part(oak, 0, 9.68, -34, 0.52, 0.6, 32, 'oak')
  for (const side of sides) {
    const slope = -side * Math.atan(0.3)
    for (let i = 0; i < 64; i++)
      part(
        i % 2 ? 0xf7ece0 : 0xf0e9df,
        side * 5,
        8.5,
        -18.25 - i / 2,
        10.55,
        0.17,
        0.501,
        'oak',
        undefined,
        slope,
      )
    for (const s of trusses) {
      part(oak, side * 5, 8.24, -s, 10.45, 0.37, 0.48, 'oak', undefined, slope)
      part(oak, side * 8.78, 5.69, -s, 3.02, 0.32, 0.32, 'oak', undefined, (-side * pi) / 4)
      part(oak, side * 2, 8.04, -s, 4.72, 0.26, 0.26, 'oak', undefined, -side * 0.55)
      part(band, side * 5.25, 6.88, -s, 0.26, 0.56, 0.5)
      for (const y of [6.76, 7]) part(brass, side * 5.25, y, -s + 0.26, 0.07, 0.07, 0.04, plain, globe)
    }
  }
  for (const s of trusses) {
    part(oak, 0, 6.87, -s, 20, 0.48, 0.44, 'oak')
    part(oak, 0, 8.18, -s, 2.8, 0.34, 0.34, 'oak', undefined, pi / 2)
    part(band, 0, 6.87, -s, 0.61, 0.56, 0.53)
  }

  part(brass, 0, 0, -24, 1, 1, 1, plain, fittings.pendant)
  part(cream, 0, 0, -24, 1, 1, 1, plain, fittings.opal, 0, 5.2)

  wall(0, 50)
  logs(20)
  for (let i = 0; i < 6; i++) part(oak, 0, 7.25 + i * 0.5, 0, 20 - (i * 10) / 3, 0.5, 0.2, 'oak', log)
  for (const side of sides) {
    windowBay(side * 6, false, side, side > 0 ? { star: [3.86, 1.07] } : { arch: 0.21, pots: [[1.19, 0.88]] })
    doorway(side * 9.024, side, side > 0)
    part(oak, side * 3.22, 3.5, 0.14, 7, 0.29, 0.33, 'oak', undefined, pi / 2)
    lamp(side * 3.22)
  }
  installFireplace(scene, stock)
  installKitchen(scene, stock)
  // Split antlers on a dark pine escutcheon above the mantel.
  const tine = new T.CylinderGeometry(0.018, 0.5, 1, 8)
  part(tar, 0, 4.54, 1.03, 1.03, 1.31, 0.24, plain, globe)
  part(band, 0, 4.54, 1.09, 0.88, 1.14, 0.24, plain, globe)
  for (const side of sides) {
    const branch = (x, y, u, v, r, shape = rod) =>
      part(
        cream,
        (side * (x + u)) / 2,
        (y + v) / 2,
        1.23,
        r,
        Math.hypot(u - x, v - y),
        r,
        plain,
        shape,
        Math.atan2(side * (x - u), v - y),
      )
    branch(0.08, 4.22, 0.74, 4.54, 0.163)
    branch(0.74, 4.54, 1.37, 4.64, 0.138)
    branch(1.37, 4.64, 1.92, 5.01, 0.122)
    branch(1.92, 5.01, 2.12, 5.71, 0.121, tine)
    branch(0.45, 4.38, 0.39, 4.97, 0.119, tine)
    branch(0.91, 4.54, 0.71, 5.42, 0.137, tine)
    branch(1.27, 4.6, 1.49, 5.53, 0.131, tine)
    branch(1.72, 4.84, 2.38, 5.04, 0.106, tine)
  }
  finish()
  return () => {}
}
