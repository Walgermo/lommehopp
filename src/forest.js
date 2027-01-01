import { t as tr } from './i18n.js'
import { finishBeam, reinforceCorners } from './finish-beam.js'
import { rockSnow } from './rock-snow.js'
import { PATCH } from './wild.js'
import { flutter, windDirection, GUST_RATE, GUST_SPACING } from './cloth.js'
import { detailEnabled } from './gpu/detail-policy.js'
import { undergrowth } from './undergrowth.js'
import * as meadow from './physics.js'
import * as T from 'three/webgpu'
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import {
  cameraViewMatrix,
  Fn,
  If,
  Loop,
  float,
  int,
  vec2,
  vec3,
  vec4,
  varying,
  positionLocal,
  property,
  positionWorld,
  normalMap,
  normalWorldGeometry,
  negateOnBackSide,
  transformNormal,
  transformNormalToView,
  normalWorld,
  attribute,
  uv,
  mix,
  abs,
  fract,
  normalize,
  smoothstep,
  max,
  min,
  dot,
  length,
  texture as sampleMap,
  buffer,
  referenceAttribute,
  positionGeometry,
  positionView,
  screenCoordinate,
  materialColor,
  uniform,
  bool,
  select,
  sin as tslSin,
  cos as tslCos,
} from 'three/tsl'
import { rng } from './alpine.js'
import { height, LENGTH, gate } from './physics.js'
import { valueNoise, fb, fb3 } from './gpu/noise.js'
import { calderaMap } from './gpu/caldera.js'
import { snowClumps, snowSideGrain } from './gpu/snow-surface.js'
import { cutout } from './gpu/cutout.js'
import { FoliageLightingModel, useLightingModel } from './gpu/surface-lighting.js'
import {
  finishGateLayout,
  MODEL_TREE_FAR,
  MODEL_TREE_NEAR,
  modelTreeHeight,
  pineCanopyHeight,
  pineTrunkWidth,
} from './diorama-scale.js'
const { sin, cos } = Math
const random = rng(945)
const vertexMat = new T.MeshLambertNodeMaterial({
  vertexColors: true,
  side: T.DoubleSide,
})
const navy = 0x152c45,
  red = 0xef2419
// Adapted from glsl-studies' 03_snow_sliding_off_a_pine_bough (MIT).
// Bake the shoot silhouettes and merged snow fields once. Only the bending,
// lighting and snow tint run on the GPU, even on the distant forest.
let atlas, reliefAtlas
function branches(mobile) {
  if (atlas && (mobile || reliefAtlas)) return atlas
  const random = rng(74)
  const n = 320
  // Reuse the cap height field for a tangent-space relief map. Needles
  // and transparent texels keep a flat normal, including the mip gutters.
  const relief = mobile ? null : new Uint8Array(4 * n * n * 4)
  for (let i = 0; relief && i < relief.length; i += 4) {
    relief[i] = relief[i + 1] = 128
    relief[i + 2] = relief[i + 3] = 255
  }
  atlas = texture(
    n * 2,
    n * 2,
    (c) => {
      for (let index = 0; index < 4; index++) {
        const ox = (index % 2) * n,
          oy = Math.floor(index / 2) * n
        c.save()
        c.translate(ox, oy)
        c.beginPath()
        c.rect(5, 4, n - 10, n - 8)
        c.clip()
        const field = new Float32Array(n * n)
        const load = [0.97, 0.56, 1.12, 0.86][index]
        // Positive height is above the needles. Small overlapping lobes settle
        // into a single rounded cap, with narrower ridges over the new shoots.
        function cap(x, y, w, h, weight) {
          const x0 = Math.max(4, Math.floor(x - w)),
            x1 = Math.min(n - 4, x + w)
          const y0 = Math.max(4, Math.floor(y - h)),
            y1 = Math.min(n - 4, y + h)
          for (let j = y0; j < y1; j++) {
            const row = 1 - ((j - y) / h) ** 2
            for (let i = x0; i < x1; i++) {
              const d = row - ((i - x) / w) ** 2
              if (d <= 0) continue
              const k = j * n + i
              const z = weight * d
              const blend = Math.max(0, 0.4 - Math.abs(z - field[k]))
              field[k] = Math.max(field[k], z) + blend * blend * 0.625
            }
          }
        }
        function shoot(x, y, a, len, size) {
          const tx = sin(a),
            ty = cos(a)
          c.lineCap = 'round'
          c.strokeStyle = '#17332f'
          c.lineWidth = 6 * size
          c.beginPath()
          c.moveTo(x, y)
          c.lineTo(x + len * tx, y + len * ty)
          c.stroke()
          // Bottle-brush needles: at 1:12 a model maker's bristle is several
          // times thicker than a spruce needle, with fewer of them per shoot.
          for (let j = 0; j < len * 0.46; j++) {
            const t = j / (len * 0.46)
            const side = j % 2 ? 1 : -1
            const u = x + len * tx * t,
              v = y + len * ty * t
            const theta = a + side * (0.33 + random() * 1.13) * (1 - 0.58 * t)
            const reach = size * (12 + 17 * random())
            const w = size * (2.1 + 3 * random())
            c.beginPath()
            c.moveTo(u - ty * w, v + tx * w)
            c.lineTo(u + reach * sin(theta), v + reach * cos(theta))
            c.lineTo(u + ty * w, v - tx * w)
            c.fillStyle = ['#1a4a3b', '#2a4b36', '#0e362f', '#3b6146', '#255546'][Math.floor(random() * 5)]
            c.fill()
          }
        }
        shoot(160, 6, 0, 278, 1)
        for (let j = 0; j < 22; j++) {
          const side = j % 2 ? 1 : -1
          const t = (j + random() * 0.6) / 22
          const x = 160 + 7 * sin(13 * t + index),
            y = 6 + 247 * t
          const a = side * (0.78 + random() * 0.58 - 0.46 * t)
          const len = (125 + random() * 27) * (1 - 0.71 * t)
          const dx = sin(a) * len,
            dy = cos(a) * len
          shoot(x, y, a, len, 0.88)
          for (let m = 1; m < 7; m++) {
            const q = m / 8
            shoot(x + dx * q, y + dy * q, a + (m % 2 ? -0.73 : 0.6) * side, 16 + 28 * random(), 0.66)
          }
          const r = (1 - 0.45 * t) * load
          cap(x, y + 18, r * 44, r * 46, 1.3)
          if (random() > 0.26) {
            const end = 0.39 + 0.52 * random()
            for (let k = 0; k < 6; k++) {
              const u = k / 6
              const size = r * (1 - 0.38 * u)
              cap(
                x + dx * u * end,
                y + dy * u * end + 10,
                size * (25 + 12 * random()),
                size * (26 + 15 * random()),
                0.7 + 0.46 * random(),
              )
            }
          }
        }
        c.restore()
        const pixels = c.getImageData(ox, oy, n, n),
          data = pixels.data
        for (let y = 3; y < n - 3; y++)
          for (let x = 3; x < n - 3; x++) {
            const i = y * n + x,
              h = field[i]
            if (h === 0) continue
            const grit = random() - 0.5
            const mass = h + 0.045 * sin(x * 0.29 + y * 0.18) + 0.08 * grit
            const k = i * 4
            if (mass < 0.18) {
              for (let channel = 0; channel < 3; channel++) data[k + channel] *= 0.68
              continue
            }
            const dx = (field[i - 1] - field[i + 1]) * 11
            const dy = (field[i - n] - field[i + n]) * 11
            if (relief) {
              const texel = ((oy + y) * n * 2 + ox + x) * 4
              const scale = 127 / Math.sqrt(1 + dx * dx + dy * dy)
              relief[texel] = 128 + dx * scale
              relief[texel + 1] = 128 - dy * scale
              relief[texel + 2] = 128 + scale
            }
            const slope = (0.42 + dx * 0.35 - dy * 0.71) / Math.sqrt(0.36 + dx * dx + dy * dy)
            const light = Math.max(
              0,
              Math.min(1, 0.41 + 0.29 * slope + 0.36 * Math.min(1, mass) + 0.11 * grit),
            )
            data[k] = 102 + 151 * light
            data[k + 1] = 137 + 116 * light
            data[k + 2] = 174 + 81 * light
            data[k + 3] = 255
          }
        c.putImageData(pixels, ox, oy)
      }
    },
    true,
  )
  atlas.anisotropy = 2
  if (relief) {
    reliefAtlas = new T.DataTexture(relief, n * 2, n * 2)
    reliefAtlas.flipY = true
    reliefAtlas.generateMipmaps = true
    reliefAtlas.minFilter = T.LinearMipmapLinearFilter
    reliefAtlas.magFilter = T.LinearFilter
    reliefAtlas.needsUpdate = true
  }
  return atlas
}
// Interleaved gradient noise for a stable, opaque cutout in the rider sightline.
// Only the view should fade. Sunlight still sees the complete caster.
export function keepSightline(material, visibility) {
  const dither = fract(fract(dot(screenCoordinate.xy, vec2(0.06711, 0.00584))).mul(52.982))
  const visible = visibility.greaterThanEqual(dither)
  material.maskNode = material.maskNode ? material.maskNode.and(visible) : visible
  material.maskShadowNode = bool(true)
}

