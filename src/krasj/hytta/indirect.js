import * as T from 'three/webgpu'
import {
  attribute,
  dot,
  materialColor,
  mix,
  normalWorld,
  positionWorld,
  smoothstep,
  texture,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { OBJECTS } from './layout.js'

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

// A single chart per receiving surface. The two slopes of the roof
// share a chart. Coordinates are in metres.
function bake(density) {
  const width = 56 * density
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
    // The first post on the kitchen side has no lamp above the stove.
    const kitchenSconce = min(abs(s - 34), abs(s - 34 - bay))
    // Three fixed lamps above the splashback stay lit as the cabinets
    // scatter. Bake their overlapping pools into the existing light atlas.
    const stove = bell((s - 26.3) / 1.74, 0)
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
          0.47 * stove * bell((x - 8.7) / 2.19, 0) +
          0.17 * bell((side - 1.6) / 1.8, (x > 0 ? kitchenSconce : sconce) / 1.7) +
          0.64 * bell(x / 2.25, (end - 1.2) / 2.9)
        store(ao, 0.43 + 0.31 * beam + 0.48 * warm, warm, sky + 0.94 * beam)
      } else if (t < 38 || t >= 48) {
        const kitchen = t >= 48
        const back = t >= 28 && !kitchen
        const y = t - (kitchen ? 48 : back ? 28 : 20)
        const x = abs(s - 28)
        const window = back ? abs(x - 6) : abs(u)
        const lamp = back ? abs(x - 3.22) : kitchen ? kitchenSconce : sconce
        const top = back ? 10 - 0.3 * x : 7
        const edge = max(0, min(back ? 10 - x : end, y - 0.24, top - y))
        const sill = max(window - 2.42, 0)
        const ao =
          (1 - 0.61 * exp(-edge * 2.45)) *
          (1 - 0.56 * bell(sill * 4, (y - 1.27) * 5)) *
          (1 - 0.37 * bell((window - 2.13) * 2, (y - 3.3) / 2.3))
        const cold =
          0.47 * bell(window / 2.25, (y - 3.13) / 2.25) + 0.17 * bell(window / 1.95, (y - 0.93) / 0.77)
        // The shade cuts the sideways spill. Its open ends cast broad
        // fans of light, slightly stronger above the glass chimney.
        const rise = y - 3.67
        const cone = bell(lamp / (0.31 + 0.54 * abs(rise)), rise / (rise > 0 ? 1.84 : 1.4))
        const light = 1 / (1 + 5.8 * lamp * lamp + 2.4 * rise * rise)
        const fire = back ? 0.53 * bell(x / 2.1, (y - 1.4) / 1.27) : 0
        const worktop = kitchen ? 0.75 * stove * bell((y - 1.47) / 0.84, 0) : 0
        store(ao, 0.58 + 0.28 * light, 1.7 * light + 0.79 * cone + fire + worktop, cold)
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

// A single filtered lookup for broad furniture shade, lamps, television
// spill and candlelight. Bake a sparse footprint per source once. When a
// support breaks or the replay rewinds, change only its contribution.
export function roomField(density, backend) {
  const width = 20 * density
  const height = 32 * density
  const pixels = new Uint8Array(width * height * 4)
  const sums = new Uint16Array(pixels.length)
  const map = new T.DataTexture(pixels, width, height)
  map.name = 'Hytta · furniture and practical lights'
  map.magFilter = map.minFilter = T.LinearFilter
  const sources = []
  function stamp(o, channel, rx, rs, strength, w = 0, d = 0, offset = 0) {
    const c = Math.cos(o.angle),
      s = Math.sin(o.angle)
    const x = o.x + offset * s + 10,
      z = o.s - offset * c - 18
    const extentX = abs(c) * (w + 2 * rx) + abs(s) * (d + 2 * rs)
    const extentZ = abs(s) * (w + 2 * rx) + abs(c) * (d + 2 * rs)
    const samples = []
    let left = width,
      right = -1,
      top = height,
      bottom = -1
    for (let j = max(0, round((z - extentZ) * density)); j < min(height, (z + extentZ) * density); j++) {
      for (let i = max(0, round((x - extentX) * density)); i < min(width, (x + extentX) * density); i++) {
        const dx = (i + 0.5) / density - x,
          dz = (j + 0.5) / density - z
        const u = max(0, abs(c * dx + s * dz) - w) / rx
        const v = max(0, abs(c * dz - s * dx) - d) / rs
        const value = round(strength * max(0, bell(u, v) - 0.018))
        if (!value) continue
        samples.push((j * width + i) * 4 + channel, value)
        left = min(left, i)
        right = max(right, i)
        top = min(top, j)
        bottom = max(bottom, j)
      }
    }
    if (samples.length)
      sources.push({ id: o.id, lit: false, samples: new Uint32Array(samples), left, right, top, bottom })
  }
  for (const o of OBJECTS) {
    if (o.y === 0 && max(o.w, o.d) > 0.4) {
      const spread = 0.12 + min(0.38, o.h * 0.22)
      stamp(o, 0, spread, spread, o.kind === 'chair' ? 80 : 184, o.w * 0.39, o.d * 0.39)
    }
    if (o.kind === 'floorlamp') stamp(o, 1, 1.36, 1.36, 224)
    if (o.kind === 'juletre') stamp(o, 1, 1.88, 1.88, 176)
    if (o.kind === 'lantern') stamp(o, 1, 0.72, 0.72, 164)
    if (o.kind === 'television') stamp(o, 2, 1.97, 1.96, 218, 0, 0, 1.23)
    if (o.kind === 'jullys') stamp(o, 3, 0.62, 0.62, 251)
  }
  function update(broken) {
    let left = width,
      right = -1,
      top = height,
      bottom = -1
    for (const source of sources) {
      const lit = !broken[source.id]
      if (lit === source.lit) continue
      left = min(left, source.left)
      right = max(right, source.right)
      top = min(top, source.top)
      bottom = max(bottom, source.bottom)
      source.lit = lit
      const samples = source.samples
      for (let i = 0; i < samples.length; i += 2) {
        const index = samples[i]
        sums[index] += lit ? samples[i + 1] : -samples[i + 1]
        pixels[index] = min(255, sums[index])
      }
    }
    if (right < left) return
    // r188 uploads DataTextures whole. Only touch an initialized RGBA8
    // texture here. Three owns creation, recovery and the WebGL fallback.
    const target = backend?.isWebGPUBackend && backend.get(map)
    if (
      !target ||
      target.version !== map.version ||
      target.texture?.width !== width ||
      target.texture.height !== height ||
      target.texture.format !== 'rgba8unorm'
    ) {
      map.needsUpdate = true
      return
    }
    const start = (top * width + left) * 4
    const end = (bottom * width + right + 1) * 4
    backend.device.queue.writeTexture(
      { texture: target.texture, origin: [left, top] },
      pixels.subarray(start, end),
      { bytesPerRow: width * 4 },
      [right - left + 1, bottom - top + 1],
    )
  }
  return { map, update }
}

export function indirect(ctx) {
  const { scene, tier, mobile } = ctx
  const atlas = bake(mobile || !tier ? 10 : 16)
  const room = roomField(mobile || !tier ? 6 : 10, ctx.renderer.backend)
  ctx.updateRoomLight = room.update
  const p = positionWorld
  const s = p.z.negate().sub(18)
  const x = p.x.abs()
  const margin = 0.055
  const floor = vec2(p.x.add(10).clamp(margin, 20 - margin), s)
  const field = texture(room.map, floor.div(vec2(20, 32)))
  const shade = field.r
    .mul(smoothstep(0.04, 0.73, p.y).oneMinus())
    .mul(0.45)
    .oneMinus()
  const low = smoothstep(1.65, 3.65, p.y).oneMinus()
  const candle = field.a.mul(smoothstep(0.26, 0.68, p.y.sub(1.13).abs()).oneMinus())
  const practical = vec3(1, 0.45, 0.14)
    .mul(field.g.mul(low).mul(0.85).add(candle.mul(1.16)))
    .add(vec3(0.24, 0.41, 0.66).mul(field.b).mul(low))
  const roof = vec2(x.min(10 - margin).add(38), s)
  const wall = vec2(p.y.clamp(margin, 8 - margin).add(p.x.greaterThan(0).select(48, 20)), s)
  const back = vec2(p.y.clamp(margin, 10 - margin).add(28), p.x.add(10))
  const walls = s.greaterThan(30.3).select(back, wall)
  const hall = p.y
    .lessThan(0.035)
    .select(floor, p.y.greaterThan(6.55).and(s.lessThan(30.3)).select(roof, walls))

  // Project moving pieces back to the floor along the light direction.
  // Carry daylight over tabletops but keep their undersides sheltered.
  const shift = p.y.mul(1 / 0.86)
  const projected = vec2(p.x.add(shift).add(10).clamp(0.1, 19.9), s.sub(shift.mul(0.5)))

  // The atlas already contains the mean light from the hearth. Animate
  // only its variation on nearby masonry, boards and rugs. The left and
  // right tongues cast different amounts of bounce as the draft shifts.
  const offset = p.sub(vec3(0, 1.2, -48.65)).mul(vec3(0.25, 0.33, 0.18))
  const weight = smoothstep(0, 1, dot(offset, offset)).oneMinus()
  const pulse = mix(ctx.firelight.x, ctx.firelight.y, smoothstep(-1.5, 1.5, p.x)).sub(1)
  const spillChange = vec3(0.58, 0.2, 0.04).mul(pulse).mul(weight)
  const visited = new Set()
  for (const mesh of scene.children) {
    const m = mesh.material
    if (!m || m.transparent || visited.has(m)) continue
    const moving = mesh.geometry?.hasAttribute('firstPart')
    if (!moving && !/^Hytta · (oak|floor|slate|wool|hardware)$/.test(mesh.name)) continue
    visited.add(m)
    const sample = texture(atlas, (moving ? projected : hall).div(vec2(56, 32)))
    const bounce = sample.rgb.mul(sample.rgb).mul(4)
    const base = m.colorNode || materialColor
    const paint = m.vertexColors ? base.rgb.mul(attribute('color', 'vec3')) : base.rgb
    const ambient = moving ? bounce.mul(normalWorld.y.mul(0.27).add(0.46)) : bounce.add(spillChange).max(0)
    const fill = ambient.add(practical).mul(shade)
    const gain = (moving ? sample.a.mul(0.35).add(0.66) : sample.a).mul(shade)
    m.colorNode = base.mul(vec4(vec3(gain).add(fill.mul(0.57)), 1))
    const spill = paint.mul(fill).mul(0.64)
    m.emissiveNode = m.emissiveNode ? m.emissiveNode.add(spill) : spill
  }
}
