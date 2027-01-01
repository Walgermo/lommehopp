import { detailEnabled } from './gpu/detail-policy.js'
import { FabricLightingModel, useLightingModel } from './gpu/surface-lighting.js'
import { calderaFinish } from './gpu/caldera.js'
import { computeVertexNormals } from './gpu/fast-normals.js'
import * as T from 'three/webgpu'
import {
  Fn,
  float,
  vec3,
  abs,
  dot,
  max,
  mix,
  smoothstep,
  length,
  normalView,
  positionViewDirection,
  vertexColor,
  materialColor,
} from 'three/tsl'
const { sin, cos, sqrt } = Math

// Positive "along" blows down the course (world -Z), "cross" to skier right.
export const PARK_WIND = { along: -1, cross: 0 }
export const VILLAGE_WIND = { along: -1, cross: 0 }
export const POND_WIND = { along: -0.6, cross: 0.96 }
export const GUST_RATE = 0.82
export const GUST_SPACING = 0.038
export function windDirection(wind) {
  const { cross, along } = wind ?? { cross: -0.94, along: -0.34 }
  const speed = Math.hypot(cross, along)
  return speed ? { x: cross / speed, z: -along / speed } : { x: -1, z: 0 }
}

export function gustPhase(direction, x, s) {
  return (direction.z * s - direction.x * x) * GUST_SPACING
}

// Numerically integrate the local fabric tangent along each warp yarn.
// Pole edge pinned, equal arc length in every row. A travelling bend, gravity
// and tip flutter vary orientation without stretching the printed cross.
// A flag this small flaps quickly: the rates belong to 15 cm of cloth.
export function flutter(scene, x, y, s, width, height, { map, color = 0xffffff, wind } = {}) {
  const pennant = !map
  const cols = pennant ? 14 : 32,
    rows = pennant ? 5 : 16
  const cloth = new T.PlaneGeometry(width, height, cols, rows)
  const { position: p, uv } = cloth.attributes
  const colors = new T.Float32BufferAttribute(new Float32Array(p.count * 3), 3)
  cloth.setAttribute('color', colors)
  for (let i = 0; i < p.count; i++) {
    const u = (i % (cols + 1)) / cols,
      v = Math.floor(i / (cols + 1)) / rows
    uv.setXY(i, u, 1 - v)
  }
  const mat = new T.MeshStandardNodeMaterial({
    side: T.DoubleSide,
    roughness: 0.88,
    color,
    map: map || null,
    vertexColors: true,
  })
  calderaFinish(mat, 'linen', { repeat: [width / height, 1], strength: 0.34, contrast: 0.46 })
  // Back-lit thread colour is strongest in the thin single layer. Rim fill
  // approximates the previous onBeforeCompile silk membrane.
  if (detailEnabled('transmission'))
    useLightingModel(mat, function fabric() {
      return new FabricLightingModel()
    })
  else
    mat.emissiveNode = Fn(() => {
      const rim = float(1).sub(abs(dot(positionViewDirection, normalView)))
      const thread = smoothstep(0.65, 0.92, vertexColor().r)
      const tint = materialColor.mul(vertexColor().rgb)
      return tint.mul(float(0.055).add(float(0.12).mul(rim).mul(rim))).add(tint.mul(thread.mul(0.04)))
    })()
  const mesh = new T.Mesh(cloth, mat)
  mesh.position.set(x, y, -s)
  const direction = windDirection(wind)
  mesh.rotation.y = Math.atan2(direction.z, -direction.x) - 0.24
  mesh.castShadow = mesh.receiveShadow = true
  scene.add(mesh)
  const phase = gustPhase(direction, x, s)
  const dx = width / cols
  const ripple = new Float64Array(cols + 1)
  const update = (time) => {
    const gust = (0.5 - 0.5 * cos(GUST_RATE * time + phase)) ** 4
    const billow = 0.48 + 0.42 * gust + 0.13 * sin(1.12 * time + 0.28 * x)
    const travel =
      time * (wind ? 0.52 + Math.hypot(wind.along, wind.cross) : 1) * (pennant ? 8.6 : 6.9) + phase
    const turn = 0.24 + 0.28 * sin(0.97 * time + phase)
    for (let i = 0; i <= cols; i++) ripple[i] = 0.47 * sin(2.04 * time - 3 * (i / cols) + x)
    for (let j = 0; j <= rows; j++) {
      const v = j / rows - 0.5
      let px = 0,
        py = -v * height,
        pz = 0
      for (let i = 0; i <= cols; i++) {
        const id = j * (cols + 1) + i,
          u = i / cols
        const w = travel - 8.5 * u + 1.37 * v + ripple[i]
        const bend = cos(w)
        const wrinkle = sin(18 * u - 6.1 * time + v * 4.4 + x * 0.16)
        if (i) {
          const yaw =
            turn + (0.32 + 0.41 * u) * sin(w) + 0.21 * wrinkle + 0.16 * u * sin(30 * u + v * 6 - travel * 2)
          const slope =
            -(0.21 - 0.17 * billow) - (0.34 - 0.22 * billow) * u + 0.14 * bend + 0.09 * u * wrinkle
          const step = dx / sqrt(1 + slope * slope)
          px -= step * cos(yaw)
          py += step * slope
          pz += step * sin(yaw)
        }
        p.setXYZ(id, px, py + (pennant ? v * height * u * 0.985 : 0), pz)
        const hem = i === 0 || i === cols || j === 0 || j === rows
        const shade = (hem ? 0.68 : 1) * (0.9 + 0.1 * bend + 0.055 * wrinkle)
        colors.setXYZ(id, shade, shade, shade)
      }
    }
    p.needsUpdate = colors.needsUpdate = true
    computeVertexNormals(cloth)
  }
  update(0)
  return update
}
