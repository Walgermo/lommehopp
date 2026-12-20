import * as T from 'three/webgpu'
import { attribute, materialColor, normalWorld, positionWorld, texture, vec2, vec3, vec4 } from 'three/tsl'

const { abs, exp, max, min, round, sqrt } = Math
const bay = 22 / 3
const bell = (x, y) => exp(-x * x - y * y)
const fade = (x, width) => T.MathUtils.smoothstep(x, -width, width)
const bayOffset = (s) => s - 23 - bay * min(3, max(0, round((s - 23) / bay)))

// Project the six panes along the key light. Farther from the window,
// more of the sky is visible around each muntin and the shadow softens.
function panes(u, v, depth) {
  const blur = 0.026 + 0.034 * depth
  const x = abs(u)
  const y = abs(v - 3.3)
  const reveal = 1.67 + 0.29 * bell(0, (v - 2.21) * 1.5)
  const frame = fade(reveal - x, blur) * fade(1.69 - y, blur)
  const cross = fade(abs(x - 0.68) - 0.06, blur) * fade(y - 0.07, blur)
  return frame * (0.12 + 0.88 * cross)
}

// A single chart per receiving surface. Opposing log walls share a
// chart, as do the two slopes of the roof. Coordinates are in metres.
function bake(density) {
  const width = 48 * density
  const height = 32 * density
  const pixels = new Uint8ClampedArray(width * height * 4)
  let i = 0
  function store(ao, key, warm, cold) {
    // Square-root encoding preserves dark gradients while carrying HDR
    // light around a sconce. Alpha attenuates the moving direct lights.
    pixels[i++] = 127.5 * sqrt(ao * (0.018 + 0.93 * warm + 0.24 * cold))
    pixels[i++] = 127.5 * sqrt(ao * (0.022 + 0.42 * warm + 0.64 * cold))
    pixels[i++] = 127.5 * sqrt(ao * (0.037 + 0.13 * warm + 1.41 * cold))
    pixels[i++] = 255 * ao * key
  }

  for (let j = 0; j < height; j++) {
    const s = 18 + (j + 0.5) / density
    const end = 50 - s
    const u = bayOffset(s)
    const sconce = min(abs(s - 34), abs(abs(s - 34) - bay))
    const post = min(sconce, abs(s - 18.4), abs(s - 49.6))
    for (let k = 0; k < width; k++) {
      const t = (k + 0.5) / density
      if (t < 20) {
        const x = t - 10
        const side = 10 - abs(x)
        const hearth = max(abs(x) - 2.63, end - 1.59)
        const edge = max(0, min(side - 0.22, end - 0.2, hearth))
        const ao = (1 - 0.73 * exp(-edge * 3.3)) * (1 - 0.46 * bell(side * 1.4, post * 2.6))

        // Dusk enters from the left. Broader, fainter reflections of the
        // sky enter from the other windows and the open front of the hall.
        const depth = t - 0.22
        const beam = depth < 6.5 ? panes(bayOffset(s + depth * 0.5), depth * 0.86, depth) : 0
        const sky =
          (x < 0 ? 0.3 : 0.54) * bell((side - 2.3) / 2.35, u / 2.2) +
          0.47 * bell((end - 2.4) / 2.2, (abs(x) - 6) / 2.3) +
          0.62 * bell((s - 18) / 3.3, x / 5)
        const warm =
          0.35 * bell(x / 2.8, (s - 24) / 2.8) +
          0.17 * bell((side - 1.6) / 1.8, sconce / 1.7) +
          0.64 * bell(x / 2.25, (end - 1.2) / 2.9)
        store(ao, 0.43 + 0.31 * beam + 0.48 * warm, warm, sky + 0.94 * beam)
      } else if (t < 38) {
        const back = t >= 28
        const y = back ? t - 28 : t - 20
        const x = abs(s - 28)
        const window = back ? abs(x - 6) : abs(u)
        const lamp = back ? abs(x - 3.22) : sconce
        const top = back ? 10 - 0.3 * x : 7
        const edge = max(0, min(back ? 10 - x : end, y - 0.24, top - y))
        const sill = max(window - 2.42, 0)
        const ao =
          (1 - 0.61 * exp(-edge * 2.45)) *
          (1 - 0.56 * bell(sill * 4, (y - 1.27) * 5)) *
          (1 - 0.37 * bell((window - 2.13) * 2, (y - 3.3) / 2.3))
        const cold =
          0.47 * bell(window / 2.25, (y - 3.13) / 2.25) + 0.17 * bell(window / 1.95, (y - 0.93) / 0.77)
        const light = bell(lamp * 0.86, (y - 3.67) * 0.65)
        const fire = back ? 0.53 * bell(x / 2.1, (y - 1.4) / 1.27) : 0
        store(ao, 0.58 + 0.28 * light, 0.97 * light + 1.12 * light ** 6 + fire, cold)
      } else {
        const x = t - 38
        const ao = (1 - 0.58 * exp(-post * 3.1)) * (1 - 0.52 * exp(-min(10 - x, end) * 1.6))
        const bounce = 0.18 * bell(x / 3.1, (s - 24) / 3.1) + 0.15 * bell((10 - x) / 2.3, sconce / 2)
        store(ao, 0.52, bounce, 0.09 * bell((10 - x) / 2.4, u / 2))
      }
    }
  }
  const atlas = new T.DataTexture(new Uint8Array(pixels.buffer), width, height)
  atlas.name = 'Hytta · window light and diffuse bounce'
  atlas.magFilter = atlas.minFilter = T.LinearFilter
  atlas.needsUpdate = true
  return atlas
}