// Rest-anchored spring response from wind.glsl. The instance transform has
// already run in positionNode, so apply the final deflection in scene units.
function spring(phase, harmonic) {
  const ratio = harmonic / 3.35
  const elastic = 1 - ratio * ratio
  const loss = 0.48 * ratio
  const a = phase.mul(harmonic)
  return tslCos(a)
    .mul(elastic)
    .add(tslSin(a).mul(loss))
    .div(elastic * elastic + loss * loss)
}

function bough(clearance, time, mobile, wind) {
  const direction = windDirection(wind)
  const flow = vec2(direction.x, direction.z)
  const mat = new T.MeshLambertNodeMaterial({
    map: branches(mobile),
    normalMap: mobile ? null : reliefAtlas,
    normalScale: new T.Vector2(0.47, 0.47),
    alphaTest: 0.34,
    side: T.DoubleSide,
    vertexColors: true,
  })
  // Coverage edges in multisampled lens targets, the classic test elsewhere.
  cutout(mat)
  // Two-sided needles: back-lit boughs transmit a little of the sun.
  useLightingModel(mat, function foliageLight() {
    return new FoliageLightingModel({ transmission: 0.22 })
  })
  const tint = varying(float(), 'pineTint')
  mat.positionNode = Fn(() => {
    const matrix = referenceAttribute('instanceMatrix', 'mat4')
    const base = matrix.mul(vec4(0, 0, 0, 1)).xyz
    const height = length(matrix.mul(vec4(0, 1, 0, 0)).xyz)
    const breadth = length(matrix.mul(vec4(1, 0, 0, 0)).xyz)
    const center = attribute('shootCenter', 'vec3')
    const flex = attribute('shootFlex', 'vec2')
    const crown = center.y.clamp(0, 1)
    const variety = dot(base.xz, vec2(0.81, 0.34))
    const branch = variety.add(dot(center, vec3(14, 25, 6)))
    const side = normalize(matrix.mul(vec4(center.x, 0, center.z, 0)).xz)
    const windward = dot(side, flow).negate()
    const broad = float(1).add(tslCos(branch).mul(0.15)).add(tslSin(variety).mul(0.085))
    const scale = broad.mul(
      float(1)
        .add(smoothstep(1.35, 2.2, height.div(breadth)).mul(0.24))
        .sub(windward.mul(0.105)),
    )
    tint.assign(float(0.95).add(tslSin(variety).mul(0.09)).add(tslCos(branch).mul(0.09)))

    const phase = time
      .mul(GUST_RATE)
      .sub(dot(base.xz, flow).mul(GUST_SPACING))
      .sub(flex.x.mul(0.21))
      .sub(crown.mul(0.28))
    const gust = float(35)
      .sub(spring(phase, 1).mul(56))
      .add(spring(phase, 2).mul(28))
      .sub(spring(phase, 3).mul(8))
      .add(spring(phase, 4))
      .div(128)
      .mul(
        tslSin(time.mul(0.32).add(variety.mul(0.13)))
          .mul(0.24)
          .add(0.69),
      )
    const load = gust.add(0.12)
    const ripple = tslSin(time.mul(3.1).add(branch).sub(flex.x.mul(1.2))).mul(gust.mul(0.12).add(0.1))
    const tip = min(0.28, length(center.xz).mul(breadth).mul(0.075)).mul(flex.x).mul(flex.x).mul(flex.y)
    const sway = min(height.mul(0.002), 0.145)
      .mul(crown)
      .mul(crown)
      .mul(gust)
      .add(tip.mul(load.add(ripple)))
    const xz = base.xz.add(positionLocal.xz.sub(base.xz).mul(scale)).add(flow.mul(sway))
    const y = positionLocal.y
      .add(height.mul(0.015).mul(tslSin(branch)).mul(flex.x))
      .add(tip.mul(load.mul(windward).add(gust.mul(0.26)).add(ripple.mul(0.3))))
    return vec3(xz.x, y, xz.y)
  })()
  // WebGPURenderer builds its shadow pass from the live material.
  mat.castShadowPositionNode = mat.positionNode
  const d = positionView.z.negate()
  const corridor = select(clearance.greaterThan(0), clearance.add(0.52), float(5.8))
  const centre = length(positionView.xy.mul(vec2(0.94, 1.05)))
  keepSightline(
    mat,
    max(
      smoothstep(d.mul(0.1).add(0.14), d.mul(0.29).add(0.38), centre),
      smoothstep(corridor.sub(0.85), corridor.add(0.8), d),
    ),
  )
  mat.colorNode = Fn(() => {
    const shade = tint.toVar()
    If(materialColor.b.greaterThan(0.19), () => {
      shade.mulAssign(smoothstep(0.1, 0.74, abs(normalWorldGeometry.y)).mul(0.24).add(0.79))
      If(d.lessThan(14), () => {
        const grain = valueNoise(uv().mul(401))
        const frost = grain
          .sub(0.5)
          .mul(0.16)
          .add(smoothstep(0.84, 0.98, grain).mul(0.14))
        shade.mulAssign(float(1).add(frost.mul(float(1).sub(smoothstep(3, 14, d)))))
      })
    })
    return vec4(materialColor.rgb.mul(shade), materialColor.a)
  })()
  const depth = new T.MeshDepthMaterial({
    depthPacking: T.RGBADepthPacking,
    map: mat.map,
    alphaTest: mat.alphaTest,
    side: T.DoubleSide,
  })
  return { leaves: mat, depth }
}
function fir(far, mobile = false, jump = false) {
  const pts = [],
    uv = [],
    idx = [],
    colors = [],
    branch = [],
    flex = []
  const random = rng(far ? 824 : 121)
  const count = far ? (mobile ? (jump ? 18 : 14) : 24) : mobile ? (jump ? 30 : 36) : 76
  const g = new T.BufferGeometry()
  for (let i = 0; i < count; i++) {
    const u = i / count
    const a = 2.39996 * i + 0.67 * random(),
      n = far ? 1 : 2
    const radius = (1 - 0.86 * u) * (0.206 + 0.099 * random())
    // Slight whorls and sharp sky gaps like glsl-studies spruce fan impostors.
    const tier = Math.floor(i / 5)
    const base = 0.198 + 0.805 * (far ? u : (tier * 5 + 0.57 * (i % 5) + random() * 0.68) / count)
    const sag = (0.079 + 0.045 * random()) * (1 - 0.76 * u) + 0.012
    const spread = far ? 0.98 : (mobile ? 0.65 : 0.49) + 0.18 * random()
    const tile = Math.floor(random() * 4)
    const load = [1, 0.9, 1.13, 0.96][tile]
    const curve = (random() - 0.5) * radius * 0.32
    const roll = (random() - 0.5) * 0.34
    const occlusion = 0.7 + 0.29 * random()
    const columns = far || mobile || i % 3 !== 0 ? 1 : 2,
      stride = 2 * columns + 1
    for (let j = 0; j <= n; j++)
      for (let col = -columns; col <= columns; col++) {
        const k = col / columns,
          t = j / n
        const dx = k * radius * spread * (0.43 + 0.72 * t) + curve * t * t
        // Short, staggered side shoots around a longer central leader.
        const tine =
          !far && !mobile && detailEnabled('silhouette') && j === n
            ? 0.08 * (1 - 2 * Math.abs(k)) + 0.052 * sin(i * 17 + col * 9)
            : 0
        const r = radius * (t + tine)
        const drape = radius * (0.21 + 0.074 * sin(i * 6.8))
        const cushion = 0.095 * radius * (1 - k * k) * sin(t * 3.14)
        // Loaded boughs hang lower, with the last shoots growing back
        // toward the sky. The central ridge catches light under a low sun.
        const curl = radius * (0.088 + 0.035 * sin(i) + tine * 0.69) * t * t * t
        const y =
          base +
          cushion +
          curl -
          sag * t * (0.7 + 0.3 * t) * load -
          Math.abs(k) ** 1.5 * drape * (0.36 + 0.77 * t) +
          dx * roll
        flex.push(t, [0.78, 1, 0.52, 0.92][tile])
        const q = pts.length / 3
        pts.push(cos(a) * r - sin(a) * dx, y, sin(a) * r + cos(a) * dx)
        branch.push(cos(a) * radius * 0.64, base - sag * 0.63, sin(a) * radius * 0.64)
        uv.push(((k + 1) / 2 + (tile % 2)) / 2, 1 - (t + Math.floor(tile / 2)) / 2)
        const light = occlusion * (0.31 + 0.8 * t + 0.21 * u + 0.18 * (1 - k * k))
        colors.push(light * 0.93, light, light * 1.04)
        if (j > 0 && col > -columns) idx.push(q - stride - 1, q - 1, q, q - stride - 1, q, q - stride)
      }
  }
  g.setAttribute('position', new T.Float32BufferAttribute(pts, 3))
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  g.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  g.setAttribute('shootFlex', new T.Float32BufferAttribute(flex, 2))
  g.setAttribute('shootCenter', new T.Float32BufferAttribute(branch, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}
// Static scenes can share the snowy shoots without the course wind,
// sightline shader or the streamed forest's rock and terrain materials.
export function spruceCrown(mobile) {
  const map = branches(mobile)
  return {
    geometry: fir(false, mobile),
    map,
    normalMap: mobile ? null : reliefAtlas,
  }
}
function rock(mobile) {
  let g = new T.IcosahedronGeometry(1, mobile ? 4 : 5)
  const a = g.attributes.position
  g.setAttribute('capDir', a.clone())
  for (let i = 0; i < a.count; i++) {
    const x = a.getX(i),
      y = a.getY(i),
      z = a.getZ(i)
    // Keep the snow crown close to the collision ellipsoid.
    const cap = meadow.clamp((y - 0.16) * 1.9)
    const rough = (sin(x * 7 + z * 4 + y) * 0.155 + 0.082 * cos(z * 9 + y * 13)) * (1 - 0.9 * cap)
    a.setXYZ(i, x * (1 + rough), Math.min(0.92, y * (0.92 + rough) + 0.055 * x * (1 - cap)), z * (1 + rough))
  }
  // Weld non-indexed icosahedron verts so Phong gets averaged normals, not flat faces.
  // Preserve capDir across the weld (mergeVertices keeps attrs, but rebuild if dropped).
  g = mergeVertices(g, 1e-4)
  if (!g.getAttribute('capDir')) {
    const p = g.attributes.position
    const dir = new Float32Array(p.count * 3)
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i),
        y = p.getY(i),
        z = p.getZ(i)
      const len = Math.hypot(x, y, z) || 1
      dir[i * 3] = x / len
      dir[i * 3 + 1] = y / len
      dir[i * 3 + 2] = z / len
    }
    g.setAttribute('capDir', new T.Float32BufferAttribute(dir, 3))
  }
  g.computeVertexNormals()
  return g
}
// Shared by the solo terrain streamer and the fixed multiplayer course.
// One set of materials per world, including the matching shadow passes.
export function forestKit(mobile, terrain, caps = rockSnow(terrain), wind) {
  const clearance = uniform(0)
  const time = uniform(0)
  const alpine = terrain.endless && terrain.treeline === Infinity
  const { leaves, depth } = alpine ? {} : bough(clearance, time, mobile, wind)
  const wood = new T.MeshLambertNodeMaterial()
  const distance = positionView.z.negate()
  const trunkRadius = distance.mul(0.14).add(0.48)
  keepSightline(
    wood,
    max(
      smoothstep(clearance.sub(0.3), clearance, distance),
      smoothstep(trunkRadius.sub(0.12), trunkRadius, length(positionView.xy)),
    ),
  )
  const barkUv = varying(vec2(), 'barkUv')
  const footRadius = varying(length(positionGeometry.xz), 'treeFoot')
  wood.positionNode = Fn(() => {
    const height = length(referenceAttribute('instanceMatrix', 'mat4').mul(vec4(0, 1, 0, 0)).xyz)
    barkUv.assign(vec2(uv().x, positionGeometry.y.mul(select(height.greaterThan(36), float(3.6), float(1)))))
    return positionLocal
  })()
  wood.colorNode = Fn(() => {
    const flakes = valueNoise(barkUv.mul(vec2(13, 62)))
    const grain = vec2(barkUv.x.mul(44).add(float(1.13).mul(flakes)), barkUv.y.mul(19).add(float(1.26).mul(flakes)))
    const grooves = float(0.75).mul(valueNoise(grain)).add(float(0.25).mul(valueNoise(grain.mul(3))))
    const bark = mix(vec3(0.027, 0.019, 0.017), vec3(0.21, 0.117, 0.064), grooves.mul(grooves).add(float(0.26).mul(flakes)))
    const coating = float(1).sub(smoothstep(0, 0.026, barkUv.y.sub(float(0.018).mul(flakes))))
    const snowy = mix(bark, vec3(0.69, 0.81, 0.95), coating.mul(0.86))
    // The turned beech foot, with growth rings and a little frost.
    const rings = tslSin(footRadius.mul(1100).add(flakes.mul(2.4))).mul(0.12).add(0.94)
    const beech = vec3(0.45, 0.27, 0.13).mul(rings).mul(grooves.mul(0.3).add(0.8))
    const frost = smoothstep(0.35, 0.8, flakes).mul(0.22)
    return mix(snowy, mix(beech, vec3(0.74, 0.84, 0.95), frost), smoothstep(0.044, 0.049, footRadius))
  })()
  const trunk = new T.LatheGeometry(
    [
      // Model trees stand on a turned wooden foot, half sunk in the snow.
      new T.Vector2(0.07, -0.064),
      new T.Vector2(0.071, 0.009),
      new T.Vector2(0.066, 0.0135),
      new T.Vector2(0.044, 0.0145),
      new T.Vector2(0.04, 0.02),
      new T.Vector2(0.029, 0.089),
      new T.Vector2(0.009, 0.93),
    ],
    mobile ? 9 : 14,
  )
  const distantTrunk = new T.CylinderGeometry(0.01, 0.029, 0.98, 5, 1, true).translate(0, 0.425, 0)
  return { clearance, time, leaves, depth, wood, trunk, distantTrunk, fir, ...graniteKit(caps) }
}

