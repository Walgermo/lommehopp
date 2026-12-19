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
  map.anisotropy = 4
  map.needsUpdate = true
  return map
}

/** Still pond until the ski hits. After entry, wake is the only surface motion. */
export function pondWaterCalm(run) {
  return run?.entryAt ? 0 : 1
}

/**
 * Compile-time reflection specialization for pond water.
 * Caps variants at two live graphs (no combinatorial explosion):
 * - `ssr` — kvalitet/ultra default: opaque capture + screen-space march,
 *   plus a planar fill so still start water can mirror the course
 * - `sky` — ytelse / `?mirror=off`: baked peaks + buoy paint only (no SSR Loop, no planar)
 *
 * Ytelse stays on the sky graph so the 22-step march is not compiled there.
 */
export function pondWaterReflectionMode(tier = 1) {
  return screenReflectionEnabled(tier) ? 'ssr' : 'sky'
}

/**
 * Compact views keep the still planar mirror and skip the SSR opaque stack
 * until the ski hits. Desktop kvalitet/ultra still run both, matching Mac QA.
 *
 * @param {{ compact?: boolean, calm?: number }} [opts]
 */
export function pondCompactStillWater({ compact = false, calm = 1 } = {}) {
  return Boolean(compact) && calm > 0.5
}

/**
 * Live pond reflection weights. Planar stays on for still and wake; SSR drops
 * on compact still water because the calm planar mix already replaces it.
 *
 * @param {{ tier?: number, cameraY?: number, compact?: boolean, calm?: number }} [opts]
 */
export function pondReflectionWeights({
  tier = 1,
  cameraY = 0,
  compact = false,
  calm = 1,
} = {}) {
  const live = tier > 0 && cameraY > 0 ? 1 : 0
  return {
    planar: live,
    ssr: live && !pondCompactStillWater({ compact, calm }) ? 1 : 0,
  }
}

/**
 * Kvalitet/ultra still water must keep the depthless water overlay. The cheap
 * single-pass draw loses the distant lobby sheet to the submerged snow bed.
 * Compact still water still skips the SSR opaque capture.
 *
 * @param {{ useSsr?: boolean, ssrWeight?: number, hasCapture?: boolean }} [opts]
 * @returns {'cheap' | 'overlay'}
 */
export function pondWaterPicturePath({
  useSsr = false,
  ssrWeight = 0,
  hasCapture = false,
} = {}) {
  if (!useSsr) return 'cheap'
  if (ssrWeight > 0 && !hasCapture) return 'cheap'
  return 'overlay'
}

/**
 * @param {object} uniforms
 * @param {{ reflection?: 'ssr' | 'sky' | 'planar' }} [options]
 */
