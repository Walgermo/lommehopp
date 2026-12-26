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
import { windTravel } from './snowfall.js'
import { valueNoise } from '../gpu/noise.js'
// Restrict scattered light to the lower few metres of cold air. Bake
// local elevation and shelter at each vertex and let the scene depth
// clip the ribbons against the rider, posts and passing debris.
export function coldAir(
  scene,
  { light, evening, reduced, wind, banks, lamps, height, slopeHeight = height, spacing = 0.5, softGround = false },
) {
  const dusk = uniform(evening ? 1 : 0)
  const shine = lamps.length ? halos(scene, lamps, dusk) : null
  const offsets = []
  const previous = []
  const indices = []
  let count = 0
  for (const [, , width] of banks) {
    const steps = Math.ceil(width / spacing)
    offsets.push({ start: count, steps })
    count += 2
    for (let i = 0; i < steps; i++) {
      indices.push(count - 2, count - 1, count, count, count - 1, count + 1)
      count += 2
    }
  }
  const pos = new T.BufferAttribute(new Float32Array(count * 3), 3)
  const weight = new T.BufferAttribute(new Float32Array(count * 2), 2)
  // For an endless course, recycle only the banks crossing a cell boundary.
  function setMist(rows) {
    let changed = false
    for (let k = 0; k < rows.length; k++) {
      const row = rows[k]
      const old = previous[k]
      if (old && row.length === old.length && row.every((v, i) => v === old[i])) continue
      changed = true
      previous[k] = row.slice()
      const [cx, s, width, h = 1.65, amount = 0.52, along = false] = row
      const { start, steps } = offsets[k]
      for (let i = 0; i <= steps; i++) {
        const t = i / steps
        const offset = width * (t - 0.5)
        const bend = 0.42 * Math.sin(1.15 * (cx + offset) + s)
        const x = cx + (along ? bend : offset)
        const z = s + (along ? offset : bend)
        const base = height(x, z)
        const edge = Math.sin(t * Math.PI)
        const depth = slopeHeight(x, z + 3) - slopeHeight(x, z - 3)
        const shelter = T.MathUtils.clamp(1 + depth * 0.18, 0.42, 1)
        const j = start + i * 2
        pos.setXYZ(j, x, base - 0.05, -z)
        pos.setXYZ(j + 1, x + (along ? 0.65 : 0), base + h * (0.8 + 0.2 * edge), -z + (along ? 0 : 0.65))
        const density = edge * amount * shelter
        weight.setXY(j, 0, density)
        weight.setXY(j + 1, 1, density)
      }
    }
    if (changed) pos.needsUpdate = weight.needsUpdate = true
  }
  setMist(banks)
  const g = new T.BufferGeometry()
  g.setAttribute('position', pos)
  g.setAttribute('density', weight)
  g.setIndex(indices)
  const material = new T.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    fog: false,
  })
  material.forceSinglePass = true
  const clock = uniform(0)
  const air = attribute('density', 'vec2')
  const depth = positionView.z.negate()
  const drift = varying(windTravel(clock, positionWorld.xz, wind).mul(vec2(0.37, 0.71)))
  const p = positionWorld.xz.mul(vec2(0.37, 0.71)).add(vec2(0, positionWorld.y.mul(1.25))).sub(drift)
  const volume = valueNoise(p)
    .mul(0.69)
    .add(valueNoise(p.mul(2.5).add(drift.mul(0.6))).mul(0.31))
  const haze = smoothstep(0.15, 0.92, volume.sub(air.x.mul(0.48)))
  const range = smoothstep(1.8, 5.5, depth).mul(smoothstep(42, 81, depth).oneMinus())
  const cold = mix(vec3(0.91, 0.98, 1), vec3(0.24, 0.43, 0.78), dusk)
  material.colorNode = mix(cold, light.mistTint ?? vec3(1, 0.65, 0.29), smoothstep(0.04, 0.4, light.flux))
  material.opacityNode = haze.mul(range).mul(air.y).mul(air.x.oneMinus()).mul(light.flux.mul(1.35).add(0.51))
  // When the ground intersects a bank, only part of the fog lies
  // between the camera and the snow. Taper the optically thin
  // contribution over the bottom third of each ribbon.
  if (softGround) material.opacityNode = material.opacityNode.mul(smoothstep(0.05, 0.38, air.x))
  const mesh = new T.Mesh(g, material)
  mesh.name = 'Spindrift'
  mesh.renderOrder = 2
  mesh.frustumCulled = false
  if (count) scene.add(mesh)
  return {
    setMist,
    update(t, night = evening) {
      clock.value = reduced.matches ? 0 : t
      dusk.value = night ? 1 : 0
    },
    dispose() {
      for (const m of [shine, mesh])
        if (m) {
          m.removeFromParent()
          m.geometry.dispose()
          m.material.dispose()
        }
    },
  }
}
// A depth-tested halo at each actual lantern avoids a full-screen bloom
// pass. Cap its projected size as the camera passes under an entrance.
function halos(scene, lamps, dusk) {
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
  mat.fragmentNode = vec4(vec3(1, 0.56, 0.18), fade.mul(strength).mul(dusk.mul(0.39).add(0.28)))
  const mesh = new T.Mesh(g, mat)
  mesh.frustumCulled = false
  mesh.name = 'Lanterns'
  mesh.renderOrder = 3
  scene.add(mesh)
  return mesh
}
