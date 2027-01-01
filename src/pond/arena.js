import { detailEnabled } from '../gpu/detail-policy.js'
import * as T from 'three/webgpu'
import {
  Fn,
  float,
  vec2,
  vec3,
  positionLocal,
  positionGeometry,
  diffuseColor,
  instanceColor,
  instanceIndex,
  materialColor,
  normalLocal,
  normalMap,
  normalViewGeometry,
  cameraViewMatrix,
  normalize,
  normalView,
  positionViewDirection,
  dot,
  attribute,
  mix,
  abs as tslAbs,
  mod,
  floor,
  sin as tslSin,
  cos as tslCos,
  max as tslMax,
  smoothstep as tslSmoothstep,
  fwidth,
  step as tslStep,
  If,
  uniform,
  texture,
  uv,
} from 'three/tsl'
import { calderaMap, calderaFinish } from '../gpu/caldera.js'
import { rng } from '../alpine.js'
import { forestKit } from '../forest.js'
import { courseLighting } from '../gi/course-light.js'
import { flutter, POND_WIND } from '../cloth.js'
import { applyToyReflection } from '../toy-reflection.js'
import { valueNoise, fb3 } from '../gpu/noise.js'
import { DT, ENTRY, EXIT, FINISH, HALF_WIDTH, GATES, height } from './physics.js'
import { pondGround as ground, shoreAt, shoreGround } from './shore-field.js'
import { pondPoseAt } from './wake.js'

const { sin, cos, PI, abs, min, max } = Math
const { smoothstep } = T.MathUtils
const navy = 0x112c56,
  red = 0xec341e,
  white = 0xfff7e6,
  yellow = 0xffb51c
const timber = 0x915130,
  rail = 0xba7c4b,
  W = HALF_WIDTH
const cabinsByBank = [
  [-19, 65, 0xab3521],
  [19, 82, 0x8f3022],
  [-19, 130, 0xb04429],
  [20, 158, 0xad6326],
  [-18, 203, 0xaa3726],
]
const woodPaint = new Set([timber, rail, 0x63321e, ...cabinsByBank.map(([, , wall]) => wall)])
const sides = [-1, 1]
const stands = [
  [-1, 89],
  [1, 111],
  [-1, 156],
]
// Course-marker scale for the pond cones. 1.58 made them taller than the
// ~12 cm toy, so chase and approach read them as giant obstacles.
export const POND_BUOY_SCALE = 0.82
const BUOY_REST_LIFT = 0.07
const BUOY_PROFILE = [
  [0, -0.28],
  [0.41, -0.26],
  [0.51, -0.16],
  [0.535, -0.07],
  [0.52, 0.08],
  [0.505, 0.13],
  [0.501, 0.14],
  [0.36, 0.48],
  [0.355, 0.49],
  [0.239, 0.74],
  [0.234, 0.75],
  [0.13, 0.94],
  [0.077, 0.98],
  [0, 0.99],
]
const BUOY_LATHE_RADIUS = Math.max(...BUOY_PROFILE.map((p) => p[0]))
const BUOY_LATHE_TIP = Math.max(...BUOY_PROFILE.map((p) => p[1]))

export function pondBuoyMarkerSize() {
  return {
    scale: POND_BUOY_SCALE,
    radius: BUOY_LATHE_RADIUS * POND_BUOY_SCALE,
    diameter: 2 * BUOY_LATHE_RADIUS * POND_BUOY_SCALE,
    visibleHeight: BUOY_REST_LIFT + BUOY_LATHE_TIP * POND_BUOY_SCALE,
  }
}

