import * as T from 'three/webgpu'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { attribute, mix, positionLocal, sin, vertexColor } from 'three/tsl'
import { METRE } from './physics.js'

// Things dropped from a pocket beside the course, at their true size. The eye
// knows how big a pencil is, so each one tells it how small the skier is.
// Pure set dressing: nothing here collides.
const cm = (x) => (x * 0.01) / METRE
const { PI } = Math

function part(geometry, color, wood = 0) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry
  const c = new T.Color(color)
  const n = g.attributes.position.count
  const colors = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) c.toArray(colors, i * 3)
  g.setAttribute('color', new T.BufferAttribute(colors, 3))
  g.setAttribute('timber', new T.BufferAttribute(new Float32Array(n).fill(wood), 1))
  g.deleteAttribute('uv')
  return g
}

const lathe = (points, segments = 20) =>
  new T.LatheGeometry(
    points.map(([r, y]) => new T.Vector2(cm(r), cm(y))),
    segments,
  )

// All lie along x with the snow line at y = 0.
function pencil() {
  const hex = (r, length, at, color, wood, tip = r) =>
    part(
      new T.CylinderGeometry(cm(tip), cm(r), cm(length), wood ? 12 : 6)
        .rotateZ(-PI / 2)
        .translate(cm(at + length / 2), cm(0.22), 0),
      color,
      wood,
    )
  return [
    hex(0.37, 13.6, -8, 0xf0a81c),
    hex(0.36, 1.7, 5.6, 0xd9ab74, 1, 0.1),
    hex(0.1, 0.42, 7.3, 0x24252b, 0, 0.02),
    part(
      new T.CylinderGeometry(cm(0.38), cm(0.38), cm(1.1), 16)
        .rotateZ(PI / 2)
        .translate(cm(-8.5), cm(0.22), 0),
      0xb9a262,
    ),
    part(
      new T.CylinderGeometry(cm(0.34), cm(0.31), cm(1), 16).rotateZ(-PI / 2).translate(cm(-9.5), cm(0.22), 0),
      0xd8736a,
    ),
  ]
}

function clothesPeg() {
  const pieces = []
  for (const side of [-1, 1]) {
    const profile = new T.Shape()
    const points = [
      [-3.6, 0.32],
      [-3.4, 0.86],
      [0.2, 0.62],
      [3.1, 0.5],
      [3.7, 0.2],
      [3.7, 0.02],
      [2.6, 0.02],
      [2.2, 0.16],
      [1.7, 0.02],
      [0.4, 0.02],
    ]
    points.forEach(([x, y], i) => profile[i ? 'lineTo' : 'moveTo'](cm(x), cm(side * y)))
    profile.closePath()
    pieces.push(
      part(
        new T.ExtrudeGeometry(profile, {
          depth: cm(0.8),
          bevelSize: cm(0.05),
          bevelThickness: cm(0.05),
          bevelSegments: 2,
        })
          .rotateX(PI / 2)
          .translate(0, cm(0.75), 0),
        0xdcb07a,
        1,
      ),
    )
  }
  for (let i = 0; i < 5; i++)
    pieces.push(
      part(
        new T.TorusGeometry(cm(0.42), cm(0.07), 6, 18).rotateX(PI / 2).translate(0, cm(0.12 + i * 0.16), 0),
        0xaab2ba,
      ),
    )
  return pieces
}

function matchbox() {
  const pieces = [
    part(new T.BoxGeometry(cm(5.3), cm(1.5), cm(3.6)).translate(0, cm(0.62), 0), 0x1f4f86),
    part(new T.BoxGeometry(cm(4.1), cm(0.03), cm(2.6)).translate(0, cm(1.385), 0), 0xf3e6c6),
    part(new T.CylinderGeometry(cm(0.95), cm(0.95), cm(0.03), 24).translate(0, cm(1.41), 0), 0xd23a24),
    part(new T.BoxGeometry(cm(5.32), cm(1.1), cm(0.03)).translate(0, cm(0.62), cm(1.81)), 0x4a2f2a),
    // The tray, left a little open.
    part(new T.BoxGeometry(cm(1.3), cm(1.2), cm(3.3)).translate(cm(3.1), cm(0.62), 0), 0xe5d3ad, 1),
  ]
  for (const [x, z, turn] of [
    [4.6, 2.6, 0.5],
    [6.2, 0.4, -0.35],
    [5.4, -2.2, 1.2],
  ]) {
    pieces.push(
      part(
        new T.BoxGeometry(cm(4.3), cm(0.21), cm(0.21)).rotateY(turn).translate(cm(x), cm(0.12), cm(z)),
        0xe3c08c,
        1,
      ),
      part(
        new T.SphereGeometry(cm(0.19), 10, 8)
          .scale(1.5, 1, 1)
          .translate(cm(2.15), 0, 0)
          .rotateY(turn)
          .translate(cm(x), cm(0.14), cm(z)),
        0xb92a1c,
      ),
    )
  }
  return pieces
}

