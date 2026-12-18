import * as T from 'three/webgpu'
import { inletBuoys } from './inlets.js'
import { makeIceMaterial } from './ice-material.js'

// Four soft race markers on the water side of the shortest crossings.
// One instanced draw, including the white reflector bands.
function markers(course) {
  const sites = inletBuoys(course)
  const profile = [
    [0, -0.5],
    [0.68, -0.12],
    [0.68, 0.52],
    [0.56, 0.84],
    [0.56, 0.84],
    [0.48, 1.18],
    [0.48, 1.18],
    [0.4, 1.52],
    [0, 1.6],
  ]
  const geo = new T.LatheGeometry(
    profile.map(([x, y]) => new T.Vector2(x, y)),
    12,
  )
  const colors = []
  const red = new T.Color(0xff3810)
  for (let i = 0; i < geo.attributes.position.count; i++) {
    const row = i % profile.length
    if (row === 4 || row === 5) colors.push(1, 1, 1)
    else colors.push(red.r, red.g, red.b)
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