export function graniteKit(caps) {
  const granite = new T.MeshPhongNodeMaterial({ side: T.DoubleSide })
  const map = new T.DataTexture(caps.pixels, caps.N, caps.N * caps.slots, T.RGFormat)
  map.magFilter = map.minFilter = T.LinearFilter
  map.needsUpdate = true
  // Hit scrape lives in this atlas: R = cut into the cap, G = loose rim.
  // WebGPU NodeMaterials dropped the old capMap sample, so rocks kept a
  // full snow crown after a crash even though rockSnow.strike still wrote pixels.
  const capMap = sampleMap(map)
  const capCentres = buffer(caps.centres, 'vec4', caps.slots)
  const capDir = attribute('capDir', 'vec3')
  const instanceMatrix = referenceAttribute('instanceMatrix', 'mat4')
  const capCut = varying(vec2(), 'graniteCapCut')
  // Mineral albedo + photoreal snow crowns. Coat follows world-up (normalWorld.y) so
  // randomly rotated boulders keep snow on tops — local.y left side faces bare
  // (Mac user regression: snødekke missing on all rocks).
  const localPos = varying(vec3(), 'graniteLocal')
  const displaceCap = Fn(() => {
    const pos = positionLocal.toVar()
    localPos.assign(pos)
    const cut = vec2(0, 0).toVar()
    If(capDir.y.greaterThan(0.05), () => {
      const origin = instanceMatrix.mul(vec4(0, 0, 0, 1)).xz
      const axisX = length(instanceMatrix.mul(vec4(1, 0, 0, 0)).xyz)
      const axisY = instanceMatrix.mul(vec4(0, 1, 0, 0)).y
      Loop({ start: int(0), end: int(caps.slots), type: 'int', condition: '<' }, ({ i }) => {
        const slot = capCentres.element(i)
        const delta = origin.sub(slot.xy)
        If(slot.w.greaterThan(0.5).and(dot(delta, delta).lessThan(0.000001)), () => {
          const xz = instanceMatrix.mul(vec4(capDir, 0)).xz.div(axisX)
          const uvCap = vec2(0.5, 0.5).add(xz.mul(0.5).div(capDir.y.add(1)))
          const atlas = vec2(uvCap.x, uvCap.y.add(slot.z).div(caps.slots))
          const snow = capMap.sample(atlas).rg
          cut.assign(snow)
          const depth = min(float(0.16), float(0.16).div(max(axisY, 0.001))).mul(
            smoothstep(0.22, 0.57, capDir.y),
          )
          // Instancing already scaled local Y, so restore the world-space scrape.
          pos.y.addAssign(snow.g.mul(0.22).sub(snow.r).mul(depth).mul(axisY))
        })
      })
    })
    capCut.assign(cut)
    return pos
  })()
  granite.positionNode = displaceCap
  // One wrapped turn around the icosahedron must span whole tiles. Vary
  // the starting seam by instance, independent of the camera and snow cut.
  const shift = varying(fract(instanceMatrix.mul(vec4(0, 0, 0, 1)).xz.mul(0.31)))
  const basalt = sampleMap(calderaMap('basalt'), uv().mul(vec2(3, 1.5)).add(shift))
  // The hit mask is interpolated from the same vertices as the displaced
  // crown. A broken fringe follows the veins, while intact snow stays matte.
  const wet = property('float', 'wetGranite')
  // Built inside Fn: modes without rocks never load the snow tile.
  const crownGrain = Fn(() => {
    const steep = smoothstep(0.88, 0.7, normalWorldGeometry.y)
    const top = snowClumps(positionWorld.xz)
    return mix(
      vec4(top.x, 0, top.y, top.z.sub(0.82).mul(0.9).add(1)),
      snowSideGrain(positionWorld, normalWorldGeometry, steep),
      steep,
    )
  })().toVar()
  granite.colorNode = Fn(() => {
    const local = localPos
    const mineralOffset = positionWorld.xz.mul(0.79)
    const chart = vec2(local.x.add(local.z.mul(0.54)), local.y.add(local.z.mul(0.22)).sub(local.x.mul(0.18)))
      .mul(6)
      .add(mineralOffset)
    const fold = fb3(chart.mul(0.78))
    const band = chart.mul(vec2(0.72, 2.1)).add(vec2(0.38, 1.18).mul(fold))
    const veins = fb(band)
    const grain = basalt.a
    const seam = abs(fract(band.y.mul(0.49).add(veins.mul(0.32)).add(grain.mul(0.1))).sub(0.5))
    const quartz = float(1).sub(smoothstep(0.004, 0.049, seam)).mul(smoothstep(0.32, 0.71, fold))
    let cliff = mix(vec3(0.023, 0.029, 0.038), vec3(0.23, 0.216, 0.2), veins.mul(veins).add(grain.mul(0.22)))
    cliff = cliff.mul(grain.sub(0.5).mul(1.08).add(1)).add(vec3(0.16, 0.172, 0.185).mul(quartz))
    // Generous upward coat — default quality, no opt-in.
    // Mostly the shape of the rock: the grain only frays the edge of the coat.
    const up = smoothstep(float(-0.02), float(0.42), mix(normalWorldGeometry.y, normalWorld.y, 0.22))
    const fleck = float(0.35).mul(fold.sub(0.5)).add(float(0.18).mul(veins.sub(0.5))).add(float(0.1).mul(grain.sub(0.5)))
    let coat = smoothstep(float(0.08), float(0.72), up.add(fleck.mul(0.22)))
    const scrape = smoothstep(0.52, 0.82, capCut.x.add(veins.sub(0.48).mul(0.82)))
    wet.assign(smoothstep(0.32, 0.73, capCut.x).mul(scrape))
    coat = coat.mul(float(1).sub(scrape))
    cliff = cliff.mul(float(0.72).add(float(0.28).mul(float(1).sub(coat))))
    cliff = cliff.mul(float(1).sub(scrape.mul(0.28)))
    let snow = mix(vec3(0.62, 0.76, 0.9), vec3(0.94, 0.97, 1), smoothstep(0.15, 0.85, coat))
    snow = snow.mul(float(1).add(float(0.1).mul(grain.sub(0.5))).add(float(0.07).mul(fold.sub(0.5))).add(capCut.y.mul(0.12))).mul(crownGrain.w)
    snow = mix(snow, vec3(0.39, 0.59, 0.79), capCut.x)
    return mix(cliff, snow, coat)
  })()
  // capDir is an extra geometry attribute, so apply the same inverse-transpose
  // as the mesh normals for each rotated, non-uniformly scaled rock.
  const capView = varying(transformNormalToView(transformNormal(capDir, instanceMatrix)), 'graniteCapView')
  granite.normalNode = Fn(() => {
    const coat = smoothstep(float(-0.02), float(0.42), normalWorldGeometry.y)
    const face = normalMap(vec3(basalt.rg, 1), vec2(0.66))
    // The same grain as the ground, or the crown looks like polished plaster.
    // Rotate it by hand: transformNormalByViewMatrix would stretch it to length 1.
    const grain = cameraViewMatrix.mul(vec4(crownGrain.xyz.mul(0.8), 0)).xyz
    const crown = negateOnBackSide(normalize(normalize(capView).sub(grain)))
    return normalize(mix(face, crown, max(coat.mul(0.95), float(0.4))))
  })()
  granite.shininessNode = mix(mix(float(32), float(10), basalt.b), float(68), wet)
  granite.specularNode = mix(vec3(0.007), vec3(0.035, 0.039, 0.044), wet)

  const rockDepth = new T.MeshLambertNodeMaterial()
  rockDepth.positionNode = displaceCap

  granite.addEventListener('dispose', () => map.dispose())
  return { granite, rockDepth, map, rock }
}

