import * as T from 'three/webgpu'
import {
  Fn,
  abs,
  cameraPosition,
  cameraProjectionMatrix,
  clamp,
  cos,
  dot,
  float,
  fract,
  length,
  max,
  min,
  modelViewMatrix,
  select,
  sin,
  smoothstep,
  uniform,
  varying,
  vec2,
  vec3,
  vec4,
  viewportSize,
} from 'three/tsl'
import { GUST_RATE, GUST_SPACING, windDirection } from '../cloth.js'
import { billboardGeometry, billboardVertex, particleCenter, particleUV } from '../gpu/billboards.js'

// Integral of a gust peaking with the cloth and boughs. Evaluate analytically
// at the bank/flake, so seeking or changing the view never advances a simulation.
function gustOffset(time, xz, axis) {
  const phase = time.mul(GUST_RATE).sub(dot(xz, axis).mul(GUST_SPACING))
  return sin(phase).mul(-0.54 / GUST_RATE)
}

export function windTravel(time, xz, wind) {
  const { x, z } = windDirection(wind)
  const axis = vec2(x, z)
  return axis.mul(time.add(gustOffset(time, xz, axis)))
}

export function flakeField(count, random) {
  return billboardGeometry({
    particleCenter: new T.InstancedBufferAttribute(Float32Array.from({ length: count * 3 }, random), 3),
  })
}

// Shared by the alpine headlamp and daylight snow. The cell follows the
// observer but the crystals stay anchored in world space until the far fade.
export function fallingFlake(t, center, wind) {
  const seed = particleCenter.x.mul(73.5).add(particleCenter.z.mul(192))
  const size = fract(seed.mul(9.781))
  const a = seed.add(t.mul(float(2.1).add(particleCenter.y.mul(3.1))))
  const speed = float(0.68).add(float(0.27).mul(particleCenter.z))
  const fall = float(-1.18).sub(float(1.54).mul(size))
  const span = vec3(18, 13, 22)
  const { x, z } = windDirection(wind)
  const velocity = vec3(speed.mul(x), fall, speed.mul(z))
  const travel = velocity.mul(t).add(vec3(sin(a).mul(0.117), sin(a.mul(1.43)).mul(0.054), cos(a).mul(0.089)))
  const cell = fract(particleCenter.add(travel.sub(center).div(span))).sub(0.5)
  const base = center.add(cell.mul(span))
  const axis = vec2(x, z)
  const gust = axis.mul(gustOffset(t, base.xz, axis)).mul(speed)
  const p = base.add(vec3(gust.x, 0, gust.y))
  const rim = max(abs(cell.x), max(abs(cell.y), abs(cell.z)))
  const eye = p.sub(cameraPosition)
  const d = max(0.001, length(eye))
  const fade = smoothstep(0.395, 0.5, rim)
    .oneMinus()
    .mul(smoothstep(0.8, 2.8, d))
  return { p, eye, d, size, a, velocity, fade }
}

// Roof dimensions in course coordinates. A short falloff at each portal
// allows a little blown snow. Only the volume below the deck is sheltered.
function exposure(p, roofs) {
  let visible = float(1)
  for (const { x, s, width, depth, y, grade = 0 } of roofs) {
    const ds = p.z.negate().sub(s)
    const edge = max(abs(p.x.sub(x)).sub(width / 2), abs(ds).sub(depth / 2))
    const outside = max(edge, p.y.sub(ds.mul(grade).add(y)))
    visible = min(visible, smoothstep(-0.12, 0.75, outside))
  }
  return visible
}

export function snowfall(
  root,
  { snow, wind, roofs = [], mobile, tier, reduced = { matches: false }, floor },
) {
  if (!snow) return null
  // A single draw per active viewport. Keep the same central crystals
  // across tiers and compensate for the lower density on small devices.
  let seed = 18223
  const compact = mobile || !tier
  const geometry = flakeField(
    compact ? 1450 : 3100,
    () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296,
  )
  const clock = uniform(0)
  const alpha = varying(float(), 'snowAlpha')
  const material = new T.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false })
  material.vertexNode = Fn(() => {
    const { p, fade, size } = fallingFlake(clock, cameraPosition, wind)
    const mv = modelViewMatrix.mul(vec4(p, 1))
    const scale = viewportSize.y.mul(0.5).mul(cameraProjectionMatrix[1].y).div(max(0.3, mv.z.negate()))
    const diameter = clamp(size.mul(size).mul(0.042).add(0.014).mul(scale), 1.3, 10)
    const above = floor == null ? float(1) : smoothstep(floor, floor + 0.14, p.y)
    const opacity = fade
      .mul(exposure(p, roofs))
      .mul(above)
      .mul(size.mul(0.33).add(compact ? 0.52 : 0.39))
    alpha.assign(opacity)
    const hidden = mv.z.greaterThan(-0.3).or(opacity.lessThan(0.01))
    return select(hidden, vec4(2, 2, 2, 1), billboardVertex(p, diameter))
  })()
  const q = particleUV().mul(2).sub(1)
  material.colorNode = vec3(0.96, 0.99, 1)
  material.opacityNode = alpha.mul(smoothstep(0.06, 1, dot(q, q)).oneMinus())
  const mesh = new T.Mesh(geometry, material)
  mesh.name = 'Snowfall'
  mesh.visible = !reduced.matches
  mesh.frustumCulled = false
  mesh.renderOrder = 7
  root.add(mesh)
  return {
    update(time) {
      mesh.visible = !reduced.matches
      clock.value = time
    },
    dispose() {
      mesh.removeFromParent()
      geometry.dispose()
      material.dispose()
    },
  }
}
