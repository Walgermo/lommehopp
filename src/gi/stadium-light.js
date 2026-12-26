// A diffuse receiver above a locally planar snow field sees a fraction
// (1 - n·N)/2 of it, cosine weighted. N is the slope normal, not world up.
// Cache only geometry. The same texture works at dusk and under cloud.
import * as T from 'three/webgpu'
import { float, mix, normalWorld, positionWorld, texture, uniform, vec2 } from 'three/tsl'

// Covers both rows of flags, the start and the last marker. A 4 cm grid
// filters over the width of a peg. Clamp to the runout beyond the last row.
const width = 41,
  rows = 193,
  spacing = 0.5,
  x0 = -10,
  s0 = -8

export function slopeMap(height) {
  const data = new Uint8Array(width * rows * 4)
  const encode = (v) => Math.round(127 * v) + 128
  for (let j = 0; j < rows; j++) {
    const s = s0 + j * spacing
    for (let i = 0; i < width; i++) {
      const x = x0 + i * spacing
      const dx = height(x - spacing, s) - height(x + spacing, s)
      const dz = height(x, s + spacing) - height(x, s - spacing)
      const dy = 2 * spacing
      const length = Math.hypot(dx, dy, dz)
      const k = 4 * (j * width + i)
      data[k] = encode(dx / length)
      data[k + 1] = encode(dy / length)
      data[k + 2] = encode(dz / length)
      data[k + 3] = 255
    }
  }
  const map = new T.DataTexture(data, width, rows)
  map.minFilter = map.magFilter = T.LinearFilter
  map.needsUpdate = true
  return map
}

export function stadiumLight(height, hemi, bounce, albedo) {
  const map = slopeMap(height)
  const sky = uniform(new T.Color())
  const toSun = uniform(new T.Vector3())
  return {
    update(direction) {
      sky.value.copy(hemi.color).multiplyScalar(hemi.intensity)
      toSun.value.copy(direction)
    },
    irradiance(open, sunlight, chart) {
      const p = vec2(positionWorld.x, positionWorld.z.negate())
      const uv = p.sub(vec2(x0, s0)).div(spacing).add(0.5).div(vec2(width, rows))
      const slope = texture(map, uv).rgb.mul(255).sub(128).normalize()
      const ground = float(1).sub(normalWorld.dot(slope)).mul(0.5).saturate()
      const skylight = sky.mul(open)
      const directSky = skylight.mul(ground.oneMinus())
      if (!bounce) return directSky
      // R is the snow's sun visibility. The receiver's own shadow is
      // deliberately irrelevant. A first chart eases in from open ground.
      const hit = chart.map.sample(p.sub(chart.frame.xy).mul(chart.frame.zw)).r
      const visibility = mix(float(1), hit, chart.weight)
      const lit = sunlight.mul(slope.dot(toSun).max(0)).mul(visibility).mul(toSun.y.greaterThan(0).select(1, 0))
      const diffuse = skylight.mul(slope.y.add(1).mul(0.5)).mul(albedo)
      return directSky.add(lit.add(diffuse).mul(ground))
    },
    dispose: () => map.dispose(),
  }
}
