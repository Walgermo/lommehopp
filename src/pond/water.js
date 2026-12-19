import * as T from 'three/webgpu'
import {
  hideSkyDomeAtmosphere,
  makeAtmospherePass,
} from '../gpu/atmosphere-pass.js'
import {
  Fn,
  If,
  Discard,
  float,
  vec2,
  vec3,
  vec4,
  uniform,
  texture,
  varying,
  uv,
  positionLocal,
  cameraPosition,
  mix,
  max,
  min,
  abs,
  dot,
  length as tslLength,
  normalize,
  smoothstep,
  exp,
  sin,
  cos,
  atan,
  clamp,
  select,
  sqrt,
  sign,
  refract,
  reflect,
  vertexStage,
  fract,
  all,
  lessThan,
  greaterThan,
} from 'three/tsl'
import { ENTRY, EXIT, HALF_WIDTH, GATES, HZ } from './physics.js'
import { createWaveFieldGPU } from '../gpu/wave-field.js'
import { makePlanarMirrorPass } from '../gpu/planar-mirror.js'
import {
  createScheduledOpaqueReflection,
  screenReflectionEnabled,
  screenReflectionSample,
} from '../gpu/screen-reflection.js'
import {
  fresnelDielectric,
  specularGGX,
  beerTransmittance,
  ETA_AIR,
  ETA_WATER,
} from '../gpu/optics.js'
import { timePass } from '../gpu/pass-timing.js'

// Modest shore overhang — soft alpha fades to zero over the continuous snow bed
// (Mac 2be634b: large lengthPad read as a gray plane lip past the hard snow cut).
const width = 2 * (HALF_WIDTH + 0.4)
const lengthPad = 0.4
const length = EXIT - ENTRY + 2 * lengthPad

// Swash's separation of moving water, foam density and optical detail works
// here on a much smaller, fixed bed. Linearized shallow water with constant
// depth reduces to h'' = g d ∇²h. Store two height fields, not a flow solver.
function waveField(resolution) {
  const cols = Math.round(width * resolution) + 1
  const rows = length * resolution + 1
  const size = cols * rows
  let h = new Float32Array(size)
  let previous = new Float32Array(size)
  const foam = new Float32Array(size)
  const bytes = new Uint8Array(4 * size)
  const map = new T.DataTexture(bytes, cols, rows)
  map.magFilter = map.minFilter = T.LinearFilter
  const dt = 1 / 60
  const k = (6 * dt * resolution) ** 2
  const dx = (cols - 1) / width
  function disturb(x, s, radius, force, froth) {
    const u = (x + width / 2) * dx
    // Plane starts at ENTRY - lengthPad; keep wake cells aligned with world s.
    const v = (s - (ENTRY - lengthPad)) * resolution
    const r = radius * resolution
    const x0 = Math.max(1, Math.floor(u - r))
    const x1 = Math.min(cols - 2, Math.ceil(u + r))
    const y0 = Math.max(1, Math.floor(v - r))
    const y1 = Math.min(rows - 2, Math.ceil(v + r))
    for (let y = y0; y <= y1; y++) {
      for (let i = x0; i <= x1; i++) {
        const q = ((i - u) ** 2 + (y - v) ** 2) / (r * r)
        if (q >= 1) continue
        const j = y * cols + i
        previous[j] += force * (1 - 4 * q) * (1 - q) ** 2
        foam[j] = Math.min(1.3, foam[j] + froth * (1 - q) ** 2)
      }
    }
  }
  function step() {
    for (let y = 1; y < rows - 1; y++) {
      const end = (y + 1) * cols - 1
      for (let i = y * cols + 1; i < end; i++) {
        const z = h[i]
        const bend = h[i - 1] + h[i + 1] + h[i - cols] + h[i + cols] - 4 * z
        previous[i] = z + (z - previous[i]) * 0.958 + k * bend
        foam[i] = Math.max(foam[i] * 0.991, Math.min(1, (z - 0.023) * 11))
      }
    }
    const old = previous
    previous = h
    h = old
  }
  function upload() {
    for (let i = cols; i < size - cols; i++) {
      bytes[4 * i] = Math.min(255, Math.max(0, 128.5 + h[i] * 320))
      bytes[4 * i + 1] = Math.min(255, Math.max(0, 128.5 + (h[i + 1] - h[i - 1]) * 85 * dx))
      bytes[4 * i + 2] = Math.min(255, Math.max(0, 128.5 + (h[i - cols] - h[i + cols]) * 85 * resolution))
      bytes[4 * i + 3] = Math.min(255, foam[i] * 220)
    }
    map.needsUpdate = true
  }
  function reset() {
    h.fill(0)
    previous.fill(0)
    foam.fill(0)
    bytes.fill(128)
    for (let i = 3; i < bytes.length; i += 4) bytes[i] = 0
    map.needsUpdate = true
  }
  reset()
  return { map, cols, rows, disturb, step, upload, reset, gpu: false }
}

