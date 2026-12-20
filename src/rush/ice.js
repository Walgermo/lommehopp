import * as T from 'three/webgpu'
import { inletBuoys } from './inlets.js'
import { makeIceMaterial } from './ice-material.js'

// Four soft race markers on the water side of the shortest crossings.
// One instanced draw, including the checked finish sleeves.
function markers(course) {
  const sites = inletBuoys(course)
  const profile = [
    [0, -0.5],
    [0.68, -0.12],
    [0.68, 0.44],
    [0.6, 0.57],
    [0.55, 0.86],
    [0.5, 1.15],
    [0.4, 1.52],
    [0, 1.6],
  ]
  const segments = 12
  const geo = new T.LatheGeometry(
    profile.map(([x, y]) => new T.Vector2(x, y)),
    segments,
  ).toNonIndexed()
  const colors = []
  const red = new T.Color(0xff3810)
  const navy = new T.Color(0x102541)
  const white = new T.Color(0xfffefa)
  const { position: p, uv } = geo.attributes
  // Colour each triangle uniformly. Use its centre so checks on neighbouring
  // faces meet cleanly without interpolating the dark squares into white.
  for (let i = 0; i < p.count; i += 3) {
    const y = (p.getY(i) + p.getY(i + 1) + p.getY(i + 2)) / 3
    const u = Math.floor(((uv.getX(i) + uv.getX(i + 1) + uv.getX(i + 2)) * segments) / 3)
    const stripe = (u + Number(y > 0.86)) % 2 ? white : navy
    const color = y > 0.57 && y < 1.15 ? stripe : red
    for (let j = 0; j < 3; j++) colors.push(color.r, color.g, color.b)
  }
  geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  const mesh = new T.InstancedMesh(geo, new T.MeshLambertNodeMaterial({ vertexColors: true }), sites.length)
  sites.forEach(({ x, s }, i) => mesh.setMatrixAt(i, new T.Matrix4().makeTranslation(x, 0, -s)))
  return mesh
}

export function createIce(scene, course) {
  // Per-column depth interpolates linearly over both triangles, including
  // the sharp inlets. This is the same 50 cm polyline as the physics.
  const positions = [],
    depth = [],
    faces = []
  const y = course.iceY
  for (let i = 0; i <= 400; i++) {
    const x = -100 + i * 0.5
    const end = course.iceEdge(x)
    // Duplicate the edge to keep the normals of the flat sheet and its broken face separate.
    positions.push(x, y, -course.length, x, y, -end, x, y, -end, x, -0.37, -end)
    depth.push(end - course.length, 0, -1, -1)
    if (i) for (const k of [i * 4, i * 4 + 2]) faces.push(k - 4, k, k - 3, k, k + 1, k - 3)
  }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  geo.setAttribute('rim', new T.Float32BufferAttribute(depth, 1))
  geo.setIndex(faces)
  geo.computeVertexNormals()
  // gap: peaks atlas sheen / frozenGlint from previous onBeforeCompile
  const material = makeIceMaterial()
  const shelf = new T.Mesh(geo, material)
  shelf.receiveShadow = true
  const buoys = markers(course)
  scene.add(shelf, buoys)
  return {
    dispose() {
      scene.remove(shelf, buoys)
      buoys.geometry.dispose()
      buoys.material.dispose()
      buoys.dispose()
      geo.dispose()
      material.dispose()
    },
  }
}