export function scenery(scene, mobile, terrain = meadow, caps = rockSnow(terrain), lighting, clearBranches = false) {
  const { height, center, width, obstacles } = terrain
  const list = [],
    far = [],
    rocks = []
  const add = (arr, x, s, w, h, rot = random() * 6, y = height(x, s), d = w) =>
    arr.push([x, y, -s, w, h, d, rot])
  if (!terrain.endless)
    for (const [x, s, k, r, h] of obstacles)
      if (k === 'pine') {
        // Trunk width matches the collision radius. Canopy stays ≥ `h` so the
        // crown collider remains inside foliage, but reads as a model tree
        // beside the ~12 cm toy (see diorama-scale.js) instead of a 2–3 m spruce.
        const full = s % 3 !== 0
        add(list, x, s, full ? pineTrunkWidth(r) : h, full ? pineCanopyHeight(h) : h)
      } else add(rocks, x, s, r, h, 0, height(x, s) - 0.16)
  const pisteTrees = list.length
  if (!terrain.endless)
    for (const sign of [-1, 1]) {
      // Fewer, stouter trees: gaps between them show the set they stand on.
      for (let i = 0; i < 78; i++) {
        const s = terrain.free
            ? terrain.treeline + random() * (terrain.LENGTH + 46 - terrain.treeline)
            : random() * 478 - 8,
          x = center(s) + sign * (width(s) + 2 + random() * 11)
        if (i % 7 === 0) {
          const boulder = 0.55 + random() * 0.85
          add(rocks, x, s, boulder, boulder * 0.78)
        } else {
          const stature = modelTreeHeight(random, MODEL_TREE_NEAR)
          const stout = i % 3 === 1
          add(list, x, s, stature * (stout ? 0.44 : 0.36), stature)
        }
      }
      for (let i = 0; i < 204; i++) {
        const s = terrain.free
            ? terrain.treeline + random() * (terrain.LENGTH + 46 - terrain.treeline)
            : random() * 480 - 5
        const stature = modelTreeHeight(random, MODEL_TREE_FAR)
        add(far, center(s) + sign * (width(s) + 12 + random() * 61), s, stature * 0.38, stature)
      }
    }
  // Framing trunks at model-tree height; leave the skyline open.
  for (const [x, s, h] of terrain.free
    ? []
    : terrain.jump
      ? [
          [-11, 6, 7.4],
          [14, 11, 8.1],
          [-18, 34, 6.8],
          [18, 62, 7.2],
          [-12, 94, 7.9],
        ]
      : [
          [-13, 8, 7.6],
          [15, 16, 8.4],
          [-19, 63, 7.1],
          [18, 165, 8.0],
          [-18, 197, 7.3],
        ]) {
    if (terrain.jump || Math.abs(x - center(s)) > width(s) + 1) add(list, x, s, h * 0.32, h)
  }
  const data = [],
    tmp = new T.Object3D()
  const { clearance, time, leaves, depth, wood, trunk, distantTrunk, granite, rockDepth, map } =
    forestKit(mobile, terrain, caps)
  lighting?.apply(granite, 0.58, granite.colorNode)
  lighting?.apply(wood, 0.45, wood.colorNode)
  function batch(
    arr,
    geo,
    mat,
    shadow = true,
    lo = 0,
    hi = terrain.free ? Math.ceil((terrain.LENGTH + 70) / 44) : 12,
  ) {
    if (terrain.endless) return
    // These instances are fixed in scene space. A strip's single bounding
    // sphere also covers the empty space between both sides of the piste.
    // Test its members against each camera, including every sun cascade.
    if (shadow) geo.computeBoundingBox()
    const envelope = geo.boundingBox?.clone()
    if (mat === leaves && shadow) {
      // In bough(), scale ≤ (1 + .15 + .085) × (1 + .24 + .105).
      const stretch = new T.Vector3(1.7, 1, 1.7)
      envelope.min.multiply(stretch)
      envelope.max.multiply(stretch)
    }
    for (let i = lo; i < hi; i++) {
      const items = arr.filter((v) => Math.floor((-v[2] + 10) / 44) === i)
      if (!items.length) continue
      const mesh = new T.InstancedMesh(geo, mat, items.length)
      const bounds = []
      items.forEach(([x, y, z, w, h, d, a], j) => {
        tmp.position.set(x, y, z)
        tmp.rotation.y = a
        tmp.scale.set(w, h, d)
        tmp.updateMatrix()
        mesh.setMatrixAt(j, tmp.matrix)
        if (shadow) {
          // Add world-space wind travel and the snow-cap scrape after scaling.
          const padding = mat === leaves ? 0.6 + 0.015 * h : geo.attributes.capDir ? 0.17 : 0.01
          bounds.push(envelope.clone().applyMatrix4(tmp.matrix).expandByScalar(padding))
        }
      })
      if (shadow) {
        mesh.intersectsFrustum = (frustum) => {
          for (const box of bounds) if (frustum.intersectsBox(box)) return true
          return false
        }
      }
      if (mat === leaves && shadow) mesh.customDepthMaterial = depth
      if (geo.attributes.capDir) mesh.customDepthMaterial = rockDepth
      mesh.castShadow = shadow
      mesh.receiveShadow = shadow
      scene.add(mesh)
      data.push([i * 44 + 12, mesh])
    }
  }
  if (!terrain.endless) {
    // Lift only the lower boughs on the piste. Keep each collision
    // trunk, its wooden foot and the treetop at their original positions.
    const crowns = clearBranches ? list.slice() : list
    if (clearBranches) {
      for (let i = 0; i < pisteTrees; i++) {
        const [x, y, z, w, h, d, a] = list[i]
        const lift = Math.min(2.05, h * 0.32)
        crowns[i] = [x, y + lift, z, w * 0.86, h - lift, d * 0.86, a]
      }
    }
    batch(crowns, fir(false, mobile, terrain.jump), leaves)
    batch(list, trunk, wood)
    batch(far, fir(true, mobile), leaves, false)
    batch(far, distantTrunk, wood, false)
  }
  if (!terrain.endless) batch(rocks, rock(mobile), granite)
  if (terrain.endless) {
    // Share materials and geometry across streamed patches. Per-instance
    // transforms are replaced only when a new 21-unit cell comes into view.
    function pool(geo, mat, capacity) {
      const mesh = new T.InstancedMesh(geo, mat, capacity)
      mesh.castShadow = mesh.receiveShadow = true
      mesh.frustumCulled = false
      if (mat === leaves) mesh.customDepthMaterial = depth
      if (geo.attributes.capDir) mesh.customDepthMaterial = rockDepth
      scene.add(mesh)
      return mesh
    }
    const crags = [pool(rock(mobile), granite, 480)]
    const firs = !leaves ? [] : [pool(fir(false, mobile), leaves, 320), pool(trunk, wood, 320)]
    const distant = !leaves ? [] : [pool(fir(true, mobile), leaves, 520), pool(distantTrunk, wood, 520)]
    for (const mesh of distant) mesh.castShadow = false
    const groups = [...crags, ...firs, ...distant]
    let last
    return (s, cut, seconds, tier, x) => {
      time.value = seconds
      clearance.value = cut
      if (caps.flush()) map.needsUpdate = true
      const X = Math.round(x / 21) * 21,
        S = Math.round(s / 21) * 21,
        key = X + '/' + S + '/' + tier
      if (last === key) return
      last = key
      const talus = []
      for (const group of groups) group.count = 0
      for (let i = Math.floor((X - 175) / PATCH); i <= Math.floor((X + 175) / PATCH); i++)
        for (let j = Math.floor((S - 54) / PATCH); j <= Math.floor((S + 205) / PATCH); j++) {
          for (const [u, v, type, r, h] of terrain.chunk(i, j).obstacles) {
            const d = Math.hypot(u - X, v - S)
            if (v < S - 38 || d > 165) continue
            if (tier > 0 && detailEnabled('placement') && type === 'rock' && d < 45 && talus.length < 16) {
              const a = u * 2.4 + v
              const x = u + Math.cos(a) * (r + 0.22),
                s = v + Math.sin(a) * (r + 0.22)
              if (!(terrain.ice?.(x, s) > 0.1)) talus.push([x, s, 0.16 + 0.08 * Math.sin(a)])
            }
            tmp.position.set(u, height(u, v) - (type === 'rock' ? 0.16 : 0), -v)
            tmp.rotation.y = u * 0.73 + v * 0.31
            if (type === 'rock') tmp.scale.set(r, h, r)
            else tmp.scale.set(pineTrunkWidth(r), pineCanopyHeight(h), pineTrunkWidth(r))
            tmp.updateMatrix()
            const pair = type === 'rock' ? crags : d < 70 ? firs : distant
            for (const mesh of pair)
              if (mesh.count < mesh.instanceMatrix.count) mesh.setMatrixAt(mesh.count++, tmp.matrix)
          }
        }
      // Fill spare slots only after every collidable boulder.
      const [poolMesh] = crags
      for (const [x, s, r] of talus) {
        if (poolMesh.count >= poolMesh.instanceMatrix.count) break
        tmp.position.set(x, height(x, s) - r * 0.14, -s)
        tmp.scale.set(r, r * 0.77, r * 0.84)
        tmp.rotation.y = x + s
        tmp.updateMatrix()
        poolMesh.setMatrixAt(poolMesh.count++, tmp.matrix)
      }
      for (const group of groups) group.instanceMatrix.needsUpdate = true
    }
  }
  const detail = undergrowth(scene, terrain, list, rocks)
  return (s, cut = 0, seconds = 0, tier = 1, x, rider, clock) => {
    detail(s, tier, rider, clock)
    time.value = seconds
    clearance.value = cut
    if (caps.flush()) map.needsUpdate = true
    // A low sun can project a pine's shadow back across the skier long
    // before the centre of its 44-unit batch is nearby. Keep the batch's
    // caster flag and let each shadow camera cull it in light space.
    for (const [d, mesh] of data) mesh.visible = d - s > -37 && d - s < (mobile ? 110 : 145)
  }
}
function texture(w, h, draw, willReadFrequently = false) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  draw(canvas.getContext('2d', { willReadFrequently }), w, h)
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 8
  return map
}
function raceHardware(scene, lighting) {
  // Painted timing posts and equipment housings. The steel shows through
  // the finish most clearly in the specular response, keeping lane colours.
  function paint(color, repeat) {
    const mat = new T.MeshPhongNodeMaterial({ color, specular: 0x252525 })
    const steel = sampleMap(calderaMap('steel'), uv().mul(repeat))
    mat.colorNode = materialColor.rgb.mul(steel.a.sub(0.5).mul(0.54).add(1))
    mat.shininessNode = mix(float(54), float(8), steel.b)
    return mat
  }
  const white = paint(0xfefefe, vec2(1, 0.5)),
    dark = paint(navy, vec2(1, 1)),
    vermilion = paint(red, vec2(1, 5))
  lighting?.apply(white, 0.86)
  lighting?.apply(vermilion, 0.55, vermilion.colorNode)
  function put(geo, mat, x, y, s) {
    const m = new T.Mesh(geo, mat)
    m.position.set(x, y, -s)
    m.castShadow = true
    scene.add(m)
    return m
  }
  return { put, white, dark, vermilion }
}