function detailMap() {
  const n = 256,
    cells = 12
  let seed = 3728
  const rand = () => ((seed = Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const points = Array.from({ length: cells ** 2 }, () => [0.1 + rand() * 0.8, 0.1 + rand() * 0.8, rand()])
  const data = new Uint8ClampedArray(n * n * 4)
  const phases = Array.from({ length: n }, (_, i) => Math.sin((i * 2 * Math.PI) / n))
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const u = (x * cells) / n,
        v = (y * cells) / n
      let first = 10,
        second = 10,
        shade = 0
      for (let b = Math.floor(v) - 1; b <= Math.floor(v) + 1; b++) {
        for (let a = Math.floor(u) - 1; a <= Math.floor(u) + 1; a++) {
          const p = points[((b + cells) % cells) * cells + ((a + cells) % cells)]
          const dx = u - a - p[0],
            dy = v - b - p[1],
            d = dx * dx + dy * dy
          if (d < first) {
            second = first
            first = d
            shade = 0.36 + 0.42 * p[2] + 0.29 * (dx - dy) - 0.22 * d
          } else second = Math.min(second, d)
        }
      }
      const edge = Math.sqrt(second) - Math.sqrt(first)
      const i = 4 * (x + y * n)
      const a = phases[(3 * x + 5 * y) & 255],
        b = phases[(7 * x - 4 * y) & 255]
      const c = phases[(x + 9 * y) & 255],
        d = phases[(4 * x - 2 * y) & 255]
      const e = phases[(13 * x + 8 * y) & 255],
        f = phases[(5 * x - 17 * y) & 255]
      data[i] = 128 + 25 * a + 44 * b + 5 * c + 40 * d + 21 * e + 7 * f
      data[i + 1] = 128 + 41 * a - 25 * b + 45 * c - 20 * d + 13 * e - 24 * f
      data[i + 2] = edge * 255
      data[i + 3] = 255 * shade * (0.48 + 0.52 * Math.min(1, edge * 13))
    }
  }
  const map = new T.DataTexture(new Uint8Array(data.buffer), n, n)
  map.wrapS = map.wrapT = T.RepeatWrapping
  map.generateMipmaps = true
  map.minFilter = T.LinearMipmapLinearFilter
  map.magFilter = T.LinearFilter
  // Grazing lobby/approach cameras otherwise mip the ripple field into a flat sheet.
  map.anisotropy = 8
  map.needsUpdate = true
  return map
}

/**
 * Compile-time reflection specialization for pond water.
 * Caps variants at two live graphs (no combinatorial explosion):
 * - `ssr` — kvalitet/ultra default: opaque capture + screen-space march
 * - `sky` — ytelse / `?mirror=off`: baked peaks + buoy paint only (no SSR Loop, no planar)
 *
 * Planar sampling used to share the SSR material behind a uniform branch; that
 * left the 22-step march compiled into ytelse. Split at material build instead.
 */
export function pondWaterReflectionMode(tier = 1) {
  return screenReflectionEnabled(tier) ? 'ssr' : 'sky'
}

/**
 * @param {object} uniforms
 * @param {{ reflection?: 'ssr' | 'sky' | 'planar' }} [options]
 */