export function buildWaterMaterial(uniforms, { reflection = 'ssr', flipScreenY = false } = {}) {
  // uniforms.field/detail/peaks/reflected are already TSL texture() nodes.
  const fieldMap = uniforms.field
  const detailTex = uniforms.detail
  const peaksMap = uniforms.peaks
  const reflectedMap = uniforms.reflected
  const mode = reflection === 'planar' || reflection === 'sky' ? reflection : 'ssr'

  const pointV = varying(vec3(), 'waterPoint')
  const fieldUVV = varying(vec2(), 'waterFieldUV')

  const material = new T.NodeMaterial()
  material.name = 'pondWater'
  material.transparent = true
  material.depthWrite = true
  material.userData.pondReflection = mode

  material.positionNode = Fn(() => {
    const point = positionLocal.toVar()
    const fieldUV = uv().mul(uniforms.size.sub(1)).add(0.5).div(uniforms.size)
    const h = fieldMap.sample(fieldUV).r.mul(255).sub(128).div(320)
    // Still sheet until contact. Wake height is the only displacement.
    point.y.assign(h)
    vertexStage(pointV.assign(point))
    vertexStage(fieldUVV.assign(fieldUV))
    return point
  })()

  material.fragmentNode = Fn(() => {
    const point = pointV
    const fieldUV = fieldUVV
    const p = point.xz
    const eye = cameraPosition.sub(point)
    const distanceToEye = tslLength(eye)
    const view = eye.div(distanceToEye)
    const wake = fieldMap.sample(fieldUV)
    const calm = uniforms.calm
    const disturbed = float(1).sub(calm)
    // Wake slope only after the ski hits. A repeating ripple field reads as a
    // stamped pattern and breaks the start-camera mirror.
    const slope = wake.gb.mul(255).sub(128).div(170).mul(disturbed).toVar()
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
    const radius = d
    const ring = sin(radius.mul(17).sub(uniforms.time.mul(5.7)))
    const ripple = float(1).sub(smoothstep(0.48, 1.68, radius)).mul(disturbed)
    slope.addAssign(buoy.div(max(0.25, d)).mul(ring.mul(ripple).mul(0.054)))
    const normal = normalize(vec3(slope.x.negate(), 1, slope.y.negate()))
    const facing = clamp(dot(normal, view), 0, 1)
    const ray = reflect(view.negate(), normal)
    const transmitted = refract(view.negate(), normal, 0.75)

    const bank = float(HALF_WIDTH).sub(abs(p.x))
    const lip = min(p.y.negate().sub(ENTRY), float(EXIT).add(p.y))
    const edge = max(0, min(bank, lip))
    const depth = float(0.67).add(float(1.95).mul(smoothstep(0, 5, min(lip, bank.mul(1.75)))))
    const floorXZ = p.add(transmitted.xz.mul(depth.div(max(0.45, transmitted.y.negate()))))
    const pebbles = detailTex.sample(floorXZ.mul(0.251)).a
    const pools = detailTex.sample(floorXZ.mul(0.024)).a
    // Quiet bed. Animated caustic webs stamp the same pattern over the pool.
    const bed = mix(vec3(0.18, 0.42, 0.44), vec3(0.52, 0.7, 0.62), pebbles)
      .mul(float(0.42).add(pools.mul(0.38)))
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
          const screenNdc = clip.xy.div(max(0.05, clip.w))
          const screenAt = vec2(
            screenNdc.x.mul(0.5).add(0.5),
            flipScreenY ? float(0.5).sub(screenNdc.y.mul(0.5)) : screenNdc.y.mul(0.5).add(0.5),
          )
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
          flipY: flipScreenY,
        })
        reflection.assign(mix(reflection, hit.rgb, hit.a.mul(uniforms.ssrWeight).mul(occlude)))
      })
    }
    // Still pond: planar capture mirrors houses, flags, ridges, and buoys.
    // SSR alone misses on the flat start sheet and leaves a pale wash.
    const mirrorClip = uniforms.projection.mul(vec4(p.x, 0, p.y, 1))
    const mirrorNdc = mirrorClip.xy.div(max(0.05, mirrorClip.w))
    // WebGPU stores the planar target with v=0 at the top. The true-mirror
    // capture keeps sky, mountains, and the course in the lower half, so the
    // pond sample flips V. Unflipped UVs land on the clipped black half and
    // the near sheet goes dark.
    const mirrorV = flipScreenY
      ? float(0.5).sub(mirrorNdc.y.mul(0.5))
      : float(0.5).add(mirrorNdc.y.mul(0.5))
    const wobbleY = slope.y.mul(0.21).add(point.y.mul(0.045))
    const mUV = vec2(float(0.5).add(mirrorNdc.x.mul(0.5)), mirrorV)
      .add(
        clamp(
          vec2(slope.x.mul(0.044), flipScreenY ? wobbleY.negate() : wobbleY),
          vec2(-0.08),
          vec2(0.08),
        ),
      )
      .toVar()
    if (mode === 'ssr' || mode === 'planar') {
      If(uniforms.weight.greaterThan(0), () => {
        const margin = min(mUV, float(1).sub(mUV))
        const visible = smoothstep(0, 0.046, min(margin.x, margin.y))
        const planarMix = visible.mul(uniforms.weight).mul(mode === 'ssr' ? mix(float(0.42), float(1), calm) : float(1))
        reflection.assign(mix(reflection, reflectedMap.sample(mUV).rgb, planarMix))
      })
    }

    // Exact air↔water Fresnel (shader-skills water.glsl) — replaces Schlick power fit.
    const fresnel = fresnelDielectric(facing, ETA_AIR, ETA_WATER)
    // Still water is a mirror: sky, mountains, and course. Body colour stays
    // in the steep near view; grazing lobby/approach keep the reflection.
    const mirrorMix = mix(fresnel, max(fresnel, float(1)), calm)
    const col = mix(water, reflection, mirrorMix).toVar()
    const sunPath = normalize(uniforms.sun.mul(vec3(1, 0.62, 1)))
    const slopeRough = mix(float(0.035), float(0.16), disturbed)
    const sunSpec = specularGGX(normal, view, sunPath, slopeRough, float(0.02))
    col.addAssign(vec3(1, 0.89, 0.68).mul(sunSpec.mul(mix(float(0.42), float(1.35), disturbed)).mul(disturbed)))
    col.addAssign(vec3(0.03, 0.14, 0.13).mul(max(0, point.y.mul(7.2))))
    col.assign(mix(col, col.mul(vec3(0.78, 0.9, 0.96)), max(0, point.y.negate().mul(5.4))))

    const shore = float(1).sub(smoothstep(0, 0.38, edge))
    const density = wake.a
      .mul(1.18)
      .mul(disturbed)
      .add(shore.mul(0.22).mul(disturbed))
      .add(ripple.mul(float(0.1).add(float(0.42).mul(float(1).sub(smoothstep(0.48, 0.62, radius))))))
      .toVar()
    const crest = max(point.y, 0).mul(4.4)
    density.addAssign(crest.add(max(0, ring).mul(ripple).mul(0.28)))
    const froth = smoothstep(0.08, 0.36, density)
    col.assign(mix(col, vec3(0.82, 0.94, 1), froth))
    const haze = float(1).sub(exp(distanceToEye.mul(distanceToEye).mul(-0.000011)))
    col.assign(mix(col, vec3(0.34, 0.56, 0.7), haze.mul(disturbed.mul(0.65).add(0.04))))
    const clear = uniforms.ski.w.mul(float(1).sub(smoothstep(0.93, 1.94, tslLength(p.sub(uniforms.ski.xy)))))
    // Fade shore alpha to true zero over the snow bed so no gray plane lip remains
    // (Mac 2be634b: 0.12 floor + overhang still read as a hard clip / gray border).
    const shoreFade = mix(
      smoothstep(float(-0.2), float(0.65), edge),
      smoothstep(float(-0.08), float(0.22), edge),
      calm,
    )
    // Rider and gates redraw after water, so the sheet can stay translucent
    // enough to read as water without ghosting the skier. Crash still opens a skim hole.
    const wetBody = mix(float(0.88).sub(clear.mul(0.34)), float(1), max(fresnel.mul(0.72), froth))
    const restBody = mix(float(0.96), float(1), max(mirrorMix, froth))
    const body = mix(wetBody, restBody, calm)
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
    trueMirror: true,
    // Match prior cadence: ultra ~every frame at 60 Hz; kvalitet/lav reuse colour.
    getInterval: () => (tier === 2 ? 0.012 : 0.046),
    getLimit: () => (tier === 2 ? 1024 : 768),
  })
  return {
    target: pass.target,
    update(time) {
      const h = camera.position.y
      uniforms.weight.value = tier > 0 && h > 0 ? 1 : 0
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
export function createWater(scene, { renderer, camera, sky, sun, tier = 1, api, backend, mobile = false }) {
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
    calm: uniform(1),
  }
  const geometry = new T.PlaneGeometry(width, length, field.cols - 1, field.rows - 1)
  geometry.rotateX(-Math.PI / 2)
  // Plane is longer than ENTRY…EXIT by lengthPad on each end; keep the pool centred.
  geometry.translate(0, 0, -(ENTRY + EXIT) / 2)
  const surface = new T.Mesh(geometry, buildWaterMaterial(uniforms, { reflection, flipScreenY: useGpu }))
  surface.name = 'pondWater'
  surface.renderOrder = -5
  scene.add(surface)
  // Planar fill for kvalitet/ultra still water. Ytelse stays sky-only.
  const mirror =
    reflection === 'planar' || reflection === 'ssr'
      ? mirrorPass(scene, surface, uniforms, renderer, camera, tier)
      : null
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
    window.__LOMMEHOPP_WATER__ = { reflection, useSsr, tier, compact: Boolean(mobile) }
  }

  let lastTick = 0,
    lastX = 0,
    lastS = 0
  let lastRun = null
  let lastSimTime = 0
  const stride = HZ / 60
  function reflectionWeights() {
    const h = camera.position.y
    // Lobby sits near y≈19. The old 11–21 fade dropped SSR under the 0.45
    // sample gate, so start water never mirrored the course.
    return pondReflectionWeights({
      tier,
      cameraY: h,
      compact: mobile,
      calm: uniforms.calm.value,
    })
  }
  function reset() {
    field.reset()
    mirror?.reset()
    scheduled?.reset()
    lastTick = lastX = lastS = 0
    uniforms.calm.value = 1
  }
  function update(r, time) {
    if (r.tick < lastTick) reset()
    lastRun = r
    lastSimTime = time
    uniforms.time.value = time
    uniforms.calm.value = pondWaterCalm(r)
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
    const w = reflectionWeights()
    uniforms.ssrWeight.value = useSsr ? w.ssr : 0
    if (mirror) timePass('mirror', () => mirror.update(time))
    else uniforms.weight.value = 0
  }
  /**
   * Opaque scene → cropped blit → water/spray overlay (soft depth via SSR buffer).
   * Compact still water skips the opaque SSR capture and keeps this overlay so
   * the lobby sheet still draws over the submerged snow bed.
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
    const drawCheapPicture = () => {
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
    if (!useSsr || !scheduled || !opaque) {
      return drawCheapPicture()
    }

    if (uniforms.ssrWeight.value > 0) {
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
    }

    if (
      pondWaterPicturePath({
        useSsr,
        ssrWeight: uniforms.ssrWeight.value,
        hasCapture: Boolean(opaque.hasCapture),
      }) === 'cheap'
    ) {
      return drawCheapPicture()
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