// One mesh carries the piste, the shelf the pond washes over and the basin.
// Extra vertices near the waterline round the shelf down under the water.
function piste(root, light, shore) {
  const xs = [
    // Interior columns keep a continuous submerged bed (was a hard cutout hole).
    W - 8,
    W - 5,
    W - 3,
    W - 1.5,
    W - 0.35,
    W - 0.22,
    W - 0.12,
    W - 0.04,
    W + 0.04,
    W + 0.12,
    W + 0.22,
    W + 0.35,
    W + 0.55,
    W + 0.72,
    W + 0.9,
    W + 1.1,
    W + 1.3,
    W + 1.5,
    W + 2.4,
    W + 3.5,
    W + 5,
    17,
    19,
    21,
    23,
    26,
    30,
    36,
    42,
    52,
    64,
    80,
    110,
  ]
  xs.unshift(...xs.map((x) => -x).reverse(), 0)
  const vertices = [],
    damp = [],
    indices = []
  const rowStep = (s) => {
    if (s < -10 || s >= FINISH + 28) return 4
    if (min(abs(s - ENTRY), abs(s - EXIT)) < 1.2) return 0.14
    return s > ENTRY && s < EXIT ? 0.28 : 0.5
  }
  for (let s = -90; s <= FINISH + 108; s += rowStep(s)) {
    for (const x of xs) {
      const i = vertices.length / 3,
        j = i - xs.length
      const { d } = shoreAt(x, s)
      const y = shoreGround(x, s)
      vertices.push(x, y, -s)
      // Capillary staining follows the scalloped waterline. Bake it into the
      // existing mesh so it never disturbs the mirror or costs another draw.
      damp.push(1 - smoothstep(d + 4 * max(0, y - height(s)), 0.02, 0.42))
      if (j <= 0 || x === xs[0]) continue
      indices.push(j - 1, j, i, j - 1, i, i - 1)
    }
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(vertices, 3))
  g.setAttribute('damp', new T.Float32BufferAttribute(damp, 1))
  g.setIndex(indices)
  g.computeVertexNormals()
  function and(a, b) {
    return a.and(b)
  }
  function andLess(a, lim, d, lane) {
    return and(a.lessThan(lim), d.lessThan(lane))
  }
  const snow = new T.MeshPhongNodeMaterial({ shininess: 25, specular: 0x23272e })
  const p = vec2(positionLocal.x, positionLocal.z.negate())
  const frost = fb3(p.mul(vec2(0.6, 0.29)))
  const grain = texture(calderaMap('plaster'), p.mul(vec2(0.64, 0.42)).add(frost.mul(0.21)))
  const dampness = attribute('damp', 'float')
  const dry = Fn(() => {
    const s = p.y
    const d = tslAbs(p.x)
    const aa = fwidth(p.x)
    const grit = valueNoise(p.mul(vec2(7, 5)))
    const loose = tslSmoothstep(W - 1, W + 1, d.add(frost.mul(0.48)))
    const ridges = tslSin(p.x.mul(81).add(grit.mul(0.36)))
    const comb = float(1).sub(tslSmoothstep(0.01, 0.042, aa)).mul(float(1).sub(loose))
    const value = float(0.78)
      .add(frost.mul(0.18))
      .add(grit.mul(0.08))
      .add(ridges.mul(0.07).mul(comb))
      .add(grain.a.sub(0.5).mul(0.28))
    const col = mix(vec3(0.83, 0.919, 1), vec3(0.65, 0.79, 0.96), loose).mul(value).toVar()
    col.mulAssign(vec3(1).sub(vec3(0.53, 0.29, 0.16).mul(dampness).mul(grit.mul(0.33).add(0.78))))
    let lane = mix(float(3.2), float(W - 1), tslSmoothstep(3, ENTRY, s))
    lane = lane.add(float(0.82).mul(tslStep(EXIT, s)))
    const dye = float(1).sub(tslSmoothstep(0.065, float(0.105).add(aa), tslAbs(d.sub(lane))))
    let arrow = float(1).sub(
      tslSmoothstep(0.145, float(0.2).add(aa), tslAbs(mod(float(ENTRY).sub(s).sub(d.mul(0.73)).add(1), 2.1).sub(1.05))),
    )
    arrow = arrow
      .mul(tslSmoothstep(1.3, 1.6, d))
      .mul(float(1).sub(tslSmoothstep(3.3, 3.5, d)))
      .mul(tslStep(ENTRY - 10, s))
      .mul(tslStep(s, ENTRY - 2))
    col.assign(mix(col, vec3(0.014, 0.24, 0.69), tslMax(dye, arrow).mul(float(0.59).add(grit.mul(0.31)))))
    If(andLess(tslAbs(s.sub(ENTRY - 0.6)), 0.13, d, lane), () => {
      col.assign(mix(col, vec3(0.98, 0.062, 0.008), 0.84))
    })
    If(and(tslAbs(s.sub(FINISH)).lessThan(1), d.lessThan(lane)), () => {
      col.mulAssign(float(0.09).add(float(0.89).mul(mod(floor(p.x.mul(2)).add(floor(s.mul(2))), 2))))
    })
    const bleacher = tslSmoothstep(39, 42, s).mul(float(1).sub(tslSmoothstep(FINISH + 8, FINISH + 11, s)))
    const occlusion = float(1).sub(tslSmoothstep(0.14, 1.32, tslAbs(d.sub(W + 2.63)).add(grit.mul(0.24))))
    col.mulAssign(
      float(1).sub(bleacher.mul(occlusion.mul(0.52).add(float(0.21).mul(tslSmoothstep(W + 2, W + 5, d))))),
    )
    return col
  })()
  // Coarse enough to be shared by the colour, relief and gloss below.
  const wash = shore?.shade(dry, p, grain.a)
  snow.colorNode = wash?.colour ?? dry
  // Wet shore ice smooths the frost and catches a tighter highlight. The
  // same local coordinates drive colour and relief, even in the mirror.
  const wet = wash ? tslMax(dampness, wash.wet) : dampness
  let ice = grain.rg.sub(0.5).mul(float(2.6).sub(wet.mul(1.9)))
  // The water lies level over the sloping lip.
  if (wash) ice = ice.mul(wash.sheet.mul(0.9).oneMinus()).add(vec2(wash.tilt.x, wash.tilt.y.negate()).mul(1.4))
  snow.normalNode = normalize(
    (wash ? mix(normalViewGeometry, cameraViewMatrix.element(1).xyz, wash.sheet) : normalViewGeometry).add(cameraViewMatrix.element(0).xyz.mul(ice.x)).sub(cameraViewMatrix.element(2).xyz.mul(ice.y)),
  )
  snow.shininessNode = grain.b.oneMinus().mul(52).add(8).add(wet.mul(46))
  if (wash) snow.emissiveNode = wash.reflection
  light.apply(snow, 1, snow.colorNode)
  const mound = new T.Mesh(g, snow)
  mound.name = 'pondSnow'
  mound.receiveShadow = true
  root.add(mound)
  const basin = new T.Mesh(
    new T.BoxGeometry(W * 2 + 0.3, 0.2, EXIT - ENTRY),
    new T.MeshBasicMaterial({ color: 0x27959a }),
  )
  basin.position.set(0, -3.1, -(ENTRY + EXIT) / 2)
  root.add(basin)
}

function canvasMap(w, h, draw) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  draw(canvas.getContext('2d'))
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 4
  return map
}