export function raceKit(scene, lighting) {
  const hardware = raceHardware(scene, lighting)
  const { put, white, dark, vermilion } = hardware
  const bib = texture(440, 320, (c, w, h) => {
    c.fillStyle = '#de162b'
    c.fillRect(0, 0, w, h)
    c.fillStyle = '#fff'
    c.fillRect(120, 0, 80, h)
    c.fillRect(0, 120, w, 80)
    c.fillStyle = '#032757'
    c.fillRect(140, 0, 40, h)
    c.fillRect(0, 140, w, 40)
    c.fillStyle = '#ece3cd'
    c.fillRect(0, 0, 13, h)
    c.strokeStyle = 'rgba(48,22,19,.38)'
    c.lineWidth = 2
    c.setLineDash([5, 3])
    c.strokeRect(8, 6, w - 15, h - 12)
    // A low-contrast woven rib in the printed fabric.
    c.fillStyle = 'rgba(40,19,28,.08)'
    for (let i = 0; i < w; i += 4) c.fillRect(i, 0, 1, h)
    for (let j = 0; j < h; j += 4) c.fillRect(0, j, w, 1)
  })
  const banners = []
  for (const sign of [-1, 1]) {
    const x = sign * 10.35,
      s = 8.5,
      y = height(x, s)
    put(new T.CylinderGeometry(0.041, 0.063, 4.45, 10), dark, x, y + 2.18, s)
    put(new T.CylinderGeometry(0.064, 0.068, 1.32, 10), vermilion, x, y + 0.54, s)
    put(new T.SphereGeometry(0.078), white, x, y + 4.42, s)
    for (const offset of [-0.69, 0.69])
      put(new T.CylinderGeometry(0.064, 0.064, 0.067, 10), white, x, y + 3.59 + offset, s)
    banners.push(flutter(scene, x - 0.035, y + 3.59, s, 2.14, 1.56, { map: bib }))
  }
  finishArch(scene, finishGateLayout(), gate, LENGTH, hardware)
  return (time) => {
    for (const wave of banners) wave(time)
  }
}