export function buildWaterMaterial(uniforms, { reflection = 'ssr' } = {}) {
  // uniforms.field/detail/peaks/reflected are already TSL texture() nodes.
  const fieldMap = uniforms.field
  const detailTex = uniforms.detail
  const peaksMap = uniforms.peaks
  const reflectedMap = uniforms.reflected
  const mode = reflection === 'planar' || reflection === 'sky' ? reflection : 'ssr'

  const pointV = varying(vec3(), 'waterPoint')
  const fieldUVV = varying(vec2(), 'waterFieldUV')
  const swellV = varying(vec2(), 'waterSwell')

  const material = new T.NodeMaterial()
  material.name = 'pondWater'
  material.transparent = true
  material.depthWrite = true
  material.userData.pondReflection = mode

  material.positionNode = Fn(() => {
    const point = positionLocal.toVar()
    const fieldUV = uv().mul(uniforms.size.sub(1)).add(0.5).div(uniforms.size)
    const h = fieldMap.sample(fieldUV).r.mul(255).sub(128).div(320)
    const a = vec2(1.24, 2.13),
      b = vec2(-2.63, 1.17)
    const p = dot(a, point.xz).sub(uniforms.time.mul(2.7))
    const q = dot(b, point.xz).sub(uniforms.time.mul(3.5))
    const swell = a.mul(0.024).mul(cos(p)).add(b.mul(0.017).mul(cos(q)))
    point.y.assign(h.add(float(0.058).mul(sin(p)).add(float(0.039).mul(sin(q))).mul(smoothstep(0, 0.006, min(uv().y, float(1).sub(uv().y))))))
    vertexStage(pointV.assign(point))
    vertexStage(fieldUVV.assign(fieldUV))
    vertexStage(swellV.assign(swell))
    return point
  })()

  material.fragmentNode = Fn(() => {
    const point = pointV
    const fieldUV = fieldUVV
    const swell = swellV
    const p = point.xz
    const eye = cameraPosition.sub(point)
    const distanceToEye = tslLength(eye)
    const view = eye.div(distanceToEye)
    const wake = fieldMap.sample(fieldUV)
    const slope = wake.gb.mul(255).sub(128).div(170).toVar()
    const wind = vec2(-0.062, 0.037).mul(uniforms.time)
    // Negative bias keeps ripple/caustic structure on the far start-camera pool.
    const ripples = Fn(([tUV]) => detailTex.sample(tUV).bias(float(-1.35)).rg.sub(0.5))
    const web = Fn(([tUV]) => float(1).sub(smoothstep(0, 0.2, detailTex.sample(tUV).bias(float(-1.1)).b)))
    const crossed = vec2(p.y.mul(0.86).add(p.x.mul(0.34)), p.x.mul(0.86).sub(p.y.mul(0.34)))
    const wave = ripples(p.mul(vec2(0.23, 0.2)).add(wind.mul(0.55)))
    const chop = ripples(crossed.mul(vec2(0.48, 0.43)).sub(wind.mul(1.18)).add(wave.mul(0.09)))
    const fine = ripples(p.mul(vec2(1.14, 1.06)).add(wind.mul(1.68)).add(chop.mul(0.06)))
    const rough = wave.mul(0.4).add(chop.mul(0.3)).add(fine.mul(0.19))

    const d = float(1e5).toVar()
    const buoy = vec2(1).toVar()
    // Nearest gate — unroll GATES.length in JS for TSL.
    const gateNodes = uniforms.gates
    for (let i = 0; i < GATES.length; i++) {
      const g = gateNodes[i]
      const delta = p.sub(g.xy).toVar()
      delta.x.subAssign(sign(delta.x).mul(g.z))
      const r2 = dot(delta, delta)
      const closer = r2.lessThan(d)
      d.assign(select(closer, r2, d))
      buoy.assign(select(closer, delta, buoy))
    }
    d.assign(sqrt(d))
    const radius = d.add(wave.x.mul(0.047))
    const ring = sin(radius.mul(17).sub(uniforms.time.mul(5.7)))
    const ripple = float(1).sub(smoothstep(0.48, 1.68, radius))
    slope.addAssign(buoy.div(max(0.25, d)).mul(ring.mul(ripple).mul(0.054)))
    slope.addAssign(swell.mul(1.45).add(rough.mul(float(1.35).add(wake.a.mul(1.35)))))
    const normal = normalize(vec3(slope.x.negate(), 1, slope.y.negate()))
    const facing = clamp(dot(normal, view), 0, 1)
    const ray = reflect(view.negate(), normal)
    const transmitted = refract(view.negate(), normal, 0.75)

    const bank = float(HALF_WIDTH).sub(abs(p.x))
    const lip = min(p.y.negate().sub(ENTRY), float(EXIT).add(p.y))
    const edge = max(0, min(bank, lip))
    const depth = float(0.67).add(float(1.95).mul(smoothstep(0, 5, min(lip, bank.mul(1.75)))))
    const floorXZ = p.add(transmitted.xz.mul(depth.div(max(0.45, transmitted.y.negate()))))
    const jitter = ripples(floorXZ.mul(0.097).add(wind.mul(0.45)))
    const caustic = floorXZ.mul(0.102).add(jitter.mul(0.084))
    const light = web(caustic.add(wind.mul(0.27))).add(web(caustic.yx.mul(1.22).sub(wind.mul(0.38))).mul(0.74))
    const pebbles = detailTex.sample(floorXZ.mul(0.251)).bias(float(-0.85)).a
    const pools = detailTex.sample(floorXZ.mul(0.024)).a
    const bed = mix(vec3(0.24, 0.5, 0.48), vec3(0.8, 0.93, 0.78), pebbles)
      .mul(float(0.46).add(pools.mul(0.86)))
      .add(vec3(0.96, 0.93, 0.7).mul(light).mul(light).mul(1.42))
      .toVar()
    const path = depth.mul(float(0.83).add(float(1).div(max(0.45, transmitted.y.negate()))))
    // Beer–Lambert RGB extinction along the refracted path (shader-skills water.glsl).
    const transmission = beerTransmittance(vec3(0.94, 0.255, 0.29), path)
    const deep = vec3(0.001, 0.1, 0.18).mul(float(0.32).add(pools.mul(0.92)))
    const water = mix(deep, bed, transmission)
      .mul(float(0.53).add(float(0.47).mul(smoothstep(0, 1.25, bank))))
      .mul(float(0.36).add(float(0.64).mul(smoothstep(0.3, 1.08, tslLength(buoy.add(uniforms.sun.xz.mul(0.38)))))))
      .mul(
        float(1).sub(
          uniforms.ski.z
            .mul(0.7)
            .mul(float(1).sub(smoothstep(0.16, 0.83, tslLength(p.sub(uniforms.ski.xy).add(uniforms.sun.xz.mul(0.43)).mul(vec2(1, 0.48)))))),
        ),
      )
      .toVar()

    const skyCol = mix(vec3(0.47, 0.71, 0.95), vec3(0.063, 0.27, 0.64), smoothstep(0, 0.78, ray.y)).toVar()
    const reflection = skyCol.toVar()
    // Baked fjord / buoy paint — base for SSR misses and when planar is off.
    const uCoord = float(0.5).add(atan(ray.x, ray.z.negate()).div(3.6)).toVar()
    If(uCoord.greaterThan(0).and(uCoord.lessThan(1)), () => {
      const coast = peaksMap.sample(vec2(uCoord, 0.002)).rg
      const range = max(50, dot(coast, vec2(256, 1)).mul(255 / 16))
      const elevation = atan(max(0, ray.y).add(float(394).div(range)), tslLength(ray.xz))
      const atlas = peaksMap.sample(vec2(uCoord, elevation))
      const land = mix(vec3(0.026, 0.082, 0.17), vec3(0.62, 0.79, 0.96), atlas.b)
      skyCol.assign(mix(skyCol, land, atlas.a.mul(smoothstep(0, 0.12, min(uCoord, float(1).sub(uCoord))))))
    })
    // Procedural buoy wedges only for lav/sky — SSR already captures real buoys and
    // the paint stretches into triangles under wavy normals.
    If(uniforms.ssrWeight.lessThan(0.28), () => {
      const along = max(0, dot(buoy.negate(), ray.xz))
      const hLift = along.mul(max(0.09, ray.y))
      const dist = tslLength(buoy.add(ray.xz.mul(along))).add(hLift.mul(0.44))
      const paint = mix(vec3(0.79, 0.044, 0.003), vec3(0.89, 0.46, 0.01), smoothstep(0.045, 0.21, hLift))
      reflection.assign(
        mix(skyCol, paint, float(1).sub(smoothstep(0.42, 0.55, dist)).mul(float(1).sub(smoothstep(3, 6, d)))),
      )
    })
    // Soft-occlude only near banks against packed linear view-Z (R32F colour — never
    // a DepthTexture). Shore-gated fade keeps splash holes closed without a second
    // solids pass (depthStencil / LOM-29).
    const occlude = float(1).toVar()
    if (mode === 'ssr') {
      If(uniforms.ssrWeight.greaterThan(0.45), () => {
        const shoreMask = float(1).sub(smoothstep(float(0.06), float(0.52), edge))
        If(shoreMask.greaterThan(0.02), () => {
          const clip = uniforms.ssrViewProj.mul(vec4(point, 1))
          const screenAt = clip.xy.div(max(0.05, clip.w)).mul(0.5).add(0.5)
          If(all(greaterThan(screenAt, vec2(0))).and(all(lessThan(screenAt, vec2(1)))), () => {
            const opaqueDist = uniforms.ssrDepth.sample(screenAt).x
            If(opaqueDist.greaterThan(0.001), () => {
              const over = clip.w.sub(opaqueDist.add(0.18))
              const soft = float(1).sub(smoothstep(0, 0.62, over))
              occlude.assign(mix(float(1), soft, shoreMask))
            })
          })
        })
        const jitter = fract(dot(point.xz, vec2(0.06711056, 0.00583715)).add(uniforms.time.mul(0.13)))
        const hit = screenReflectionSample({
          colour: uniforms.ssrColour,
          depth: uniforms.ssrDepth,
          viewProj: uniforms.ssrViewProj,
          nearFar: uniforms.ssrNearFar,
          origin: point,
          direction: ray,
          noise: jitter,
          first: 0.06,
          reach: 56,
          ceiling: 90,
          steps: 22,
        })
        reflection.assign(mix(reflection, hit.rgb, hit.a.mul(uniforms.ssrWeight).mul(occlude)))
      })
    } else if (mode === 'planar') {
      If(uniforms.weight.greaterThan(0), () => {
        const mirror = uniforms.projection.mul(vec4(p.x, 0, p.y, 1))
        const mUV = float(0.5)
          .add(mirror.xy.mul(0.5).div(max(0.05, mirror.w)))
          .add(clamp(vec2(slope.x.mul(0.044), slope.y.mul(0.21).add(point.y.mul(0.045))), vec2(-0.08), vec2(0.08)))
          .toVar()
        const margin = min(mUV, float(1).sub(mUV))
        const visible = smoothstep(0, 0.046, min(margin.x, margin.y))
        reflection.assign(mix(reflection, reflectedMap.sample(mUV).rgb, visible.mul(uniforms.weight)))
      })
    }

    // Exact air↔water Fresnel (shader-skills water.glsl) — replaces Schlick power fit.
    const fresnel = fresnelDielectric(facing, ETA_AIR, ETA_WATER)
    // Start cameras look down a long pool; keep more body/caustics there without
    // dulling the closer mid-run reflection.
    const farPool = smoothstep(16, 52, distanceToEye)
    const col = mix(water, reflection, fresnel.mul(mix(float(1), float(0.64), farPool))).toVar()
    // GGX sun glitter from local slope roughness (shader-skills shading.glsl).
    const sunPath = normalize(uniforms.sun.mul(vec3(1, 0.62, 1)))
    const slopeRough = clamp(tslLength(rough).mul(2.4).add(0.08), 0.06, 0.42)
    const sunSpec = specularGGX(normal, view, sunPath, slopeRough, float(0.02))
    col.addAssign(vec3(1, 0.89, 0.68).mul(sunSpec.mul(2.35)))
    col.addAssign(vec3(0.03, 0.14, 0.13).mul(max(0, point.y.mul(7.2))))
    col.assign(mix(col, col.mul(vec3(0.78, 0.9, 0.96)), max(0, point.y.negate().mul(5.4))))

    const shore = float(1).sub(smoothstep(0, float(0.38).add(wave.x.mul(0.28)), edge))
    const density = wake.a
      .mul(1.18)
      .add(shore.mul(0.52))
      .add(ripple.mul(float(0.1).add(float(0.42).mul(float(1).sub(smoothstep(0.48, 0.62, radius))))))
      .toVar()
    const drift = p.mul(0.37).add(wave.mul(0.06)).add(chop.mul(0.019)).add(wind.mul(0.24))
    const holes = detailTex.sample(drift).b
    const bubbles = detailTex.sample(drift.mul(2.64).add(wind.mul(0.47))).b
    const crest = max(point.y, 0).mul(4.4)
    density.addAssign(crest.add(max(0, ring).mul(ripple).mul(0.28)))
    const froth = smoothstep(
      0.08,
      0.36,
      density.sub(holes.mul(0.55)).sub(bubbles.mul(0.38)).add(fine.x.mul(0.42)).add(chop.y.mul(0.28)),
    )
    col.assign(mix(col, vec3(0.82, 0.94, 1).mul(float(0.93).add(fine.y.mul(0.32)).sub(bubbles.mul(0.2))), froth))
    col.assign(mix(col, vec3(0.34, 0.56, 0.7), float(1).sub(exp(distanceToEye.mul(distanceToEye).mul(-0.000011)))))
    const clear = uniforms.ski.w.mul(float(1).sub(smoothstep(0.93, 1.94, tslLength(p.sub(uniforms.ski.xy)))))
    // Fade shore alpha to true zero over the snow bed so no gray plane lip remains
    // (Mac 2be634b: 0.12 floor + overhang still read as a hard clip / gray border).
    const shoreFade = smoothstep(float(-0.2), float(0.65), edge)
    // Rider and gates redraw after water, so the sheet can stay translucent
    // enough to read as water without ghosting the skier. Crash still opens a skim hole.
    const body = mix(float(0.88).sub(clear.mul(0.34)), float(1), max(fresnel.mul(0.72), froth))
    const alpha = body.mul(shoreFade).mul(occlude)
    If(alpha.lessThan(0.02), () => {
      Discard()
    })
    return vec4(col, alpha)
  })()

  return material
}