function vinyl(sky, options = {}) {
  const { wet, ...materialOptions } = options
  const material = new T.MeshStandardNodeMaterial({ roughness: 0.25, ...materialOptions })
  // The inflatable arch is coated fabric. The moulded buoys stay smooth.
  if (material.map) calderaFinish(material, 'linen', { repeat: [4, 1], strength: 0.24, contrast: 0.39, roughness: 0.17 })
  applyToyReflection(material, sky.uniforms.toySky, null, wet == null ? {} : { wet })
  return material
}

// Print the wordmark around the inflated tube. The ribs pinch in slightly
// where each heat-welded panel meets the next.
function finishArch(root, sky, light) {
  const map = canvasMap(2048, 512, (c) => {
    c.fillStyle = '#122e59'
    c.fillRect(0, 0, 2048, 512)
    for (const x of [0, 2048 - 481]) {
      c.fillStyle = '#ed361a'
      c.fillRect(x, 0, 481, 512)
    }
    for (const x of [136, 185, 2048 - 156, 2048 - 205]) {
      c.fillStyle = '#fff4db'
      c.fillRect(x, 0, 20, 512)
    }
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.font = '1000 160px Arial Black, sans-serif'
    c.fillStyle = '#fff8e7'
    c.fillText('LOMMEHOPP', 1024, 262, 957)
  })
  const span = W + 1.8
  const rise = 8.4
  const radius = 1.54
  const g = new T.PlaneGeometry(1, 1, 216, 32)
  const { position: p, uv } = g.attributes
  for (let i = 0; i < p.count; i++) {
    const u = uv.getX(i),
      v = uv.getY(i),
      a = PI * (1 - u),
      b = 2 * PI * (v - 0.5)
    const r = radius - 0.055 * cos(PI * u * 24) ** 14
    p.setXYZ(i, (span + r * sin(b)) * cos(a), (rise + r * sin(b)) * sin(a), r * cos(b))
  }
  g.computeVertexNormals()
  const arch = new T.Mesh(g, vinyl(sky, { map }))
  light.apply(arch.material, 0.55, materialColor.rgb)
  arch.position.set(0, height(FINISH) - 0.03, -FINISH)
  arch.castShadow = arch.receiveShadow = true
  root.add(arch)
  return { map, span, rise, radius, base: arch.position.y, s: FINISH }
}

export function pondBuoy(sky) {
  const g = new T.LatheGeometry(
    BUOY_PROFILE.map((p) => new T.Vector2(...p)),
    32,
  )
  const color = new T.Color()
  const colors = []
  for (let i = 0; i < g.attributes.position.count; i++) {
    const y = g.attributes.position.getY(i)
    color.set(y < 0.135 || (y > 0.485 && y < 0.745) ? 0xff4310 : 0xffbc09)
    colors.push(color.r, color.g, color.b)
  }
  g.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  const paint = vinyl(sky, { vertexColors: true, roughness: 0.34, wet: 0.18 })
  return { geometry: g, material: paint }
}

function buoys(root, sky) {
  const { geometry: g, material: paint } = pondBuoy(sky)
  // Light the reflective collar of the next pair. Base paint and wet
  // reflections remain visible on every marker, including in the mirror.
  const next = uniform(0)
  const intensity = floor(float(instanceIndex).mul(0.5)).equal(next).select(1.085, 0.085)
  const collar = tslSmoothstep(0.48, 0.49, positionGeometry.y)
    .mul(tslSmoothstep(0.74, 0.75, positionGeometry.y).oneMinus())
  const glow = mix(vec3(0.68, 0.135, 0.001), vec3(1, 0.94, 0.7), collar)
  const facing = tslMax(0, dot(normalView, positionViewDirection))
  const returnLight = facing.mul(facing).mul(0.78).add(0.12)
  paint.emissiveNode = paint.emissiveNode.add(glow.mul(returnLight).mul(intensity))
  const pair = new T.InstancedMesh(g, paint, GATES.length * 2)
  pair.name = 'pondBuoys'
  pair.renderOrder = 2
  pair.castShadow = pair.receiveShadow = true
  root.add(pair)
  // Taller blue & white striped cones distinguish the bank alternatives
  // by shape as well as colour. Their positions use the same wake solver.
  const bankGeo = g.clone()
  const color = new T.Color()
  const stripe = bankGeo.attributes.color
  for (let i = 0; i < stripe.count; i++) {
    const y = bankGeo.attributes.position.getY(i)
    color.set(y > 0.485 && y < 0.745 ? 0xffffff : y < 0.135 ? 0x0745ba : 0x009fff)
    stripe.setXYZ(i, color.r, color.g, color.b)
  }
  const bank = new T.InstancedMesh(bankGeo, vinyl(sky, { vertexColors: true, roughness: 0.3, emissive: 0x003396 }), 4)
  bank.name = 'pondBank'
  bank.renderOrder = 2
  bank.castShadow = bank.receiveShadow = true
  bank.frustumCulled = false
  root.add(bank)
  const post = new T.Object3D()
  post.scale.setScalar(POND_BUOY_SCALE)
  return (poses, passed = 0) => {
    next.value = passed
    let i = 0
    for (const gate of GATES) {
      for (const side of sides) {
        const b = poses?.[i]
        post.position.set(b?.x ?? gate.x + side * gate.half, BUOY_REST_LIFT + (b?.lift ?? 0), -gate.s)
        post.rotation.set(b?.lift ?? 0, 0, b?.tilt ?? 0)
        post.updateMatrix()
        pair.setMatrixAt(i++, post.matrix)
      }
    }
    pair.instanceMatrix.needsUpdate = true
    bank.visible = poses?.length > i
    if (bank.visible) {
      post.scale.y = POND_BUOY_SCALE * 1.35
      for (let j = 0; j < bank.count; j++) {
        const b = poses[i + j]
        post.position.set(b.x, BUOY_REST_LIFT + b.lift, -b.s)
        post.rotation.set(b.lift, 0, b.tilt)
        post.updateMatrix()
        bank.setMatrixAt(j, post.matrix)
      }
      bank.instanceMatrix.needsUpdate = true
      post.scale.y = POND_BUOY_SCALE
    }
  }
}

