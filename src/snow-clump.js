import * as T from 'three/webgpu'
import { vec3 } from 'three/tsl'
import { SnowLightingModel, useLightingModel } from './gpu/surface-lighting.js'
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'

// One loose crumb of snow: grains frozen together, never a cut gem. Shared by
// the flying crumbs, the rock caps and the sluff, scaled per instance.
export function snowClump(detail = 2) {
  // Icosahedron faces have their own corners. Weld them for smooth shading.
  const faces = new T.IcosahedronGeometry(1, detail)
  faces.deleteAttribute('uv')
  faces.deleteAttribute('normal')
  const geo = mergeVertices(faces)
  const p = geo.attributes.position
  const v = new T.Vector3()
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize()
    const { x, y, z } = v
    const lobes =
      Math.sin(3.1 * x + 1.7 * y) * Math.cos(2.7 * z - 1.3 * x) + 0.6 * Math.sin(5.3 * y + 4.1 * z + 0.7)
    const grains = Math.sin(11.3 * x + 4.7 * z) * Math.sin(12.7 * y - 3.9 * x) * Math.sin(10.9 * z + 5.1 * y)
    v.multiplyScalar(0.86 + 0.15 * lobes + 0.16 * grains)
    p.setXYZ(i, v.x, v.y, v.z)
  }
  geo.computeVertexNormals()
  return geo
}

// Light scatters right through a crumb this small: a wide wrap keeps its far
// side bright instead of grey like a stone, by day and under the headlamp.
export function clumpMaterial() {
  const mat = new T.MeshLambertNodeMaterial({ color: 0xfafcff })
  return useLightingModel(mat, function snowClumpLight() {
    return new SnowLightingModel({
      wrap: vec3(0.82, 0.86, 0.92),
      // Light that has bounced around inside comes out on every side.
      sun: () => vec3(0.09, 0.1, 0.11),
    })
  })
}
