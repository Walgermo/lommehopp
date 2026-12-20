import * as T from 'three/webgpu'
import {
  Fn,
  attribute,
  cameraProjectionMatrix,
  clamp,
  dot,
  float,
  max,
  mix,
  modelViewMatrix,
  positionView,
  positionWorld,
  smoothstep,
  uniform,
  vec2,
  vec3,
  vec4,
  viewportSize,
  varying,
} from 'three/tsl'
import { billboardGeometry, billboardVertex, particleCenter, particleUV } from '../gpu/billboards.js'
import { valueNoise } from '../gpu/noise.js'
import { groundHeight } from './physics.js'
import { HOUSES, routeX, height, SEA_LEVEL } from './layout.js'

// Restrict scattered light to the lower few metres of cold air. Bake
// local elevation and shelter at each vertex and let the scene depth
// clip the ribbons against the rider, posts and passing debris.
export function mist(scene, { light, evening, tier, mobile, reduced }) {
  halos(scene, evening)
  const positions = [],
    weights = [],
    indices = []
  const low = mobile || !tier
  function bank(cx, s, width, h, amount) {
    const steps = Math.ceil(width * 2)
    for (let i = 0; i <= steps; i++) {
      const t = i / steps
      const x = cx + width * (t - 0.5)
      const z = s + 0.42 * Math.sin(1.15 * x + s)
      const base = groundHeight(z, x)
      const edge = Math.sin(t * Math.PI)
      const depth = height(z + 3, x) - height(z - 3, x)
      const shelter = T.MathUtils.clamp(1 + depth * 0.18, 0.42, 1)
      const j = positions.length / 3
      positions.push(x, base - 0.05, -z, x, base + h * (0.8 + 0.2 * edge), -z + 0.65)
      const density = edge * amount * shelter
      weights.push(0, density, 1, density)
      if (i) indices.push(j - 2, j - 1, j, j, j - 1, j + 1)
    }
  }
  for (const h of HOUSES) {
    for (const front of [h.s - 1.4, h.s + h.d + 1.5]) {
      bank(h.x, front, h.w + 5, 2.8, 0.56)
      if (!low) bank(h.x, front + (front < h.s ? -2.3 : 2.3), h.w + 9, 1.5, 0.42)
    }
  }
  for (let s = 72; s < 136; s += low ? 12 : 6) bank(routeX(s, -1), s, 19, 1.6, 0.55)
  for (const s of [154, 166, 181, 196, 223, 233, 242, 269, 298, 327, 340, 352, 362]) {
    bank(s < 300 ? routeX(s, -1) : 0, s, s < 300 ? 22 : 46, 1.65, 0.55)
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  g.setAttribute('density', new T.Float32BufferAttribute(weights, 2))
  g.setIndex(indices)
  const material = new T.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    fog: false,
  })
  material.forceSinglePass = true
  const wind = uniform(0)
  const air = attribute('density', 'vec2')
  const depth = positionView.z.negate()
  const p = positionWorld.xz.mul(vec2(0.37, 0.71)).add(vec2(wind, positionWorld.y.mul(1.25)))
  const volume = valueNoise(p)
    .mul(0.69)
    .add(valueNoise(p.mul(2.5).sub(vec2(wind.mul(0.6), 0))).mul(0.31))
  const haze = smoothstep(0.15, 0.92, volume.sub(air.x.mul(0.48)))
  const range = smoothstep(1.8, 5.5, depth).mul(smoothstep(42, 81, depth).oneMinus())
  const cold = evening ? vec3(0.24, 0.43, 0.78) : vec3(0.91, 0.98, 1)
  material.colorNode = mix(cold, vec3(1, 0.65, 0.29), smoothstep(0.04, 0.4, light.flux))
  material.opacityNode = haze.mul(range).mul(air.y).mul(air.x.oneMinus()).mul(light.flux.mul(1.35).add(0.51))
  const mesh = new T.Mesh(g, material)
  mesh.name = 'Fjellvik • spindrift'
  mesh.renderOrder = 2
  scene.add(mesh)
  return (r, t) => {
    wind.value = reduced.matches ? 0 : -0.56 * t
  }
}

// A depth-tested halo at each actual lantern avoids a full-screen bloom
// pass. Cap its projected size as the camera passes under an entrance.
function halos(scene, evening) {
  const lamps = []
  for (const h of HOUSES) {
    const y = height(h.s, h.x)
    for (const side of [-1, 1]) {
      const x = h.x + side * (h.w / 2 - 0.42)
      lamps.push(x, y + 5, h.s * -1 + 0.59, x, y + 5, -h.s - h.d - 0.59)
      for (const k of [0.28, 0.7]) lamps.push(h.x + side * 3.25, y + 4.34, -h.s - h.d * k)
    }
  }
  const x = routeX(116, -1)
  for (let i = -9; i <= 9; i++) if (Math.abs(i) >= 4) lamps.push(x + i, height(116, x) + 6.23, -114.03)
  lamps.push(23, SEA_LEVEL + 8.83, -351.92)
  const g = billboardGeometry({ particleCenter: new T.InstancedBufferAttribute(new Float32Array(lamps), 3) })
  const mat = new T.NodeMaterial()
  mat.transparent = true
  mat.depthWrite = false
  mat.blending = T.AdditiveBlending
  const strength = varying(float(0), 'lampStrength')
  mat.vertexNode = Fn(() => {
    const z = modelViewMatrix.mul(vec4(particleCenter, 1)).z.negate()
    strength.assign(smoothstep(1.4, 4, z).mul(smoothstep(42, 85, z).oneMinus()))
    const size = viewportSize.y.mul(cameraProjectionMatrix[1].y).mul(1.56).div(max(0.1, z))
    return billboardVertex(particleCenter, clamp(size, 1, 185))
  })()
  const q = particleUV().mul(2).sub(1)
  const rr = dot(q, q)
  const fade = max(0, float(1).sub(rr)).div(rr.mul(16).add(1))
  mat.fragmentNode = vec4(vec3(1, 0.56, 0.18), fade.mul(strength).mul(evening ? 0.67 : 0.28))
  const mesh = new T.Mesh(g, mat)
  mesh.frustumCulled = false
  mesh.name = 'Fjellvik • lanterns'
  mesh.renderOrder = 3
  scene.add(mesh)
}