// Preserve frustum culling along the course, with one draw per primitive
// and section instead of thousands of individual meshes.
// Reuse the same vertices, normals, instance attributes and material for the
// whole section. Skip alternate longitudes and two latitude rings only when
// even its nearest spectator is small. One selection for all cameras/passes.
export function spectatorDetail(geometry, seats) {
  const near = geometry.index.count
  const indices = Array.from(geometry.index.array)
  const rings = [0, 1, 3, 4, 5, 7, 8]
  for (let j = 1; j < rings.length; j++) {
    for (let i = 0; i < 12; i += 2) {
      const a = rings[j - 1] * 13 + i
      const b = rings[j] * 13 + i
      if (j > 1) indices.push(a + 2, a, b + 2)
      if (j < rings.length - 1) indices.push(a, b, b + 2)
    }
  }
  geometry.setIndex(indices)
  geometry.setDrawRange(0, near)
  let first = Infinity,
    last = -Infinity
  for (let i = 0; i < seats.length; i += 4) {
    first = min(first, seats[i])
    last = max(last, seats[i])
  }
  let distant = false
  return (s, focalPixels) => {
    const distance = max(first - s, s - last, 0)
    const next = distance > 0 && focalPixels * 0.38 < distance * (distant ? 9 : 7)
    if (next === distant) return
    distant = next
    geometry.setDrawRange(next ? near : 0, next ? indices.length - near : near)
  }
}

function batch(root) {
  const levels = []
  const groups = new Map(),
    part = new T.Object3D()
  const paint = new T.MeshPhongNodeMaterial({ shininess: 24, specular: 0x1b1b1b })
  // Preserve the colour of the painted lodges. Carry cedar scale and
  // offset in the existing batches so the trim and snow stay clean.
  const timberUV = attribute('timberUV', 'vec4')
  const grain = texture(calderaMap('cedar'), uv().mul(timberUV.xy).add(timberUV.z))
  paint.colorNode = vec3(grain.a.sub(0.5).mul(1.76).mul(timberUV.w).add(1))
  paint.normalNode = normalMap(vec3(grain.rg, 1), vec2(timberUV.w.mul(0.71)))
  paint.shininessNode = mix(float(24), grain.b.oneMinus().mul(46), timberUV.w)
  const glass = new T.MeshBasicNodeMaterial()
  const edge = uv().mul(2).sub(1)
  glass.colorNode = vec3(float(1.1).sub(dot(edge, edge).mul(0.25)).add(edge.y.mul(0.11)))
  function add(
    g,
    color,
    x,
    y,
    s,
    w,
    h,
    d,
    rx = 0,
    ry = 0,
    rz = 0,
    material = paint,
    depth = null,
    shadow = true,
    seat = null,
  ) {
    part.position.set(x, y, -s)
    part.scale.set(w, h, d)
    part.rotation.set(rx, ry, rz)
    part.updateMatrix()
    // All the illuminated panes together fit in a single unshadowed draw.
    const key = g.id + '-' + material.id + '-' + (material === glass ? 0 : Math.floor((s + 10) / 76))
    if (!groups.has(key)) groups.set(key, {
      g, material, depth, shadow, items: [], seats: seat ? [] : null, wood: material === paint ? [] : null,
    })
    const group = groups.get(key)
    group.items.push([part.matrix.clone(), color])
    if (seat) group.seats.push(...seat)
    if (group.wood) group.wood.push(max(w, d) / 3.6, h / 3.6, s * 0.13, woodPaint.has(color) ? 1 : 0)
  }
  function finish() {
    const rgb = new T.Color()
    for (const { g, material, items, depth, shadow, seats, wood } of groups.values()) {
      // Each spectator section needs its own instance attributes, but
      // sleeves, mittens and the rest of each fan still share one draw.
      const mesh = new T.InstancedMesh(seats || wood ? g.clone() : g, material, items.length)
      if (seats && g.parameters.widthSegments === 12 && detailEnabled('crowd')) {
        levels.push(spectatorDetail(mesh.geometry, seats))
      }
      if (seats)
        mesh.geometry.setAttribute('fanSeat', new T.InstancedBufferAttribute(new Float32Array(seats), 4))
      if (wood)
        mesh.geometry.setAttribute('timberUV', new T.InstancedBufferAttribute(new Float32Array(wood), 4))
      items.forEach(([matrix, color], i) => {
        mesh.setMatrixAt(i, matrix)
        if (color != null) mesh.setColorAt(i, rgb.set(color))
      })
      if (depth) mesh.customDepthMaterial = depth
      mesh.castShadow = mesh.receiveShadow = shadow
      root.add(mesh)
    }
    groups.clear()
  }
  return { add, paint, glass, finish, levels }
}

function trees(add, low) {
  const random = rng(414)
  const { fir, leaves, depth, wood, trunk, distantTrunk, time } = forestKit(low, {}, undefined, POND_WIND)
  const near = fir(false, low),
    far = fir(true, true)
  for (let i = 0; i < (low ? 360 : 710); i++) {
    const s = -32 + random() * 275
    const x = (random() < 0.5 ? -1 : 1) * ((s < 35 ? 13 : 25) + random() ** 1.6 * 54)
    const h = 5 + random() * (s < 44 ? 10 : 7),
      w = h * (0.72 + random() * 0.22)
    const y = ground(x, s) - 0.61
    const close = abs(x) < 30
    add(close ? near : far, null, x, y, s, w, h, w, 0, random() * 6, 0, leaves, depth, close)
    add(close ? trunk : distantTrunk, null, x, y, s, h, h, h, 0, 0, 0, wood, null, close)
  }
  return time
}

