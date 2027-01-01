import { looseObjects, scatter } from '../loose.js'
import * as T from 'three/webgpu'
import {
  Fn,
  diffuseColor,
  float,
  vec2,
  vec3,
  varying,
  positionLocal,
  mix,
  abs,
  fract,
  floor,
  smoothstep,
  texture,
  fwidth,
  step,
  materialColor,
  positionView,
  positionGeometry,
  normalGeometry,
  cameraViewMatrix,
  uniform,
  vec4,
  max,
  length,
  referenceAttribute,
  select,
} from 'three/tsl'
import { detailEnabled } from '../gpu/detail-policy.js'
import { rng } from '../alpine.js'
import { edgeWear } from '../edge-wear.js'
import { forestKit, keepSightline } from '../forest.js'
import { pennants, raceProps } from './race-props.js'
import { cabinGlass, steam } from './craft.js'
import { banks, spindrift } from './banks.js'
import { gladeProps } from './glade-props.js'
import { miniatures } from './miniatures.js'
import { ferry } from './ferry.js'
import { flutter } from '../cloth.js'
import { hash12, valueNoise } from '../gpu/noise.js'
import { calderaMap } from '../gpu/caldera.js'
import {
  RUSH_BACKDROP_TREE,
  RUSH_DISTANT_TREE,
  modelTreeHeight,
  pineTrunkWidth,
} from '../diorama-scale.js'

const white = 0xe8eff6,
  post = 0x432f28,
  slate = 0x27384d,
  red = 0xde311a
const { cos, sin } = Math

// The banking chase camera looks ahead of the jumper. Keep the skier's
// projected silhouette clear, even when it is well below screen centre.
export function clearSightline(material, rider) {
  const center = cameraViewMatrix.mul(vec4(rider, 1)).xyz
  const d = positionView.z.negate()
  const depth = center.z.negate()
  const z = d.div(max(depth, 0.1))
  const delta = positionView.xy.sub(center.xy.mul(z)).mul(vec2(1, 0.58))
  const coverage = smoothstep(z.mul(0.53).add(0.16), z.mul(0.98).add(0.28), length(delta))
  keepSightline(material, select(d.lessThan(12).and(d.lessThan(depth.add(0.4))), coverage, float(1)))
}

// Use the same metre scale across all instances. Vertical cladding runs
// continuously into the gables, dock boards run across the take-off.
function timberMaterial() {
  const mat = new T.MeshLambertNodeMaterial()
  const timber = varying(vec3(), 'timberUV')
  mat.positionNode = Fn(() => {
    const origin = referenceAttribute('instanceMatrix', 'mat4').mul(vec4(0, 0, 0, 1))
    const across = select(abs(normalGeometry.x).greaterThan(0.5), positionLocal.z, positionLocal.x)
    timber.assign(
      select(
        origin.z.lessThanEqual(-1030),
        vec3(positionLocal.z, positionLocal.x, positionGeometry.x),
        vec3(across, positionLocal.y, -1),
      ),
    )
    return positionLocal
  })()
  // Caldera fibres run along U. Offset each board along its length to
  // break up repeating knots while leaving the seams and frost intact.
  const walnut = calderaMap('walnut')
  mat.colorNode = Fn(() => {
    const pixel = fwidth(timber.x)
    const detail = float(1).sub(smoothstep(0.018, 0.14, pixel))
    const dock = step(-0.5, timber.z)
    const u = timber.x.mul(mix(float(5), float(4), dock))
    const seam = abs(fract(u).sub(0.5))
    const board = hash12(vec2(floor(u), 0))
    const rough = valueNoise(timber.xy.mul(vec2(9, 1.7)))
    const grain = texture(walnut, vec2(timber.y.mul(0.23).add(board), timber.x.mul(0.68))).a
    let wood = float(0.75)
      .add(float(0.26).mul(board))
      .add(float(1.22).mul(grain.sub(0.5)))
      .add(float(0.22).mul(rough))
    wood = wood.mul(float(1).sub(float(0.33).mul(smoothstep(0.416, 0.488, seam))))
    const col = materialColor.mul(mix(float(0.92), wood, detail)).toVar()
    if (detailEnabled('weather')) {
      // Salt-whitened grain above the waterline, soaked board ends below.
      const dry = smoothstep(-0.9, 0.5, timber.y.add(grain.mul(0.35)))
      col.assign(mix(col, col.mul(0.77).add(vec3(0.18, 0.146, 0.105).mul(dry)), detail.mul(dock.oneMinus())))
    }
    const rime = smoothstep(
      0.28,
      0.5,
      abs(timber.z)
        .add(float(0.36).mul(valueNoise(timber.xy.mul(4)).sub(0.5)))
        .add(float(0.19).mul(grain.sub(0.5)))
        .add(float(0.08).mul(rough)),
    )
    col.assign(mix(col, vec3(0.73, 0.83, 0.95), rime.mul(detail).mul(dock)))
    return col
  })()
  return mat
}