function underNamed(obj, root) {
  if (!obj || !root) return false
  let node = obj
  while (node) {
    if (node === root) return true
    node = node.parent
  }
  return false
}

function mirrorPass(scene, surface, uniforms, renderer, camera, tier) {
  let spray
  const pass = makePlanarMirrorPass({
    scene,
    getHide() {
      spray ??= scene.getObjectByName('pondSpray')
      return [surface, spray]
    },
    // Match prior cadence: ultra ~every frame at 60 Hz; kvalitet/lav reuse colour.
    getInterval: () => (tier === 2 ? 0.012 : 0.046),
    getLimit: () => (tier === 2 ? 544 : 320),
  })
  return {
    update(time) {
      const h = camera.position.y
      uniforms.weight.value = tier > 0 && h > 0 ? 1 - T.MathUtils.smoothstep(h, 11, 21) : 0
      pass.update(renderer, camera, time, {
        weight: uniforms.weight.value,
        projectionMatrix: uniforms.projection.value,
        textureUniform: uniforms.reflected,
      })
    },
    reset() {
      pass.reset()
    },
    dispose() {
      pass.dispose()
    },
  }
}

/**
 * @param {import('three').Scene} scene
 * @param {object} options
 * @param {import('three').WebGLRenderer|import('three/webgpu').WebGPURenderer} options.renderer
 * @param {import('three').Camera} options.camera
 * @param {object} options.sky
 * @param {import('three').DirectionalLight} options.sun
 * @param {number} [options.tier=1]
 * @param {'webgpu'|'webgl'} [options.api]
 * @param {'webgpu'|'webgl'} [options.backend]
 */