// Reuse the cedar and lit sash-window batches along the campaign valley.
export function pondCabins(root, sites) {
  const { add, glass, finish } = batch(root)
  const cube = new T.BoxGeometry()
  for (const [x, s, tint, y = height(s), yaw = 0] of sites) {
    // Transform the gable, trim and glass together before batching by shore distance.
    const c = Math.cos(yaw),
      t = Math.sin(yaw)
    const box = (color, dx, py, ds, w, h, d, rx = 0, ry = 0, rz = 0, ...material) =>
      add(cube, color, x + dx * c - ds * t, py, s + dx * t + ds * c, w, h, d, rx, ry + yaw, rz, ...material)
    const pane = (...args) => box(...args, 0, 0, 0, glass, null, false)
    cabins(box, pane, [[0, 0, cabinsByBank[tint % cabinsByBank.length][2], y]])
  }
  finish()
  cube.dispose()
}

function cabins(box, pane, sites = cabinsByBank) {
  // Gables face the inrun. White verge boards, sash windows, chimney pots.
  for (const [x, s, wall, y = height(s)] of sites) {
    box(wall, x, y + 1.9, s, 7, 6.1, 8)
    // Keep the loft inside the pitched roof, also visible from above.
    box(timber, x, y + 5.51, s - 1.6, 3.28, 1.16, 4.8)
    for (let i = 0; i < 14; i++) box(wall, x, y + 4.98 + i * 0.155, s - 3.94, 6.74 - i * 0.477, 0.17, 0.2)
    for (const side of sides) {
      const tilt = -side * 0.57
      box(timber, x + side * 1.97, y + 6, s, 4.75, 0.38, 9.2, 0, 0, tilt)
      box(white, x + side * 1.97, y + 6.18, s, 4.81, 0.28, 9.33, 0, 0, tilt)
      box(white, x + side * 3.45, y + 2.67, s - 4, 0.19, 4.57, 0.19)
      for (const z of [-2.38, 0, 2.38]) {
        box(white, x + side * 3.52, y + 2.65, s + z, 0.14, 1.93, 1.52)
        pane(0xffbf59, x + side * 3.59, y + 2.65, s + z, 0.07, 1.67, 1.28)
        box(timber, x + side * 3.64, y + 2.65, s + z, 0.065, 1.67, 0.07)
        box(timber, x + side * 3.64, y + 2.65, s + z, 0.065, 0.08, 1.28)
      }
      const wx = x + side * 2.18
      box(white, wx, y + 2.67, s - 4, 0.99, 1.78, 0.16)
      pane(0xffbf56, wx, y + 2.67, s - 4.1, 0.79, 1.56, 0.08)
      box(timber, wx, y + 2.67, s - 4.15, 0.07, 1.56, 0.08)
      box(timber, wx, y + 2.67, s - 4.15, 0.79, 0.07, 0.08)
    }
    box(white, x, y + 2, s - 4, 2.1, 3.8, 0.17)
    box(0x63321e, x, y + 1.9, s - 4.1, 1.78, 3.66, 0.13)
    box(white, x, y + 5.45, s - 4.06, 1.12, 1.16, 0.16)
    pane(0xffbf56, x, y + 5.45, s - 4.18, 0.9, 0.94, 0.12)
    box(0x683b34, x + 1.84, y + 6.81, s + 2.1, 0.79, 2.69, 0.86)
    box(white, x + 1.84, y + 8.18, s + 2.1, 0.96, 0.29, 1.08)
  }
}

// Start bollards, shore markers and lamps suspended under the stands.
// Keep each luminous pane and the light it casts in the same coordinates.
function festivalLights(root, box, pane, { mobile, tier, reduced, evening }) {
  const sources = [],
    blockers = [],
    mist = []
  function lamp(x, s, y, power, radius) {
    sources.push([x, s, power, radius, y])
    pane(0xffdd91, x, y, s, 0.46, 0.65, 0.46)
    box(navy, x, y - 0.36, s, 0.53, 0.09, 0.53)
    box(red, x, y + 0.36, s, 0.62, 0.11, 0.62)
    box(white, x, y + 0.44, s, 0.55, 0.08, 0.55)
    box(white, x, y + 0.5, s, 0.4, 0.06, 0.4)
    for (const side of sides) {
      box(navy, x, y + 0.19 * side, s, 0.48, 0.034, 0.48)
      for (const edge of sides) box(navy, x + 0.225 * side, y, s + 0.225 * edge, 0.048, 0.66, 0.048)
    }
  }
  for (const side of sides) {
    for (const [dist, s, h, radius] of [
      [3.78, 1.9, 1.28, 1.95],
      [W, ENTRY - 1.6, 2.2, 3],
      [W, FINISH - 3.6, 2.2, 3],
    ]) {
      const x = side * dist,
        y = ground(x, s)
      box(timber, x, y + h * 0.5 - 0.3, s, 0.25, h, 0.25)
      box(navy, x, y + 0.14, s, 0.37, 0.52, 0.37)
      lamp(x, s, y + h, 1.15, radius)
      if (dist === W) mist.push([x, s - 0.8, 6.4, 1.37, 0.46])
    }
  }
  for (const [side, mid] of stands) {
    const x = side * (W + 3.18)
    for (const offset of [-6, 0, 6]) {
      box(navy, x, 5.62, mid + offset, 0.07, 1.04, 0.07)
      lamp(x, mid + offset, 4.77, 0.82, 3.3)
    }
    for (const offset of [-8.35, 0, 8.35]) blockers.push([side * (W + 3.68), mid + offset, 0.19, 0.2])
    mist.push([x, mid - 6, 9, 1.8, 0.45], [x, mid + 4, 9, 1.37, 0.39])
  }
  return courseLighting(root, {
    wind: POND_WIND,
    mobile,
    tier,
    reduced,
    evening,
    strength: evening ? 0.85 : 0.28,
    sources,
    blockers,
    mist,
    height: ground,
    birds: { x: -7, s: 126, y: 8.3, spread: 8.5, count: 5 },
  })
}