export function populate(root, course, mobile, elevation, sky, lighting) {
  const random = rng(course.seed)
  const cube = new T.BoxGeometry()
  const boards = new T.BoxGeometry()
  const pane = new T.BoxGeometry()
  const cladding = timberMaterial()
  lighting.apply(cladding, 0.68, diffuseColor.rgb)
  const glass = cabinGlass(sky)
  const pole = new T.CylinderGeometry(0.44, 0.5, 1, 7)
  const gable = new T.BoxGeometry()
  const vertices = gable.attributes.position
  for (let i = 0; i < vertices.count; i++) if (vertices.getY(i) > 0) vertices.setZ(i, 0)
  gable.computeVertexNormals()
  const { fir, rock, time, leaves, depth, wood, trunk, distantTrunk, granite, rockDepth } = forestKit(
    mobile,
    course,
  )
  const rider = uniform(new T.Vector3())
  clearSightline(leaves, rider)
  clearSightline(wood, rider)
  const pine = fir(false, mobile)
  const distant = fir(true, true)
  const boulder = rock(mobile)
  const wall = new T.MeshLambertNodeMaterial()
  lighting.gallery.apply(cladding)
  lighting.gallery.apply(wall)
  const fine = new Set()
  const batches = new Map(),
    cloth = []
  const temp = new T.Object3D()
  const loose = looseObjects()
  // Keep pieces in the original batches. Only the impacted instances change.
  const normal = new T.Vector3(),
    up = new T.Vector3(0, 1, 0)
  const align = new T.Quaternion(),
    fragment = new T.Matrix4()
  function breakable(x, s, w, h, side, base = 0, boardBase) {
    const parts = []
    const rigid = side != null
    loose.register({
      x,
      s,
      w,
      h,
      side,
      base,
      boardBase,
      draw(t, direction, power) {
        // The painted arrows and fittings travel with their half of the plank.
        for (const [piece, group] of parts.entries()) {
          if (!group) continue
          if (t) {
            const { dx, ds, lift, spin } = scatter(t, direction, power, piece)
            const elements = group[0].matrix.elements
            const ox = elements[12],
              oy = elements[13],
              oz = elements[14]
            const u = ox + dx,
              z = -oz + ds,
              settle = 1 - (1 - t) ** 4
            const ground = z > course.length ? course.iceY : course.height(u, z)
            temp.position.set(u, oy + lift + (ground + (rigid ? 0.07 : w * 0.45) - oy) * settle, -z)
            temp.scale.setScalar(1)
            if (rigid) {
              normal
                .set(
                  course.height(u - 0.5, z) - course.height(u + 0.5, z),
                  1,
                  course.height(u, z + 0.5) - course.height(u, z - 0.5),
                )
                .normalize()
              normal.lerp(up, z >= course.length ? 1 : 1 - settle).normalize()
              align.setFromUnitVectors(up, normal)
              temp.rotation.set(-Math.PI * 0.5 * Math.min(1, t * 2.4), spin, 0, 'YXZ')
              temp.quaternion.premultiply(align)
            } else temp.rotation.set(spin, spin * 0.5, 0, 'XYZ')
            temp.updateMatrix()
            temp.matrix.multiply(fragment.makeTranslation(-ox, -oy, -oz))
          }
          for (const { mesh, index, matrix, fabric } of group) {
            if (fabric) {
              if (t) fabric.matrix.copy(temp.matrix)
              else fabric.matrix.identity()
              fabric.matrixWorldNeedsUpdate = true
              continue
            }
            mesh.setMatrixAt(index, t ? fragment.multiplyMatrices(temp.matrix, matrix) : matrix)
            mesh.instanceMatrix.needsUpdate = true
          }
        }
      },
    })
    return (instance, piece = 0) => {
      instance.piece = piece
      ;(parts[piece] ??= []).push(instance)
    }
  }
  // Group the world along the fall line for shadow and view frustum culling.
  function add(g, color, x, y, s, w, h, d, rx = 0, ry = 0, rz = 0) {
    const span = fine.has(g) ? 24 : 96
    const start = Math.floor(s / span) * span
    const key = g.id + '-' + start
    if (!batches.has(key)) batches.set(key, { g, start, span, instances: [] })
    temp.position.set(x, y, -s)
    temp.scale.set(w, h, d)
    temp.rotation.set(rx, ry, rz, 'XYZ')
    temp.updateMatrix()
    const instance = { matrix: temp.matrix.clone(), color: new T.Color(color) }
    batches.get(key).instances.push(instance)
    return instance
  }
  const box = (...args) => add(cube, ...args)
  function cabin(o) {
    const { x, s, r, h } = o
    const peak = course.roof(o, s),
      eave = course.roof(o, s + r)
    const timber = [0x9c3026, 0xbd3d28, 0xd59946, 0x3e5966][Math.floor(random() * 4)]
    const wallHeight = h + 4
    add(boards, timber, x, eave - wallHeight / 2 - 0.13, s, 2 * r, wallHeight, 2 * r)
    add(gable, timber, x, (peak + eave) * 0.5 - 0.2, s, 2 * r, peak - eave, 2 * r)
    for (const side of [-1, 1]) {
      const pitch = Math.atan((peak - eave) / r) * side
      const z = s + r * side * 0.5
      const deck = (peak + eave) * 0.5
      for (const [color, offset] of [
        [slate, -0.27],
        [white, -0.095],
      ])
        box(color, x, deck + offset, z, 2 * r + 0.46, 0.19, (r + 0.27) / cos(pitch), -pitch)
      // Keep the skiable roof plane intact. Wind curls the overhanging snow
      // down onto the exposed fascia, leaving a dark line underneath.
      const strip = Math.round(s + x) + side
      const lip = s + side * (r + 0.135)
      const lipY = eave - 0.135 * (peak - eave) / r
      const width = (2 * r + 0.46) / 7
      box(0x372821, x, lipY - 0.315, lip, 7 * width, 0.17, 0.15)
      for (let i = 0; i < 7; i++) {
        const snow = edgeWear(strip, i)
        const cx = x + (i - 3) * width
        if (snow > 0.33) {
          const spread = edgeWear(strip, i + 7)
          const curl = 0.15 + 0.14 * snow
          box(white, cx + width * (spread - 0.5) * 0.13, lipY - 0.05 - curl * 0.5, lip + side * 0.035,
            width * (0.22 + spread * 0.65), curl, 0.12 + 0.08 * snow, -pitch, 0, (spread - 0.5) * 0.18)
        }
        if (snow < 0.4)
          box(0x906952, cx, lipY - 0.32, lip + side * 0.076, width * 0.55, 0.038, 0.012, 0, 0, snow * 0.09)
      }
      const end = x + side * (r + 0.045)
      for (const a of [-1, 1]) {
        const at = s + a * r * 0.42
        const snow = Math.max(course.height(end, at - 0.65), course.height(end, at + 0.65))
        const height = Math.min(1.63, eave - 0.8 - snow)
        if (height < 0.48) continue
        const middle = eave - 0.59 - height / 2
        box(white, end, middle, at, 0.11, height, 1.26)
        add(pane, 0xffd191, end + 0.08 * side, middle, at, 0.1, height - 0.23, 1)
        box(white, end + 0.14 * side, middle, at, 0.07, 0.08, 1)
        box(white, end + 0.14 * side, middle, at, 0.07, height - 0.23, 0.08)
        box(white, end + 0.1 * side, middle - height / 2, at, 0.24, 0.12, 1.43)
      }
      box(white, end, eave + 0.45, s, 0.12, 1.08, 1.08)
      box(slate, end + 0.045 * side, eave + 0.45, s, 0.1, 0.88, 0.88)
      const face = s + side * (r + 0.035)
      box(white, x, eave - 0.46, face, 2 * r, 0.15, 0.12)
      for (const dx of [-0.96, 0.96]) box(white, x + dx * r, eave - 2.8, face, 0.14, 4.7, 0.13)
      // A banked uphill wall often has room for clerestory windows only.
      // Fit the sash above the snow and put the entrance on the open face.
      const clearance = (px) => eave - course.height(px, face + side * 0.25)
      const entrance = Math.min(clearance(x - 0.72), clearance(x + 0.72)) >= 3.5
      for (const dx of entrance ? [-0.55, 0.55] : [-0.55, 0, 0.55]) {
        const cx = x + dx * r
        const height = Math.min(1.45, Math.min(clearance(cx - 0.72), clearance(cx + 0.72)) - 0.88)
        if (height < 0.48) continue
        const middle = eave - 0.7 - height / 2
        box(white, cx, middle, face, 1.45, height, 0.16)
        for (const a of [-1, 1])
          for (const b of [-1, 1])
            add(pane, 0xffc87e, cx + 0.31 * a, middle + height * 0.21 * b,
              face + side * 0.09, 0.54, height * 0.36, 0.09)
      }
      if (entrance) {
        box(white, x, eave - 2.07, face, 1.46, 2.72, 0.15)
        add(boards, slate, x, eave - 2.09, face + 0.12 * side, 1.23, 2.47, 0.15)
        add(pane, 0xffca75, x, eave - 1.43, face + 0.21 * side, 0.75, 0.58, 0.05)
        box(white, x, eave - 1.43, face + 0.25 * side, 0.06, 0.58, 0.05)
        box(white, x, eave - 1.43, face + 0.25 * side, 0.75, 0.06, 0.05)
        box(0xe8ac55, x + 0.42, eave - 2.18, face + 0.22 * side, 0.23, 0.05, 0.12)
      }
      for (const a of [-1, 1]) {
        box(
          white,
          x + side * r,
          (peak + eave) * 0.5 - 0.28,
          s + a * r * 0.48,
          0.18,
          0.18,
          r * 1.16,
          -pitch * a * side,
        )
      }
    }
  }
  for (const o of course.obstacles) {
    const { x, s, r, h, type } = o
    const y = course.height(x, s)
    if (type === 'cabin') cabin(o)
    if (type === 'rock') add(boulder, 0xffffff, x, y, s, r, h / 0.92, r, 0, random() * 6.28)
    if (type === 'pine' && !o.bridge) {
      // Leave the shortcut clear under the string lights. The trunk and
      // crown tip stay at their original collision coordinates.
      const grove = course.glades.some((g) => s >= g.entry && s <= g.exit + 4 && Math.abs(x - g.x) <= 13)
      const lift = grove ? Math.min(4, h * 0.3) : 0
      const width = (h - lift) * (0.74 + 0.14 * sin(x + s))
      if (!grove && detailEnabled('placement') && Math.abs(x) > course.width * 0.77 && sin(s * 7 + x) > 0.3) {
        for (const sign of [-1, 1]) {
          const X = x + Math.sign(x) * (r + 0.3 + sign * 0.09),
            S = s + sign * 0.21
          box(0x76563b, X, course.height(X, S) + 0.028, S, 0.34, 0.075, 0.064, 0.05, s + sign * 0.49)
        }
      }
      add(trunk, 0xffffff, x, y, s, pineTrunkWidth(r), h, pineTrunkWidth(r))
      add(pine, 0xffffff, x, y + lift, s, width, h - lift, width, 0, random() * 6.28)
    }
    if (type === 'wood') {
      for (let i = 0; i < 4; i++) {
        const radius = h * 0.24
        add(pole, 0x835334, x, y + radius * i + 0.12, s, radius, 2 * r, radius, 0, 0, Math.PI / 2)
      }
      box(white, x, y + h * 0.94, s, 2 * r, h * 0.12, 0.78)
    }
    if (type === 'fence') {
      for (const side of [-1, 1]) box(post, x + side * r * 0.92, y + h * 0.38, s, 0.21, h * 1.24, 0.22)
      for (const k of [0.35, 0.81]) box(0xb04828, x, y + k * h, s, 2 * r, 0.22, 0.18)
      box(white, x, y + h * 0.81 + 0.15, s, 2 * r, 0.09, 0.22)
    }
  }
  // Model-scale backdrop spruces behind the toy course (was full-size timber).
  // Leave skylights over the cliff launches and the last stretch to the fjord.
  for (let i = 0; i < 46; i++) {
    const s = 45 + i * 19
    const x = (i % 2 ? 1 : -1) * (69 + random() * 13)
    const h = modelTreeHeight(random, RUSH_BACKDROP_TREE)
    const y = elevation(x, s) - 0.35
    const bole = h * 0.28
    add(pine, 0xffffff, x, y, s, bole, h, bole, 0, random() * 6.28)
    add(trunk, 0xffffff, x, y, s, bole, h, bole)
  }
  // Distant tree bands stop above the water. Only trunks on the playable face collide.
  for (let i = 0; i < (mobile ? 410 : 800); i++) {
    const s = 600 + random() * 408
    const x = (i % 2 ? 1 : -1) * (71 + random() * 87)
    const h = modelTreeHeight(random, RUSH_DISTANT_TREE)
    const y = elevation(x, s) - 0.25
    const bole = h * 0.3
    add(distant, 0xffffff, x, y, s, bole, h, bole, 0, random() * 6.28)
    add(distantTrunk, 0xffffff, x, y, s, bole, h, bole)
  }
  for (const { x, s, w, end } of course.docks) {
    for (let a = s; a < end; a += 0.5) {
      const y = course.height(x, a),
        b = course.height(x, a + 0.5)
      const angle = Math.atan2(b - y, 0.5)
      add(
        boards,
        a % 1 ? 0x936040 : 0x835534,
        x,
        (y + b) / 2 - 0.05,
        a + 0.25,
        w,
        0.17,
        0.48 / cos(angle),
        angle,
      )
    }
    const lip = course.height(x, end)
    box(post, x, lip - 0.19, end + 0.17, w, 0.33, 0.35)
    for (const side of [-1, 1]) {
      // Timber braces against the rock face, visible on the finish orbit.
      const piling = x + side * (w / 2 - 0.35)
      add(pole, post, piling, lip / 2 - 0.5, end + 0.43, 0.44, lip + 0.93, 0.44)
      for (const h of [0.65, lip - 0.48]) add(pole, slate, piling, h, end + 0.43, 0.47, 0.14, 0.47)
      box(0x714631, x + side * 1.33, lip - 1.37, end + 0.38, 0.2, 3.5, 0.22, 0, 0, side * 0.89)
      const u = x + side * (w * 0.5 - 0.12)
      for (let a = s; a < end; a += 4) {
        const h = course.height(x, a)
        // Only the cap and exposed top snap off. Keep the piling underneath.
        const part = breakable(u, a, 0.215, 0.6, 0)
        add(pole, post, u, h - 0.83, a, 0.38, 1.66, 0.38)
        part(add(pole, post, u, h + 0.27, a, 0.38, 0.54, 0.38))
        for (const t of [0.27, 0.34, 0.41]) part(add(pole, 0xc18f5b, u, h + t, a, 0.43, 0.068, 0.43))
        part(add(pole, white, u, h + 0.551, a, 0.42, 0.09, 0.42))
      }
    }
  }
  for (const side of [-1, 1]) {
    for (let s = 0; s < course.length; s += 21) {
      const x = side * course.width
      const y = course.height(x, s)
      const part = breakable(x, s, 0.07, 2.07, side * 0.1)
      part(add(pole, slate, x, y + 0.89, s, 0.095, 1.99, 0.095))
      part(add(pole, red, x, y + 1.76, s, 0.11, 0.62, 0.11), 1)
    }
    for (const [x, s] of [
      [22, 0],
      [23, 16],
      [65, course.length - 1],
      [8, course.length - 1],
      [36, course.length - 1],
    ]) {
      const y = course.height(x * side, s)
      const part = breakable(side * x, s, 0.08, 4.55, 2.7, 0, 3.38)
      part(add(pole, slate, side * x, y + 1.1, s, 0.15, 2.3, 0.15))
      part(add(pole, slate, side * x, y + 3.4, s, 0.15, 2.3, 0.15), 1)
      const fabric = new T.Group()
      fabric.matrixAutoUpdate = false
      root.add(fabric)
      part({ fabric }, 1)
      cloth.push(flutter(fabric, side * x, y + 3.95, s, 2.7, 1.14, { color: red }))
    }
  }
  pennants(course, add, pole, box, breakable)
  const updateGlades = gladeProps(root, course, box, mobile, breakable, (...args) => add(boards, ...args))
  const updateDust = spindrift(root, course, mobile)
  const updateSteam = steam(root, course)
  const updateFerry = ferry(root, course)
  const updateRace = raceProps(root, course, (material) => clearSightline(material, rider))
  const materials = new Map([
    [pine, leaves],
    [distant, leaves],
    [trunk, wood],
    [distantTrunk, wood],
    [boulder, granite],
    [boards, cladding],
    [gable, cladding],
    [pane, glass],
  ])
  const sightline = (material) => clearSightline(material, rider)
  const detail = miniatures(course, add, box, materials, sightline, time, sky)
  banks(course, { add, breakable, materials, sightline, mobile, elevation, fine, boulder, boards, pole })
  // Keep long sightlines intact for windows, gates and shoreline supports.
  // Re-evaluate the compact foreground batches for each split-screen view.
  const near = []
  for (const { g, instances, start, span } of batches.values()) {
    const mat = materials.get(g) ?? wall
    const mesh = new T.InstancedMesh(g, mat, instances.length)
    if (g === pine) mesh.customDepthMaterial = depth
    if (g === boulder) mesh.customDepthMaterial = rockDepth
    instances.forEach((part, i) => {
      const { matrix, color } = part
      if (part.piece != null) {
        part.mesh = mesh
        part.index = i
      }
      mesh.setMatrixAt(i, matrix)
      if (mat === wall || mat === cladding || mat === glass || detail.materials.has(mat))
        mesh.setColorAt(i, color)
    })
    if (fine.has(g)) near.push([mesh, start, span, mobile ? 32 : 48])
    else if (detail.materials.has(mat) || ((g === pole || g === boulder) && start < 960))
      near.push([mesh, start, span, 160])
    mesh.castShadow = mesh.receiveShadow = g !== distant && g !== distantTrunk
    root.add(mesh)
  }
  return (s, seconds, x = 0, y = course.height(x, s), riders, windTime = seconds) => {
    for (const [mesh, start, span, range] of near)
      mesh.visible = s > start - range && s < start + span + Math.min(range, 34)
    rider.value.set(x, y + 0.85, -s)
    time.value = windTime
    loose.update(seconds, riders ?? [])
    updateGlades(s, seconds, riders)
    updateDust?.(s, seconds)
    updateSteam?.(s, seconds)
    updateRace(s, seconds)
    updateFerry(s, seconds, riders ?? [])
    cloth.forEach((update) => update(windTime))
  }
}