// Both the summit course and the postal trails use the same timing
// hardware and localised, snow-capped finish banner.
export function finishArch(scene, { beam, posts }, xCentre, distance, hardware = raceHardware(scene)) {
  const { put, white, dark, vermilion } = hardware
  // Batch both posts, the bands and timing kit by finish. The two optical
  // axes share a world height even though the snow under each foot differs.
  const cellY = Math.max(...posts.map((post) => post.ground)) + 1.15
  const housings = [],
    bands = [],
    equipment = [],
    indicators = []
  for (const post of posts) {
    const x = post.x - xCentre
    const side = Math.sign(x)
    housings.push(new T.BoxGeometry(0.55, post.height, 0.7).translate(x, post.y, 0))
    for (let i = 0; i < 3; i++)
      bands.push(new T.BoxGeometry(0.58, 0.28, 0.72).translate(x, post.ground + 0.86 + i * 0.55, 0))
    // Lens faces across the course. Route the power lead down the outside
    // and keep even the lip of the hood beyond the legal crossing width.
    equipment.push(
      new T.BoxGeometry(0.45, 0.34, 0.33).translate(x, cellY, 0.49),
      new T.CylinderGeometry(0.1, 0.1, 0.09, 12).rotateZ(Math.PI / 2).translate(x - side * 0.26, cellY, 0.5),
    )
    bands.push(new T.BoxGeometry(0.52, 0.055, 0.38).translate(x, cellY + 0.19, 0.5))
    indicators.push(new T.BoxGeometry(0.15, 0.055, 0.02).translate(x, cellY, 0.66))
    const lead = new T.CatmullRomCurve3([
      new T.Vector3(x + side * 0.21, cellY, 0.49),
      new T.Vector3(x + side * 0.45, cellY - 0.14, 0.46),
      new T.Vector3(x + side * 0.38, cellY - 0.5, 0.26),
      new T.Vector3(x + side * 0.4, post.ground + 0.18, 0.24),
      new T.Vector3(x + side * 0.9, post.ground - 0.23, 0.17),
    ])
    equipment.push(new T.TubeGeometry(lead, 16, 0.026, 6))
  }
  put(mergeGeometries(housings), vermilion, xCentre, 0, distance)
  put(mergeGeometries(bands), white, xCentre, 0, distance)
  put(mergeGeometries(equipment), dark, xCentre, 0, distance)
  put(mergeGeometries(indicators), new T.MeshBasicNodeMaterial({ color: 0xffc438 }), xCentre, 0, distance)
  const arch = texture(2048, 256, (c, w, h) => {
    c.fillStyle = '#f43424'
    c.fillRect(0, 0, w, h)
    c.fillStyle = 'white'
    c.font = 'italic 900 215px Arial'
    c.textAlign = 'center'
    c.fillText(tr('MÅL'), w / 2, 210, 720)
    for (let i = 0; i < 10; i++)
      for (let j = 0; j < 4; j++) {
        c.fillStyle = (i + j) % 2 ? 'white' : '#0a2236'
        c.fillRect(i * 64, j * 64, 64, 64)
        c.fillRect(w - (i + 1) * 64, j * 64, 64, 64)
      }
    reinforceCorners(c, w, h)
  })
  put(
    finishBeam(beam),
    new T.MeshPhongNodeMaterial({
      map: arch,
      emissiveMap: arch,
      emissive: 0xffffff,
      emissiveIntensity: 0.24,
      shininess: 12,
    }),
    xCentre,
    beam.y,
    distance,
  )
}