function crowd(add, box, low, light) {
  const rnd = rng(934),
    pick = (palette) => palette[Math.floor(rnd() * palette.length)]
  const coats = [0xc32229, 0xf5a42d, 0x31a697, navy, white, 0x793e71, 0x266baf, 0xf15b12]
  const faces = [0xf7b990, 0xb9764b, 0xf3a676, 0x975338]
  const sphere = new T.SphereGeometry(1, low ? 7 : 12, low ? 5 : 8)
  // Turned wooden figures under two coats of enamel, not people in fabric.
  const cloth = new T.MeshStandardNodeMaterial({ roughness: 0.31, metalness: 0 })
  const cheer = uniform(new T.Vector3())
  const gate = uniform(new T.Vector4())
  // fanSeat stores distance down-course, pivot yz, and the maximum turn.
  // Arms and mittens pivot together. Small turns (<0.4) are heads and hats.
  cloth.positionNode = Fn(() => {
    const seat = attribute('fanSeat', 'vec4')
    const wave = float(1).sub(tslSmoothstep(0, 18, tslAbs(seat.x.sub(cheer.y))))
    const phase = cheer.x.mul(8.4).add(seat.y.mul(3.7)).sub(seat.x.mul(0.32))
    const rise = wave.mul(cheer.z).mul(tslMax(0, tslSin(phase)))
    const p = positionLocal.toVar()
    If(gate.w.greaterThan(0).and(seat.w.notEqual(0)), () => {
      const distance = tslAbs(seat.x.sub(gate.x))
      const headStart = float(1).sub(tslStep(0.4, tslAbs(seat.w))).mul(0.055)
      const delay = floor(distance.mul(0.5)).mul(0.03).add(seat.y.mul(0.016)).add(0.06).sub(headStart)
      const age = gate.y.sub(delay)
      const pulse = tslSmoothstep(0, 0.16, age).mul(float(1).sub(tslSmoothstep(0.34, 0.64, age)))
      const strength = float(1).sub(tslSmoothstep(gate.z.sub(6), gate.z, distance))
      const angle = seat.w.mul(gate.w).mul(pulse).mul(strength)
      const c = tslCos(angle),
        s = tslSin(angle)
      const rotate = (v) => vec2(v.x.mul(c).sub(v.y.mul(s)), v.x.mul(s).add(v.y.mul(c)))
      p.yz.assign(rotate(p.yz.sub(seat.yz)).add(seat.yz))
      normalLocal.yz.assign(rotate(normalLocal.yz))
    })
    return p.add(vec3(0, rise, 0))
  })()
  cloth.castShadowPositionNode = cloth.positionNode
  light.apply(cloth, 0.68, instanceColor)
  function fan(side, dist, y, s, k, scarf) {
    const x = side * dist
    const style = Math.floor(3 * rnd())
    const coat = pick(coats),
      hat = pick(coats),
      face = pick(faces)
    const seat = [s, y + 1.14 * k, -s, 0]
    const neck = [s, y + 1.37 * k, -s, (rnd() < 0.5 ? -1 : 1) * (0.15 + 0.16 * rnd())]
    function ball(color, h, z, w, b, d, angle = 0, front = 0, joint = seat) {
      add(
        sphere,
        color,
        x - side * front * k,
        y + h * k,
        s + z * k,
        w * k,
        b * k,
        d * k,
        angle,
        0,
        0,
        cloth,
        null,
        !low,
        joint,
      )
    }
    // Each figure is glued to its own round foot and hops with it.
    ball(0xd2a064, 0.045, 0, 0.35, 0.062, 0.35)
    for (const arm of sides) {
      ball(navy, 0.35, arm * 0.127, 0.134, 0.419, 0.121)
      if (!low) ball(0x182335, 0.113, arm * 0.127, 0.19, 0.111, 0.12, 0, 0.046)
      const lift = rnd() < 0.34 ? 1.02 : -1.34 + rnd() * 0.44
      const shoulder = [s, seat[1], -s - arm * 0.24 * k, arm * (1.43 - lift)]
      ball(
        coat,
        1.14 + 0.345 * sin(lift),
        arm * (0.24 + 0.345 * cos(lift)),
        0.121,
        0.411,
        0.122,
        -arm * (PI / 2 - lift),
        0.055,
        shoulder,
      )
      ball(scarf, 1.14 + 0.71 * sin(lift), arm * (0.24 + 0.71 * cos(lift)), 0.121, 0.131, 0.122, 0, 0.077, shoulder)
    }
    ball(scarf, 1.37, 0, 0.263, 0.11, 0.27)
    ball(face, 1.58, 0, 0.244, 0.263, 0.24, 0, 0, neck)
    ball(0x152540, 1.61, 0, 0.123, 0.105, 0.215, 0, 0.154, neck)
    if (style === 0) {
      // Puffer and pom-pom.
      ball(coat, 0.97, 0, 0.32, 0.49, 0.358)
      ball(hat, 1.81, 0, 0.248, 0.216, 0.255, 0, 0, neck)
      ball(scarf, 1.71, 0, 0.277, 0.078, 0.28, 0, 0, neck)
      if (!low) ball(hat, 2.05, 0, 0.101, 0.103, 0.101, 0, 0, neck)
    } else if (style === 1) {
      // Fitted parka and a peaked cap.
      ball(coat, 0.94, 0, 0.239, 0.564, 0.289)
      ball(hat, 1.76, 0, 0.262, 0.147, 0.249, 0, 0, neck)
      ball(hat, 1.706, 0, 0.216, 0.035, 0.24, 0, 0.19, neck)
    } else {
      // Long coat with a flared hem and ear flaps.
      ball(coat, 1.02, 0, 0.26, 0.438, 0.302)
      if (!low) ball(coat, 0.636, 0, 0.327, 0.259, 0.359)
      ball(hat, 1.77, 0, 0.277, 0.195, 0.294, 0, 0, neck)
      for (const ear of sides) ball(hat, 1.59, ear * 0.23, 0.141, 0.168, 0.065, 0, 0, neck)
    }
  }
  function families(side, start, end, dist, floorY) {
    const bank = floorY === undefined
    let s = start
    while (s < end) {
      const size = 2 + Math.floor(3 * rnd())
      const scarf = pick([white, navy, red])
      const depth = bank ? 0.56 * rnd() : 0.22 * rnd()
      for (let i = 0; i < size && s < end; i++) {
        const child = i === 1 && rnd() < 0.55
        const x = dist + depth - (child ? 0.28 : 0) + rnd() * 0.12
        if (abs(s - FINISH) > 2)
          fan(side, x, floorY ?? ground(side * x, s) - 0.045, s, (child ? 0.61 : 0.86) + 0.2 * rnd(), scarf)
        s += 0.91 + rnd() * 0.16
      }
      s += (low ? 1.25 : 0.35) + 0.83 * rnd()
    }
  }
  for (const side of sides) {
    families(side, 41, FINISH + 10, W + 2.42)
    for (const [bank, mid] of stands) {
      if (side !== bank) continue
      for (let row = 0; row < 3; row++) {
        const dist = W + 4.3 + row * 1.22,
          y = 1.47 + row * 0.75
        box(timber, side * dist, y - 0.25, mid, 1.24, 0.5, 17)
        families(side, mid - 7.6, mid + 8, dist - 0.1, y)
      }
      for (const dist of [W + 3.68, W + 7.53]) {
        for (const z of [-8.35, 0, 8.35]) {
          box(timber, side * dist, 2.58, mid + z, 0.19, 7.63, 0.2)
        }
        box(rail, side * dist, 5.77, mid, 0.23, 0.33, 17.4)
        box(rail, side * dist, 1.98, mid, 0.15, 0.19, 17.4)
      }
      box(timber, side * (W + 5.7), 6.08, mid, 5.63, 0.31, 18, 0, 0, -side * 0.11)
      box(white, side * (W + 5.7), 6.29, mid, 5.77, 0.18, 18.16, 0, 0, -side * 0.11)
    }
  }
  let splashS
  return (r, time, reduced) => {
    const lift = reduced ? 0 : 0.16 * smoothstep(r.s, ENTRY, ENTRY + 3)
    cheer.value.set(time, r.s, lift)
    // Recorded ticks make replay, muted play and skipped draws agree.
    if (!r.crashAt) splashS = undefined
    else {
      splashS ??= pondPoseAt(r, r.crashAt)?.s ?? r.s
      const age = (r.tick - r.crashAt) * DT
      gate.value.set(splashS, age, 23, reduced || age >= 1.2 ? 0 : 0.88)
      return
    }
    const result = r.results?.at(-1)
    const age = result ? (r.tick - result.tick) * DT : -1
    if (reduced || !result?.hit || age < 0 || age >= 1.1) gate.value.set(0, 0, 0, 0)
    else gate.value.set(GATES[r.results.length - 1].s, age, result.center ? 25 : 17, result.center ? 1 : 0.82)
  }
}