function spool() {
  const pieces = [
    part(
      lathe([
        [0, 0],
        [1.45, 0],
        [1.55, 0.12],
        [1.5, 0.42],
        [0.95, 0.72],
        [0.95, 3.5],
        [1.5, 3.8],
        [1.55, 4.1],
        [1.45, 4.22],
        [0.35, 4.22],
        [0.3, 4],
        [0, 4],
      ]),
      0xd6a669,
      1,
    ),
  ]
  for (let i = 0; i < 13; i++)
    pieces.push(
      part(
        new T.TorusGeometry(cm(1.06 + 0.12 * Math.sin(((i + 0.5) * PI) / 13)), cm(0.13), 6, 22)
          .rotateX(PI / 2)
          .translate(0, cm(0.92 + i * 0.198), 0),
        i % 2 ? 0xc02b26 : 0xa9211f,
      ),
    )
  return pieces
}

function button() {
  const pieces = [
    part(
      lathe([
        [0, 0.02],
        [1.05, 0],
        [1.15, 0.13],
        [1.1, 0.28],
        [0.95, 0.31],
        [0.82, 0.2],
        [0, 0.18],
      ]),
      0x2f8f86,
    ),
  ]
  for (const [x, z] of [
    [1, 1],
    [-1, 1],
    [1, -1],
    [-1, -1],
  ])
    pieces.push(
      part(
        new T.CylinderGeometry(cm(0.11), cm(0.11), cm(0.02), 10).translate(
          cm(x * 0.24),
          cm(0.2),
          cm(z * 0.24),
        ),
        0x0d2422,
      ),
    )
  return pieces
}

const models = { pencil, clothesPeg, matchbox, spool, button }
// How far along the course, and a turn. On the piste each one lies against a
// tree, close to the racing line but where no ski can reach it.
const race = [
  ['matchbox', 0.055, 0.5],
  ['pencil', 0.12, 0.35],
  ['button', 0.2, 0],
  ['clothesPeg', 0.29, 0.6],
  ['spool', 0.38, 0.4],
  ['pencil', 0.49, -0.4],
  ['matchbox', 0.6, 2.8],
  ['button', 0.67, 0],
  ['clothesPeg', 0.76, -0.5],
  ['spool', 0.88, 1],
]
// Beside the inrun and the landing: x and s in the hill's own frame.
const jump = [
  ['clothesPeg', 2.9, 4.5, 0.7],
  ['pencil', -3.3, 10, 1.2],
  ['matchbox', 3.4, 17, 2.4],
]

export function layout(terrain) {
  if (terrain.endless) return []
  if (terrain.jump) return jump.map(([kind, x, s, turn]) => ({ kind, x, s, turn }))
  const pines = terrain.obstacles.filter(
    ([x, s, type]) => type === 'pine' && Math.abs(x - terrain.center(s)) < 11,
  )
  const used = new Set()
  return race.flatMap(([kind, along, turn]) => {
    const at = along * terrain.LENGTH
    const tree = pines
      .filter((pine) => !used.has(pine))
      .sort((a, b) => Math.abs(a[1] - at) - Math.abs(b[1] - at))[0]
    if (!tree) return []
    used.add(tree)
    const [x, s, , r] = tree
    const outward = Math.sign(x - terrain.center(s)) || 1
    // Uphill of the trunk, towards the camera, and on its far side.
    return { kind, x: x + outward * r * 0.7, s: s - r - 0.75, turn }
  })
}

export function keepsakes(scene, terrain, lighting) {
  const { height } = terrain
  const mat = new T.MeshPhongNodeMaterial({ shininess: 58, specular: 0x3a3a3a })
  const timber = attribute('timber', 'float')
  const grain = sin(positionLocal.x.mul(47).add(sin(positionLocal.z.mul(19)).mul(1.7)))
  mat.colorNode = vertexColor().rgb.mul(grain.mul(timber).mul(0.09).add(1))
  mat.shininessNode = mix(58, 12, timber)
  lighting?.apply(mat, 0.6, mat.colorNode)
  const built = {}
  const up = new T.Vector3(0, 1, 0)
  const normal = new T.Vector3()
  const spin = new T.Quaternion()
  const items = layout(terrain).map(({ kind, x, s, turn }) => {
    built[kind] ??= mergeGeometries(models[kind]())
    const mesh = new T.Mesh(built[kind], mat)
    const e = 0.15
    normal.set(height(x - e, s) - height(x + e, s), 2 * e, height(x, s + e) - height(x, s - e)).normalize()
    // Settled a few millimetres into the crust, square to the slope.
    mesh.position.set(x, height(x, s) - cm(0.15), -s)
    mesh.quaternion.setFromUnitVectors(up, normal).multiply(spin.setFromAxisAngle(up, turn))
    mesh.castShadow = mesh.receiveShadow = true
    mesh.matrixAutoUpdate = false
    mesh.updateMatrix()
    scene.add(mesh)
    return { mesh, s }
  })
  return (s) => {
    for (const item of items) item.mesh.visible = item.s - s > -12 && item.s - s < 70
  }
}