export function createWater(scene, { renderer, camera, sky, sun, tier = 1, api, backend }) {
  const resolution = [3, 4, 5][tier]
  const cols = Math.round(width * resolution) + 1
  const rows = length * resolution + 1
  const useGpu = Boolean(renderer?.backend?.isWebGPUBackend || backend === 'webgpu')
  let field = null
  if (useGpu) {
    try {
      field = createWaveFieldGPU(renderer, {
        cols,
        rows,
        resolution,
        width,
        entry: ENTRY - lengthPad,
      })
    } catch (error) {
      console.warn('[lommehopp] WebGPU wave field unavailable; using CPU', error)
    }
  }
  field ||= waveField(resolution)
  const detail = detailMap()
  const gateUniforms = GATES.map((g) => uniform(new T.Vector3(g.x, -g.s, g.half)))
  const peaksSource =
    sky?.horizon?.children.find((o) => o.material?.uniforms?.mirrored)?.material.uniforms.mirrored ??
    sky?.horizon?.children.find((o) => o.material?.mirrored)?.material?.mirrored
  const peaksTex =
    (peaksSource?.isTexture && peaksSource) ||
    peaksSource?.value ||
    (() => {
      const t = new T.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1)
      t.needsUpdate = true
      return t
    })()
  const reflectedPlaceholder = new T.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1)
  reflectedPlaceholder.needsUpdate = true
  const ssrPlaceholder = new T.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1)
  ssrPlaceholder.needsUpdate = true
  // Cleared view-Z stand-in (0 = background) so warmCompile never samples a live map.
  const ssrDepthPlaceholder = new T.DataTexture(new Float32Array([0]), 1, 1, T.RedFormat, T.FloatType)
  ssrDepthPlaceholder.needsUpdate = true
  const reflection = pondWaterReflectionMode(tier)
  const useSsr = reflection === 'ssr'
  const uniforms = {
    time: uniform(0),
    field: texture(field.map),
    size: uniform(new T.Vector2(field.cols, field.rows)),
    detail: texture(detail),
    sun: uniform(new T.Vector3()),
    gates: gateUniforms,
    ski: uniform(new T.Vector4()),
    peaks: texture(peaksTex),
    reflected: texture(reflectedPlaceholder),
    projection: uniform(new T.Matrix4()),
    weight: uniform(0),
    ssrColour: texture(ssrPlaceholder),
    ssrDepth: texture(ssrDepthPlaceholder),
    ssrViewProj: uniform(new T.Matrix4()),
    ssrNearFar: uniform(new T.Vector2(0.07, 5700)),
    ssrWeight: uniform(0),
  }
  const geometry = new T.PlaneGeometry(width, length, field.cols - 1, field.rows - 1)
  geometry.rotateX(-Math.PI / 2)
  // Plane is longer than ENTRY…EXIT by lengthPad on each end; keep the pool centred.
  geometry.translate(0, 0, -(ENTRY + EXIT) / 2)
  const surface = new T.Mesh(geometry, buildWaterMaterial(uniforms, { reflection }))
  surface.name = 'pondWater'
  surface.renderOrder = -5
  scene.add(surface)
  // Planar mirror only when that specialized graph is compiled (not ytelse/sky).
  const mirror = reflection === 'planar' ? mirrorPass(scene, surface, uniforms, renderer, camera, tier) : null
  let spray
  // LOM-22: schedule opaque capture/reuse via LOM-13 helper (policy owns scale).
  const scheduled = useSsr
    ? createScheduledOpaqueReflection({
        scene,
        tier,
        getHide() {
          spray ??= scene.getObjectByName('pondSpray')
          return [surface, spray]
        },
        getGuard: () => (tier === 2 ? 0.1 : 0.08),
      })
    : null
  const opaque = scheduled?.opaque ?? null
  // Depthless *Atmosphere capture + canvas blit (Metal LOM-29; fixes black mid-run sky).
  const atmosphere = makeAtmospherePass()
  if (typeof window !== 'undefined') {
    window.__LOMMEHOPP_WATER__ = { reflection, useSsr, tier }
  }

  let lastTick = 0,
    lastX = 0,
    lastS = 0
  let lastRun = null
  let lastSimTime = 0
  const stride = HZ / 60
  function reflectionWeight() {
    const h = camera.position.y
    return tier > 0 && h > 0 ? 1 - T.MathUtils.smoothstep(h, 11, 21) : 0
  }
  function reset() {
    field.reset()
    mirror?.reset()
    scheduled?.reset()
    lastTick = lastX = lastS = 0
  }
  function update(r, time) {
    if (r.tick < lastTick) reset()
    lastRun = r
    lastSimTime = time
    uniforms.time.value = time
    uniforms.sun.value.subVectors(sun.position, sun.target.position).normalize()
    uniforms.ski.value.set(
      r.x,
      -r.s,
      r.phase === 'water' || r.crash ? 1 : 0,
      r.crash ? T.MathUtils.smoothstep((r.tick - r.crashAt) / HZ, 0.1, 0.5) : 0,
    )
    const tick = Math.floor(r.tick / stride) * stride
    timePass('sim', () => {
      if (tick > lastTick) {
        if (r.entryAt) {
          const start = Math.max(lastTick, tick - HZ * 0.25)
          for (let t = start + stride; t <= tick; t += stride) {
            const fraction = (t - lastTick) / (tick - lastTick)
            const x = lastX + (r.x - lastX) * fraction
            const s = lastS + (r.s - lastS) * fraction
            if (r.crashAt && t >= r.crashAt) {
              const age = (t - r.crashAt) / HZ
              if (age < 0.22) field.disturb(x, s, 1.3 + age * 2, 0.12 * Math.exp(-age * 16), 0.71)
            } else if (t >= r.entryAt && (!r.exitAt || t <= r.exitAt)) {
              const strength = Math.min(1, r.v / 19) * (0.093 + 0.056 * r.danger)
              field.disturb(x - 0.28 * Math.sin(r.yaw), s - 0.28, 0.81, strength, 0.42)
            }
            field.step()
          }
          field.upload()
        }
        lastTick = tick
        lastX = r.x
        lastS = r.s
      }
    })
    const w = reflectionWeight()
    if (useSsr) {
      uniforms.ssrWeight.value = w
      uniforms.weight.value = 0
    } else {
      uniforms.ssrWeight.value = 0
      if (mirror) timePass('mirror', () => mirror.update(time))
      else uniforms.weight.value = 0
    }
  }
  /**
   * Opaque scene → cropped blit → water/spray overlay (soft depth via SSR buffer).
   * One full-ish scene draw instead of planar mirror + main.
   */
  function drawPicture(renderer) {
    // Always refresh depthless atmosphere before any canvas/opaque path.
    timePass('atmosphere', () => {
      atmosphere.capture(renderer, scene, camera)
      atmosphere.aimSun(
        camera,
        sky.uniforms.solar.value,
        sky.uniforms.night.value,
        sky.uniforms.weather.value.x,
      )
    })

    if (!useSsr || !scheduled || !opaque || !(uniforms.ssrWeight.value > 0)) {
      timePass('picture', () => {
        hideSkyDomeAtmosphere(scene)
        renderer.setRenderTarget(null)
        atmosphere.blit(renderer, { clear: true })
        const prevAutoClear = renderer.autoClear
        try {
          renderer.autoClear = false
          renderer.render(scene, camera)
        } finally {
          renderer.autoClear = prevAutoClear
        }
      })
      return false
    }

    timePass('opaque', () => {
      scheduled.update(
        renderer,
        camera,
        lastSimTime,
        {
          colour: uniforms.ssrColour,
          depth: uniforms.ssrDepth,
          viewProj: uniforms.ssrViewProj.value,
          nearFar: uniforms.ssrNearFar.value,
        },
        { weight: uniforms.ssrWeight.value, run: lastRun },
      )
    })

    if (!opaque.hasCapture) {
      timePass('picture', () => {
        hideSkyDomeAtmosphere(scene)
        renderer.setRenderTarget(null)
        atmosphere.blit(renderer, { clear: true })
        const prevAutoClear = renderer.autoClear
        try {
          renderer.autoClear = false
          renderer.render(scene, camera)
        } finally {
          renderer.autoClear = prevAutoClear
        }
      })
      return false
    }

    timePass('picture', () => {
      spray ??= scene.getObjectByName('pondSpray')
      hideSkyDomeAtmosphere(scene)
      renderer.setRenderTarget(null)
      // Native canvas solids after the sky blit. The scaled opaque RT composite
      // stair-stepped mountain/sky edges on Mac mid-run; SSR still uses that RT.
      atmosphere.blit(renderer, { clear: true })
      const nativeHidden = []
      spray ??= scene.getObjectByName('pondSpray')
      for (const obj of [surface, spray]) {
        if (obj?.visible) {
          obj.visible = false
          nativeHidden.push(obj)
        }
      }
      const nativeAutoClear = renderer.autoClear
      try {
        renderer.autoClear = false
        renderer.render(scene, camera)
      } finally {
        renderer.autoClear = nativeAutoClear
        for (const obj of nativeHidden) obj.visible = true
      }

      const rider = scene.getObjectByName('pondRider')
      const buoys = scene.getObjectByName('pondBuoys')
      const keepRider = !lastRun?.crash
      const overlay = []
      const solids = []
      scene.traverse((obj) => {
        if (!obj.visible || !obj.isMesh) return
        if (obj === surface || underNamed(obj, spray) || underNamed(obj, buoys) || (keepRider && underNamed(obj, rider))) {
          overlay.push(obj)
          return
        }
        solids.push(obj)
        obj.visible = false
      })
      const prevAutoClear = renderer.autoClear
      const shadows = renderer.shadowMap?.autoUpdate
      const depthTest = surface.material.depthTest
      const depthWrite = surface.material.depthWrite
      const surfaceVisible = surface.visible
      try {
        // Two overlay draws: transparent water first, then gates / rider / spray.
        // A single pass lets water cover the opaque skier (Mac ghost reflection).
        // Leave rider/buoy materials untouched — mutating NodeMaterial depth
        // flags flattened the jumper into an untextured blob on this path.
        surface.material.depthTest = false
        surface.material.depthWrite = false
        if (renderer.shadowMap) renderer.shadowMap.autoUpdate = false
        renderer.autoClear = false
        for (const obj of overlay) {
          if (obj !== surface) obj.visible = false
        }
        renderer.render(scene, camera)
        surface.visible = false
        for (const obj of overlay) {
          if (obj !== surface) obj.visible = true
        }
        renderer.render(scene, camera)
      } finally {
        surface.visible = surfaceVisible
        renderer.autoClear = prevAutoClear
        if (renderer.shadowMap) renderer.shadowMap.autoUpdate = shadows
        surface.material.depthTest = depthTest
        surface.material.depthWrite = depthWrite
        for (const obj of overlay) obj.visible = true
        for (const obj of solids) obj.visible = true
      }
    })
    return true
  }
  function dispose() {
    scene.remove(surface)
    geometry.dispose()
    surface.material.dispose()
    field.dispose?.()
    if (!field.gpu) field.map.dispose()
    detail.dispose()
    mirror?.dispose()
    scheduled?.dispose()
    atmosphere.dispose()
    ssrPlaceholder.dispose()
    ssrDepthPlaceholder.dispose()
  }
  return { update, drawPicture, reset, dispose, field, useSsr, reflection }
}