function festival(root, add, box, low, light) {
  const flag = canvasMap(440, 320, (c) => {
    for (const [color, w] of [
      ['#dc1530', 440],
      ['#fff', 80],
      ['#002457', 40],
    ]) {
      c.fillStyle = color
      c.fillRect(160 - w / 2, 0, w, 320)
      c.fillRect(0, 160 - w / 2, 440, w)
    }
  })
  const pole = new T.CylinderGeometry(0.5, 0.5, 1, 8)
  const triangle = new T.BufferGeometry()
  triangle.setAttribute('position', new T.Float32BufferAttribute([0, 0, 0.5, 0, 0, -0.5, 0.17, -1, 0], 3))
  triangle.setAttribute('uv', new T.Float32BufferAttribute([0, 1, 1, 1, 0.5, 0], 2))
  triangle.computeVertexNormals()
  const cloth = new T.MeshLambertNodeMaterial({ side: T.DoubleSide })
  const fabric = texture(calderaMap('linen'), uv().mul(0.37))
  cloth.colorNode = vec3(fabric.a.sub(0.5).mul(1.37).add(1))
  // Pin the rope edge and let only the free point lift in the crosswind.
  const clock = uniform(0)
  cloth.positionNode = Fn(() => {
    const phase = positionLocal.z.mul(-0.87).add(positionLocal.x.mul(0.28))
    const gust = tslSin(clock.mul(5.4).add(phase))
      .mul(0.16)
      .add(tslSin(clock.mul(8.1).sub(phase.mul(0.51))).mul(0.09))
    const swing = gust.add(0.32)
    const drop = positionGeometry.y.negate()
    normalLocal.xy.assign(vec2(tslCos(swing), tslSin(swing)).negate())
    return positionLocal.add(vec3(tslSin(swing).sub(0.17), tslCos(swing).oneMinus(), 0).mul(drop.mul(0.56)))
  })()
  cloth.castShadowPositionNode = cloth.positionNode
  light.apply(cloth, 0.67, diffuseColor.rgb)
  const flags = []
  function garland(x, s, length, h, steps, size, sag) {
    const span = length / steps
    const y = (u) => ground(x, s + u * length) + h - 4 * sag * u * (1 - u)
    let a = y(0)
    for (let i = 0; i < steps; i++) {
      const b = y((i + 1) / steps),
        z = s + span * (i + 0.5)
      const angle = Math.atan2(b - a, span)
      const d = Math.hypot(b - a, span)
      box(rail, x, (a + b) / 2, z, 0.043, 0.043, d + 0.015, angle)
      add(
        triangle,
        [red, white, navy, white, red, yellow][i % 6],
        x,
        (a + b) / 2,
        z,
        size,
        size,
        size * 0.91,
        angle,
        0,
        0,
        cloth,
      )
      a = b
    }
  }
  for (const side of sides) {
    const edge = side * (W + 1.6)
    for (let s = -5; s <= FINISH + 9; s += 3) {
      if (abs(s - FINISH) < 2) continue
      const y = ground(edge, s)
      add(pole, timber, edge, y + 0.42, s, 0.123, 1.18, 0.123)
      if (abs(s + 3 - FINISH) < 2) continue
      if (s < 40 || s > FINISH - 4) {
        const end = ground(edge, s + 3)
        const a = Math.atan2(end - y, 3)
        box(
          s % 12 === 1 ? red : navy,
          edge,
          (y + end) / 2 + 0.54,
          s + 1.5,
          0.081,
          0.62,
          Math.hypot(3, end - y),
          a,
        )
        box(white, edge, (y + end) / 2 + 0.87, s + 1.5, 0.088, 0.068, Math.hypot(3, end - y), a)
      } else {
        garland(edge, s, 3, 0.91, 5, 0.49, 0.15)
      }
    }
    for (let s = ENTRY - 42; s <= FINISH; s += 20) {
      const x = side * (W + 3.48),
        y = ground(x, s)
      add(pole, rail, x, y + 3.14, s, 0.123, 6.69, 0.123)
      add(pole, yellow, x, y + 6.52, s, 0.185, 0.17, 0.185)
      flags.push({
        s,
        update: flutter(root, x, y + 5.8, s, 1.96, 1.43, { map: flag, wind: POND_WIND }),
      })
      if (s + 20 <= FINISH) garland(x, s, 20, 4.81, 25, 0.68, 0.77)
    }
    for (let s = 0; s < ENTRY; s += 9) {
      const x = side * (W + 0.1)
      const y = height(s)
      add(pole, red, x, y + 0.64, s, 0.12, 1.64, 0.12)
      add(pole, white, x, y + 1.23, s, 0.124, 0.18, 0.124)
      add(pole, yellow, x, y + 1.47, s, 0.141, 0.08, 0.141)
    }
  }
  return (s, t, contactTime) => {
    clock.value = contactTime
    for (const f of flags) if (abs(f.s - s) < (low ? 33 : 75)) f.update(t)
  }
}

