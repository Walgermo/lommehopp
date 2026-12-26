import * as T from 'three/webgpu'
import {
  attribute,
  cameraPosition,
  dot,
  mix,
  normalize,
  positionWorld,
  smoothstep,
  texture,
  vec2,
  vec3,
} from 'three/tsl'
import { SKI_HALF_WIDTH } from './scale.js'
import { START } from './physics.js'
import { DENSITY, STATIONS } from './ski-print.js'
import { rng } from '../../alpine.js'
import { terrainNormalView } from '../../gpu/terrain-normal.js'

// A periodic height field of overlapping clumps, wind scoops and grains.
// Bake the slopes, cavity tint and flake seed together. Hardware mipmaps
// average all four channels as each clump becomes smaller than a pixel.
export function snowCrust() {
  const random = rng(3112)
  const size = 256
  const mask = size - 1
  const height = new Float32Array(size * size)
  const index = (x, y) => (x & mask) + size * (y & mask)
  for (let i = 0; i < height.length; i++) height[i] = 0.31 * (random() - 0.5)
  for (const [count, scale] of [
    [180, 19],
    [1350, 6],
    [5000, 2.4],
  ]) {
    for (let i = 0; i < count; i++) {
      const cx = size * random(),
        cy = size * random()
      const rx = scale * (0.63 + random())
      const ry = rx * (0.33 + 0.67 * random())
      const slope = (random() - 0.5) * 0.52
      const depth = (random() - 0.4) * Math.sqrt(rx)
      for (let x = Math.floor(cx - rx); x <= cx + rx; x++) {
        const dx = (x - cx) / rx
        const center = cy + slope * (x - cx)
        for (let y = Math.floor(center - ry); y <= center + ry; y++) {
          const dy = (y - center) / ry
          const t = 1 - dx * dx - dy * dy
          if (t > 0) height[index(x, y)] += t * t * depth
        }
      }
    }
  }
  const data = new Uint8ClampedArray(height.length * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = index(x, y)
      const dx = height[index(x + 1, y)] - height[index(x - 1, y)]
      const dz = height[index(x, y + 1)] - height[index(x, y - 1)]
      const surroundings =
        height[index(x + 3, y)] + height[index(x - 3, y)] + height[index(x, y + 3)] + height[index(x, y - 3)]
      data[4 * i] = 128 + dx * 129
      data[4 * i + 1] = 128 + dz * 129
      data[4 * i + 2] = 115 + height[i] * 34 + (height[i] - surroundings * 0.25) * 72
      data[4 * i + 3] = random() * 255
    }
  }
  const map = new T.DataTexture(new Uint8Array(data.buffer), size, size)
  map.name = 'Hytta · fokksnø'
  map.wrapS = map.wrapT = T.RepeatWrapping
  map.minFilter = T.LinearMipmapLinearFilter
  map.magFilter = T.LinearFilter
  map.generateMipmaps = true
  map.needsUpdate = true
  return map
}

export function freshPowder(map, compact, track) {
  const material = new T.MeshLambertNodeMaterial({ vertexColors: true })
  const p = positionWorld.xz
  // Break up the tile at each scale. One texel spans 0.82 mm near
  // the ski. Broader, wind-combed ripples read from the high camera.
  const drift = texture(map, p.mul(vec2(0.16, 0.26)))
  const clump = texture(map, p.mul(vec2(0.97, 1.19)).add(drift.b.mul(0.038)))
  const grain = texture(map, p.mul(4.75).add(clump.b.mul(0.022)))
  const gradient = drift.rg
    .sub(0.5)
    .mul(0.23)
    .add(clump.rg.sub(0.5).mul(0.42))
    .add(grain.rg.sub(0.5).mul(0.64))
  // The ski is narrower than a terrain triangle. Resolve its compressed
  // bed and rolled lips per fragment, following the skier's actual heading.
  const station = p.y.negate().sub(START).mul(DENSITY).add(0.5).div(STATIONS)
  const mark = texture(track, vec2(station, 0.5))
  const center = mark.r
    .mul(256)
    .add(mark.g)
    .mul(255 / 8192)
    .sub(4)
  const offset = p.x.sub(center)
  const edge = offset.abs().sub(SKI_HALF_WIDTH).add(clump.b.sub(0.5).mul(0.009))
  const bed = smoothstep(-0.006, 0.005, edge).oneMinus().mul(mark.a)
  const wall = smoothstep(0, 0.01, edge.abs()).oneMinus().mul(mark.a)
  const rim = smoothstep(0, 0.016, edge.sub(0.009).abs()).oneMinus().mul(mark.a)
  const relief = offset.sign().mul(wall.mul(0.49).sub(rim.mul(0.35)))
  const heading = mark.b.mul(2).sub(1)
  const slopes = gradient.mul(bed.mul(0.6).oneMinus()).add(vec2(relief, relief.mul(heading)))
  material.normalNode = terrainNormalView(slopes.x, slopes.y)
  const air = clump.b.mul(0.4).add(grain.b.mul(0.32)).add(drift.b.mul(0.28))
  const powder = mix(vec3(0.52, 0.66, 0.87), vec3(1.23, 1.17, 1.12), smoothstep(0.18, 0.9, air))
  const packed = mix(vec3(1), vec3(0.73, 0.765, 0.83), bed)
  material.colorNode = powder.mul(packed).mul(rim.mul(0.85).sub(wall.mul(0.15)).add(1))
  const view = normalize(cameraPosition.sub(positionWorld))
  const facets = grain.a.mul(0.69).add(clump.a.mul(0.31))
  const flash = dot(view, vec3(14, 28, 9))
    .add(facets.mul(29))
    .sin()
  const crystals = smoothstep(0.77, 0.94, facets).mul(smoothstep(0.29, 1, flash))
  material.emissiveNode = vec3(1.23, 1.32, 1.54)
    .mul(crystals)
    .mul(bed.mul(0.68).oneMinus())
    .mul(compact ? 1 : 1.6)
    .add(attribute('spill', 'float').mul(vec3(0.58, 0.23, 0.066)))
  return material
}