export function indirect({ scene, tier, mobile }) {
  const atlas = bake(mobile || !tier ? 10 : 16)
  const p = positionWorld
  const s = p.z.negate().sub(18)
  const x = p.x.abs()
  const margin = 0.055
  const floor = vec2(p.x.add(10).clamp(margin, 20 - margin), s)
  const roof = vec2(x.min(10 - margin).add(38), s)
  const wall = vec2(p.y.clamp(margin, 8 - margin).add(20), s)
  const back = vec2(p.y.clamp(margin, 10 - margin).add(28), p.x.add(10))
  const walls = s.greaterThan(30.3).select(back, wall)
  const hall = p.y
    .lessThan(0.035)
    .select(floor, p.y.greaterThan(6.55).and(s.lessThan(30.3)).select(roof, walls))

  // Project moving pieces back to the floor along the light direction.
  // Carry daylight over tabletops but keep their undersides sheltered.
  const shift = p.y.mul(1 / 0.86)
  const projected = vec2(p.x.add(shift).add(10).clamp(0.1, 19.9), s.sub(shift.mul(0.5)))
  const visited = new Set()
  for (const mesh of scene.children) {
    const m = mesh.material
    if (!m || m.transparent || visited.has(m)) continue
    const moving = mesh.geometry?.hasAttribute('firstPart')
    if (!moving && !/^Hytta · (oak|floor|slate|wool|hardware)$/.test(mesh.name)) continue
    visited.add(m)
    const sample = texture(atlas, (moving ? projected : hall).div(vec2(48, 32)))
    const bounce = sample.rgb.mul(sample.rgb).mul(4)
    const base = m.colorNode || materialColor
    const paint = m.vertexColors ? base.rgb.mul(attribute('color', 'vec3')) : base.rgb
    const fill = moving ? bounce.mul(normalWorld.y.mul(0.27).add(0.46)) : bounce
    const gain = moving ? sample.a.mul(0.35).add(0.66) : sample.a
    m.colorNode = base.mul(vec4(vec3(gain).add(fill.mul(0.57)), 1))
    const spill = paint.mul(fill).mul(0.64)
    m.emissiveNode = m.emissiveNode ? m.emissiveNode.add(spill) : spill
  }
}