export function createArena(scene, options) {
  const { mobile, tier, reduced, sky, shore } = options
  const root = new T.Group()
  const low = mobile || tier === 0
  scene.add(root)
  const { add, paint, glass, finish, levels } = batch(root)
  const cube = new T.BoxGeometry()
  const box = (...args) => add(cube, ...args)
  const pane = (...args) => box(...args, 0, 0, 0, glass, null, false)
  const light = festivalLights(root, box, pane, options)
  light.apply(paint, 0.71, diffuseColor.rgb)
  piste(root, light, shore)
  const arch = finishArch(root, sky, light)
  const updateBuoys = buoys(root, sky)
  const wind = trees(add, low)
  cabins(box, pane)
  const cheer = crowd(add, box, low, light)
  const flags = festival(root, add, box, low, light)
  finish()
  function update(r, t, camera, height) {
    if (camera) {
      const focal = height * camera.projectionMatrix.elements[5] * 0.5
      for (const select of levels) select(-camera.position.z, focal)
    }
    if (reduced?.matches) t = 0
    // Hold new reflected effects on their first frame until actual contact.
    const contactTime = r.entryAt && !reduced?.matches ? (r.tick - r.entryAt) * DT : 0
    light.update(contactTime, r.s)
    wind.value = t
    cheer(r, t, reduced?.matches)
    flags(r.s, t, contactTime)
  }
  function reset() {
    updateBuoys()
    update({ s: 0 }, 0)
  }
  reset()
  return {
    update,
    updateBuoys,
    arch,
    light,
    reset,
    dispose() {
      light.dispose()
      scene.remove(root)
      const resources = new Set()
      root.traverse((obj) => {
        if (obj.isInstancedMesh) resources.add(obj)
        if (obj.geometry) resources.add(obj.geometry)
        if (obj.customDepthMaterial) resources.add(obj.customDepthMaterial)
        if (obj.material) {
          resources.add(obj.material)
          if (obj.material.map) resources.add(obj.material.map)
          if (obj.material.normalMap) resources.add(obj.material.normalMap)
        }
      })
      for (const res of resources) res.dispose()
    },
  }
}
