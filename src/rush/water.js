import * as T from 'three/webgpu'
import {
  Fn,
  If,
  int,
  float,
  vec2,
  vec3,
  vec4,
  mat2,
  mat3,
  uniform,
  texture,
  textureSize,
  textureLevel,
  attribute,
  varying,
  positionLocal,
  cameraPosition,
  modelViewMatrix,
  cameraViewMatrix,
  uv,
  instanceIndex,
  frontFacing,
  mix,
  max,
  min,
  abs,
  clamp,
  smoothstep,
  exp,
  pow,
  sin,
  cos,
  atan,
  length,
  normalize,
  reflect,
  refract,
  dot,
  sqrt,
  select,
  step,
  sign,
  fract,
  dFdx,
  dFdy,
  transpose,
  Discard,
  inversesqrt,
} from 'three/tsl'
import { billboardGeometry, billboardVertex, particleCenter } from '../gpu/billboards.js'
import { aeratedWater, sprayFootprint, spraySection, waterBead } from '../gpu/water-contact.js'
import { fresnelDielectric, ETA_AIR, ETA_WATER } from '../gpu/optics.js'
import { drift, spectrum, strength } from './waves.js'
import { fb3, heightFog, valueNoise, valueNoiseD } from '../gpu/noise.js'
import { makePlanarMirrorPass } from '../gpu/planar-mirror.js'

// World units are metres. Keep the swells in phase with the floating riders.
// Contact waves, foam and spray are functions of race time so a replay can seek.
const maxRiders = 12
const drops = 600
const R = mat2(0.8, 0.6, -0.6, 0.8)

function makeUniforms(daylight, course, mirror, fog) {
  const rim = Uint8Array.from({ length: 401 }, (_, i) =>
    Math.round((course.iceEdge(i * 0.5 - 100) - course.length) * 7),
  )
  const edge = new T.DataTexture(rim, rim.length, 1, T.RedFormat)
  edge.magFilter = edge.minFilter = T.LinearFilter
  edge.needsUpdate = true

  const impacts = Array.from({ length: maxRiders }, () => uniform(new T.Vector4()))
  const skims = Array.from({ length: maxRiders }, () => uniform(new T.Vector4()))
  const surge = Array.from({ length: maxRiders }, () => uniform(0))
  const travel = Array.from({ length: maxRiders }, () => uniform(0))
  const washout = Array.from({ length: maxRiders }, () => uniform(0))
  const bands = spectrum.map((b) => uniform(new T.Vector4(...b)))

  return {
    daylight: uniform(daylight),
    hazeColor: uniform(fog?.color ?? new T.Color(0xc1d3e8)),
    bands,
    iceRim: texture(edge),
    nearBank: texture((() => { const tex = new T.DataTexture(new Uint8Array([0,0,0,0]), 1, 1); tex.needsUpdate = true; return tex })()),
    localWeight: uniform(0),
    mirrorMatrix: uniform(new T.Matrix4()),
    seconds: uniform(0),
    count: uniform(0),
    skimCount: uniform(0),
    washout,
    skims,
    impacts,
    surge,
    travel,
    lip: uniform(course.length),
    mirrored: texture(mirror ?? (() => { const tex = new T.DataTexture(new Uint8Array([0,0,0,0]), 1, 1); tex.needsUpdate = true; return tex })()),
    hasMirror: uniform(mirror ? 1 : 0),
    _edge: edge,
    _impacts: impacts.map((u) => u.value),
  }
}

// Match coastFragment's exponential atmosphere at the surface, 394 units
// below the baked eye. The first shoreline is a proxy for the rock behind it.
const seaDensity = 0.000149 * Math.exp(394 * 0.0028)

function reflectFjord(ray, blur, u, distance) {
  const mirrorMap = u.mirrored
  return Fn(([ray, blur]) => {
    const sky = mix(vec3(0.58, 0.73, 0.91), vec3(0.12, 0.31, 0.58), smoothstep(0, 0.85, ray.y)).toVar()
    If(dot(ray.xz, ray.xz).lessThan(1e-8), () => {
      sky.assign(vec3(0.12, 0.31, 0.58))
    }).Else(() => {
      const a = atan(ray.x, ray.z.negate()).div(3.6).add(0.5).toVar()
      If(u.hasMirror.greaterThan(0.5).and(a.greaterThan(0)).and(a.lessThan(1)), () => {
        const size = vec2(textureSize(mirrorMap, 0))
        const coastUV = vec2(a, float(0.5).div(size.y))
        const coast = textureLevel(mirrorMap, coastUV, 0).rg
        let range = max(50, dot(coast, vec2(256, 1)).mul(255 / 16))
        const du = float(1.5).div(size.x)
        const pair = textureLevel(mirrorMap, coastUV.sub(vec2(du, 0)), 0)
          .rg.add(textureLevel(mirrorMap, coastUV.add(vec2(du, 0)), 0).rg)
        range = mix(range, dot(pair, vec2(256, 1)).mul(255 / 32), 0.62)
        const elevation = atan(
          max(0, ray.y).add(clamp(float(394).sub(cameraPosition.y), 0, 394).div(range)),
          length(ray.xz),
        )
        const sampleUV = vec2(a.mul(size.x.sub(1)).add(0.5), float(1.75).add(elevation.mul(size.y.sub(1)))).div(
          size,
        )
        const lod = float(1).add(size.y.mul(blur)).log2()
        const hit = textureLevel(mirrorMap, sampleUV, lod)
        const land = hit.rgb.div(max(0.001, hit.a))
        const n = land.rg.mul(2).sub(1)
        const light = u.daylight.y.mul(sqrt(max(0, float(1).sub(dot(n, n))))).add(dot(n, u.daylight.xz))
        const rock = mix(vec3(0.043, 0.104, 0.18), vec3(0.28, 0.38, 0.48), smoothstep(-0.15, 0.7, light))
        const snow = mix(vec3(0.23, 0.39, 0.61), vec3(0.96, 0.93, 0.87), smoothstep(0, 0.48, light))
        let bank = mix(rock, snow, land.b)
        if (distance) {
          // The sea already integrates the eye-to-water leg below. Only
          // attenuate the remaining path, before sky coverage and Fresnel.
          const path = max(0, range.sub(distance))
          bank = mix(bank, u.hazeColor, heightFog(ray, path, float(seaDensity), float(0.0028)))
        }
        sky.assign(mix(sky, bank, hit.a.mul(smoothstep(0, 0.12, min(a, float(1).sub(a))))))
      })
    })
    return sky
  })(ray, blur)
}

function buildSeaMaterial(u) {
  const iceMap = u.iceRim
  const bankMap = u.nearBank
  const wp = varying(vec3(), 'seaWp')
  const waveSlope = varying(vec2(), 'seaSlope')

  const mat = new T.NodeMaterial()
  mat.side = T.DoubleSide
  // The course fog is tuned for trees, and masks virtually all reflected
  // light at the start gate. The sea handles air and underwater paths below.
  mat.fog = false

  mat.positionNode = Fn(() => {
    const p = positionLocal.toVar()
    const slope = vec2(0).toVar()
    const fade = float(1).sub(smoothstep(42, 125, length(p.sub(cameraPosition)))).toVar()
    If(fade.greaterThan(0), () => {
      for (let i = 0; i < spectrum.length; i++) {
        const b = u.bands[i]
        const phase = dot(p.xz, b.xy).sub(b.z.mul(u.seconds))
        const h = sin(phase)
        const steep = b.z.mul(b.z).mul(b.w).div(9.81)
        p.y.addAssign(fade.mul(b.w).mul(h.add(steep.mul(h.mul(h).sub(0.5)))))
        slope.addAssign(fade.mul(b.w).mul(b.xy).mul(cos(phase)).mul(float(1).add(float(2).mul(steep).mul(h))))
      }
      for (let i = 0; i < maxRiders; i++) {
        If(float(i).lessThan(u.count), () => {
          const hit = u.impacts[i]
          const d = length(p.xz.sub(hit.xy))
          If(d.lessThanEqual(14), () => {
            const t = hit.z
            const f = d.sub(float(1.45).mul(t)).div(float(0.62).add(float(0.24).mul(t)))
            p.y.addAssign(
              fade
                .mul(hit.w)
                .mul(0.14)
                .mul(min(1, t.mul(8)))
                .mul(exp(f.mul(f).negate().sub(float(0.65).mul(t))))
                .mul(sin(float(4.5).mul(d).sub(float(6.65).mul(t)))),
            )
          })
        })
      }
    })
    wp.assign(p)
    waveSlope.assign(slope)
    return p
  })()

  mat.fragmentNode = Fn(() => {
    const view = normalize(cameraPosition.sub(wp))
    const dist = length(cameraPosition.sub(wp))
    const p = wp.xz
    const foot = max(length(dFdx(p)), length(dFdy(p)))
    const fine = float(1).sub(smoothstep(0.018, 0.12, foot))
    const wind = R.mul(p)
    const gust = fb3(wind.mul(vec2(0.008, 0.019)).add(u.seconds.mul(vec2(-0.021, 0.047))))
    const wide = float(1).sub(smoothstep(2, 19, foot))
    const streak = valueNoiseD(wind.mul(vec2(0.031, 0.081)).add(vec2(gust, u.seconds.mul(0.078))))
    const slope = waveSlope.mul(float(1).sub(smoothstep(0.3, 1.8, foot))).toVar()
    slope.addAssign(streak.yz.mul(vec2(0.006, 0.009)).mul(wide))
    const shore = abs(p.y.add(u.lip)).toVar()
    const variance = float(0.00065)
      .add(float(0.0025).mul(gust).mul(gust))
      .add(float(0.002).mul(float(1).sub(fine)))
      .add(float(0.006).mul(smoothstep(0.09, 1, foot)))
      .toVar()
    const foam = float(0).toVar()
    const crest = smoothstep(0.016, 0.138, wp.y)
    const bank = shore.toVar()
    const texturePoint = wind.add(vec2(gust, streak.x).mul(0.4)).toVar()

    If(foot.lessThan(1), () => {
      const chop = valueNoiseD(texturePoint.mul(vec2(0.59, 1.62)).add(vec2(0.27, -0.8).mul(u.seconds)))
      const detail = valueNoiseD(
        R.mul(texturePoint).mul(vec2(3.27, 6.8)).add(vec2(-0.6, 1.8).mul(u.seconds)).add(chop.x),
      )
      const ripples = transpose(R)
        .mul(chop.yz.mul(vec2(0.016, 0.038)).mul(float(1).sub(smoothstep(0.12, 1, foot))))
        .add(transpose(R).mul(detail.yz.mul(vec2(0.014, 0.029)).mul(fine)))
      slope.addAssign(ripples.mul(float(0.43).add(float(0.92).mul(gust)).add(float(0.36).mul(crest))))
      texturePoint.addAssign(vec2(detail.x, chop.x).mul(0.09))
      If(shore.lessThan(48).and(abs(p.x).lessThan(100)), () => {
        const offset = iceMap.sample(vec2(p.x.mul(2).add(200.5).div(401), 0.5)).r.mul(255 / 7)
        bank.assign(abs(p.y.add(u.lip).add(offset)))
        const wash = float(1)
          .sub(smoothstep(0.03, float(0.42).add(float(0.95).mul(crest)), bank))
          .mul(float(0.38).add(float(0.42).mul(chop.x)).add(float(0.5).mul(crest)))
        foam.addAssign(wash.mul(float(1).sub(smoothstep(0.09, 0.6, foot))))
      })
    })

    If(shore.lessThan(84), () => {
      for (let i = 0; i < maxRiders; i++) {
        If(float(i).lessThan(u.skimCount), () => {
          const ski = u.skims[i]
          const trail = p.sub(ski.xy).toVar()
          If(ski.w.greaterThan(0).and(trail.y.greaterThanEqual(0)).and(trail.y.lessThanEqual(ski.w)), () => {
            const across = trail.x.add(ski.z.mul(trail.y))
            const wing = abs(across).sub(0.16).sub(float(0.28).mul(trail.y))
            const wake = float(1)
              .sub(smoothstep(0, float(0.21).add(float(0.058).mul(trail.y)), abs(wing)))
              .mul(float(1).sub(smoothstep(0, ski.w, trail.y)))
              .mul(float(1).sub(smoothstep(0.09, 0.6, foot)))
              .mul(u.washout[i])
              .mul(float(0.75).add(float(0.35).mul(streak.x)))
            foam.addAssign(wake)
            slope.addAssign(vec2(sign(across), -0.28).mul(wake).mul(0.15))
          })
        })
      }
      for (let i = 0; i < maxRiders; i++) {
        If(float(i).lessThan(u.count), () => {
          const hit = u.impacts[i]
          const delta = p.sub(hit.xy).toVar()
          If(dot(delta, delta).lessThanEqual(196), () => {
            const radius = length(delta)
            const age = hit.z
            const width = float(0.62).add(float(0.24).mul(age))
            const f = radius.sub(float(1.45).mul(age)).div(width)
            const env = exp(f.mul(f).negate().sub(float(0.65).mul(age))).mul(hit.w)
            const phase = float(4.5).mul(radius).sub(float(6.65).mul(age))
            const tilt = float(0.14)
              .mul(min(1, age.mul(8)))
              .mul(float(4.5).mul(cos(phase)).sub(float(2).mul(f).div(width).mul(sin(phase))))
            slope.addAssign(
              delta
                .div(max(radius, 0.08))
                .mul(env)
                .mul(tilt.add(float(0.1).mul(fine).mul(sin(float(18).mul(radius).sub(float(13.4).mul(age)))))),
            )
            const front = u.travel[i]
            const along = clamp(delta.y.negate().div(max(0.001, front)), 0, 1)
            const wake = delta.add(vec2(0, front.mul(along)))
            const trail = length(wake).div(float(0.29).add(float(0.4).mul(age)).add(float(0.15).mul(float(1).sub(along))))
            const ring = length(delta.add(vec2(0, min(1.45, age.mul(1.4)))).mul(vec2(1, 0.82)))
            const rim = ring.sub(0.5).sub(float(0.98).mul(age)).div(float(0.18).add(float(0.35).mul(age)))
            const returned = smoothstep(0.28, 0.91, age).mul(exp(rim.mul(rim).negate().sub(float(1.05).mul(age))))
            foam.addAssign(
              env
                .mul(0.57)
                .add(
                  float(0.81)
                    .mul(returned)
                    .add(float(0.52).add(float(0.73).mul(along)).mul(exp(trail.mul(trail).negate().sub(float(0.56).mul(age)))))
                    .mul(hit.w),
                ),
            )
          })
        })
      }
    })

    variance.addAssign(float(0.006).mul(min(1, foam)))
    const normal = normalize(vec3(slope.x.negate(), 1, slope.y.negate()))
    const r = reflect(view.negate(), normal)
    const facing = clamp(abs(dot(view, normal)), 0.001, 1)
    const F = fresnelDielectric(
      facing,
      select(frontFacing, float(ETA_AIR), float(ETA_WATER)),
      select(frontFacing, float(ETA_WATER), float(ETA_AIR)),
    )
    const sun = u.daylight
    const color = vec3(0).toVar()

    If(frontFacing, () => {
      const blur = float(0.52).mul(sqrt(variance)).add(float(0.024).mul(smoothstep(0.18, 1.3, foot)))
      const reflected = reflectFjord(r, blur, u, dist).toVar()
      If(u.localWeight.greaterThan(0).and(dist.lessThan(110)), () => {
        const proj = u.mirrorMatrix.mul(vec4(wp.x, 0, wp.z, 1))
        const mUV = proj.xy
          .div(proj.w)
          .mul(0.5)
          .add(0.5)
          .add(vec2(slope.x, slope.y.mul(1.7)).mul(0.18))
          .add(vec2(0, wp.y.mul(0.025)))
          // TSL uses top-left render-target UVs on both backends. Flip the
          // distorted projection or the bank reflection samples the empty half.
          .flipY()
          .toVar()
        const edge = min(mUV, float(1).sub(mUV))
        const visible = smoothstep(0, 0.055, min(edge.x, edge.y)).mul(float(1).sub(smoothstep(42, 110, dist)))
        reflected.assign(mix(reflected, bankMap.sample(mUV).rgb, visible.mul(u.localWeight)))
      })
      const depth = float(1.3).add(float(0.19).mul(shore)).add(float(0.21).mul(bank)).add(float(1.4).mul(streak.x))
      const path = depth.mul(float(1).add(inversesqrt(float(0.437).add(float(0.563).mul(facing).mul(facing)))))
      const transmission = exp(vec3(0.49, 0.155, 0.12).negate().mul(path))
      const deep = vec3(0.005, 0.058, 0.091).mul(float(0.68).add(float(0.55).mul(gust)).add(float(0.16).mul(wide).mul(streak.x)))
      color.assign(mix(deep, vec3(0.042, 0.205, 0.24), transmission))
      const backlight = max(0, dot(view.negate(), sun))
      color.addAssign(vec3(0.006, 0.097, 0.085).mul(crest).mul(float(0.35).add(backlight.mul(backlight))))
      color.assign(mix(color, reflected, F))
      // Resolve long wind lanes after the individual ripples become subpixel.
      // Reuse the chop field and its footprint filter in both split views.
      const lanes = gust.sub(0.5).add(streak.x.sub(0.5).mul(wide).mul(0.55))
      color.addAssign(vec3(0.06, 0.11, 0.145).mul(lanes).mul(smoothstep(110, 460, dist)))
      const halfRay = normalize(view.add(sun))
      const nH = max(0, dot(normal, halfRay))
      const nL = max(0, dot(normal, sun))
      const q = float(1).sub(nH.mul(nH).mul(float(1).sub(variance)))
      const D = variance.div(float(3.14159).mul(q).mul(q))
      const smith = float(0.5).div(
        max(
          0.001,
          nL
            .mul(sqrt(variance.add(float(1).sub(variance).mul(facing).mul(facing))))
            .add(facing.mul(sqrt(variance.add(float(1).sub(variance).mul(nL).mul(nL))))),
        ),
      )
      const halfFacing = max(0.001, dot(view, halfRay))
      const halfF = fresnelDielectric(halfFacing, ETA_AIR, ETA_WATER)
      color.addAssign(vec3(1, 0.9, 0.74).mul(1.8).mul(D).mul(smith).mul(nL).mul(halfF))
      // Match the fog on the distant dock at the waterline, easing back to
      // open-water visibility beyond the harbour. Leave close passes clear.
      const jetty = smoothstep(650, 1160, dist).mul(float(1).sub(smoothstep(0, 180, shore)))
      const haze = mix(sqrt(smoothstep(25, 4300, dist)), float(0.8), jetty)
      color.assign(mix(color, u.hazeColor, haze))
    }).Else(() => {
      const transmitted = refract(view.negate(), normal.negate(), 1.333)
      const sky = reflectFjord(transmitted, float(0.018), u)
      const shaft = max(0, dot(transmitted, sun))
      const light = sky.mul(vec3(0.61, 0.96, 1.19)).add(vec3(0.54, 0.87, 0.94).mul(pow(shaft, 45)))
      const dark = vec3(0.004, 0.066, 0.098).mul(float(0.95).add(float(0.36).mul(r.y)).add(float(0.12).mul(streak.x)))
      color.assign(mix(light, dark, F))
      const clear = exp(dist.negate().mul(vec3(0.38, 0.133, 0.082)))
      color.assign(mix(vec3(0.004, 0.101, 0.166), color, clear))
    })

    If(foam.greaterThan(0.02), () => {
      const eddy = texturePoint.add(vec2(0.07, -0.28).mul(u.seconds)).add(waveSlope.mul(0.85))
      const lace = fb3(eddy.mul(vec2(4, 7)).add(streak.xx.mul(0.36)))
      const bubbles = mix(float(0.5), valueNoise(eddy.mul(52)), float(1).sub(smoothstep(0.005, 0.027, foot)))
      const froth = smoothstep(0.28, 0.88, foam.add(lace).sub(0.52).add(float(0.28).mul(bubbles.sub(0.5))))
      color.assign(aeratedWater(color, froth, bubbles, vec3(0.58, 0.78, 0.84)))
    })

    return vec4(color, 1)
  })()

  return mat
}

function crownPool(u) {
  const geometry = new T.PlaneGeometry(1, 1, 80, 6)
  const sheet = varying(vec3(), 'crownSheet')
  const fadeV = varying(float(), 'crownFade')
  const mat = new T.NodeMaterial()
  mat.transparent = true
  mat.depthWrite = false
  mat.side = T.DoubleSide

  mat.positionNode = Fn(() => {
    const id = instanceIndex
    const hit = vec4(0).toVar()
    const surgeAmt = float(0).toVar()
    // Unroll instance lookup — TSL cannot index dynamic uniform arrays by node.
    for (let i = 0; i < maxRiders; i++) {
      If(id.equal(int(i)), () => {
        hit.assign(u.impacts[i])
        surgeAmt.assign(u.surge[i])
      })
    }
    const t = clamp(hit.z.div(0.69), 0, 1)
    hit.w.mulAssign(float(1).add(surgeAmt.mul(smoothstep(0, 0.45, t))))
    const a = uv().x.mul(6.2831853).add(hit.x.mul(1.73))
    const crest = sin(float(11).mul(a).add(float(1.4).mul(sin(float(3).mul(a)))))
      .mul(0.25)
      .add(float(0.21).mul(cos(float(7).mul(a))))
      .add(float(0.1).mul(sin(float(19).mul(a))))
    const rim = uv().y
    const radius = float(0.17)
      .add(float(0.96).mul(sqrt(t)))
      .add(float(0.83).mul(rim).mul(rim).mul(t))
      .add(float(0.16).mul(crest))
      .mul(sqrt(hit.w))
    const pos = hit.xy.add(radius.mul(vec2(cos(a), sin(a).mul(1.12)))).sub(vec2(0, t.mul(1.19)))
    const lift = float(4).mul(t).mul(float(1).sub(t)).mul(hit.w).mul(float(0.64).add(crest.mul(0.76)))
    const h = mix(float(-0.15), lift, rim)
    sheet.assign(vec3(cos(a), sin(a), rim))
    fadeV.assign(float(1).sub(smoothstep(0.43, 1, t)).mul(smoothstep(0, 0.09, t)))
    return vec3(pos.x, h, pos.y)
  })()

  mat.fragmentNode = Fn(() => {
    // Circular coordinates keep the lace seamless across the closing
    // triangle. As the crown expands the thinning membrane opens holes.
    const rim = sheet.z
    const p = sheet.xy.mul(rim.mul(5).add(8))
    const fold = valueNoiseD(p)
    const lace = fold.x.add(valueNoise(p.mul(3).add(fold.x)).mul(0.35))
    const alpha = fadeV.mul(smoothstep(0.24, 0.61, lace.sub(rim.mul(0.28))))
    const foam = smoothstep(0.68, 0.99, rim).add(lace.mul(0.35)).saturate()
    const glint = smoothstep(0.36, 1.12, dot(fold.yz, u.daylight.xz))
    const body = mix(vec3(0.08, 0.31, 0.41), vec3(0.88, 0.97, 1), foam)
    const film = body.add(vec3(0.55, 0.72, 0.83).mul(glint))
    If(alpha.lessThan(0.001), () => {
      Discard()
    })
    return vec4(film, alpha.mul(float(0.48).add(float(0.34).mul(foam))))
  })()

  const mesh = new T.InstancedMesh(geometry, mat, maxRiders)
  mesh.frustumCulled = false
  return mesh
}

function sprayPool(u) {
  const velocities = [],
    slots = [],
    delays = []
  let seed = 7331, jet = 0, shed = 0
  const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
  for (let i = 0; i < maxRiders * drops; i++) {
    if (i % drops === 0) seed = 7331
    // Crown beads leave in short ligaments. Their neighbouring launch
    // angles stay correlated while gravity pulls the leading tips apart.
    const crown = i % 2 !== 0
    if (i % 8 === 0) {
      jet = random() * Math.PI * 2
      shed = random() * 0.19
    }
    const a = crown ? jet + (random() - 0.5) * 0.12 : random() * Math.PI * 2
    const v = crown ? 1.5 + 0.35 * random() : 0.37 + random() * 2.9
    const vy =
      i % 4 === 0
        ? -1.6 - 2.3 * random()
        : crown
          ? 4.05 + 0.4 * random() - 0.12 * (i % 8) + 0.65 * Math.cos(7 * a)
          : 1.85 + random() * 6.1
    velocities.push(v * Math.cos(a), vy, v * Math.sin(a) - 1.34)
    slots.push(Math.floor(i / drops))
    delays.push(crown ? shed + (i % 8) * 0.008 : random() * 0.25)
  }
  const geometry = billboardGeometry({
    particleCenter: new T.InstancedBufferAttribute(new Float32Array(velocities), 3),
    slot: new T.InstancedBufferAttribute(new Float32Array(slots), 1),
    delay: new T.InstancedBufferAttribute(new Float32Array(delays), 1),
  })

  const slotAttr = attribute('slot', 'float')
  const delayAttr = attribute('delay', 'float')
  const opacityV = varying(float(), 'sprayOp')
  const bubbleV = varying(float(), 'sprayBubble')

  const streakV = varying(vec2(), 'sprayStreak')
  const mat = new T.NodeMaterial()
  mat.transparent = true
  mat.depthWrite = false
  mat.fog = false
  mat.vertexNode = Fn(() => {
    // Each instance stores its launch velocity in particleCenter.
    const velocity = particleCenter
    const hit = vec4(0).toVar()
    const surgeAmt = float(0).toVar()
    for (let i = 0; i < maxRiders; i++) {
      If(slotAttr.equal(float(i)), () => {
        hit.assign(u.impacts[i])
        surgeAmt.assign(u.surge[i])
      })
    }
    const age = hit.z.sub(delayAttr)
    const lift = surgeAmt.mul(smoothstep(0.04, 0.21, delayAttr))
    hit.w.mulAssign(float(1).add(lift))
    const bubble = step(velocity.y, 0)
    bubbleV.assign(bubble)
    const vy = velocity.y.mul(sqrt(hit.w))
    const speed = exp(max(0, age).mul(-0.73))
    const offset = velocity.xz.mul(float(0.17).add(hit.w.mul(float(1).sub(speed)).div(0.73))).toVar()
    const y = age.mul(vy.sub(float(4.905).mul(age))).toVar()
    If(bubble.greaterThan(0.5), () => {
      offset.mulAssign(float(0.26).add(float(0.43).mul(age)))
      offset.y.subAssign(float(1.75).mul(float(1).sub(exp(max(0, age).mul(-7)))))
      y.assign(age.mul(vy.add(age.mul(2.4))))
    })
    const alive = step(0, age).mul(step(0, y.mul(float(1).sub(float(2).mul(bubble)))))
    opacityV.assign(alive.mul(float(1).sub(smoothstep(1.1, 2.1, age))))
    const center = vec3(hit.x.add(offset.x), y, hit.y.add(offset.y))
    const mv = modelViewMatrix.mul(vec4(center, 1))
    const depth = max(0.18, mv.z.negate())
    // Project the velocity of the moving droplet over half a frame.
    const drag = hit.w.mul(speed)
    const v = mat3(modelViewMatrix).mul(vec3(velocity.x.mul(drag), vy.sub(age.mul(9.81)), velocity.z.mul(drag)))
    const size = float(0.006).add(float(0.033).mul(pow(fract(delayAttr.mul(85)), 2)))
    const pixels = sprayFootprint(mv, depth, v, bubble.oneMinus().div(120), size, 0.094, streakV)
    return billboardVertex(center, clamp(pixels, 1, 48).mul(alive))
  })()
  mat.fragmentNode = Fn(() => {
    const section = spraySection(streakV)
    const bead = waterBead(section, {
      pool: vec3(0.095, 0.35, 0.44),
      mist: vec3(0.73, 0.9, 1),
      rim: vec3(0.92, 0.98, 1),
      glint: vec3(1, 0.96, 0.89),
    }, float(0.74))
    const rim = smoothstep(0.15, 0.75, section.r2)
    const opacity = mix(bead.a, rim.add(0.23), bubbleV)
    const alpha = float(0.94).sub(section.extent.mul(0.34)).mul(opacityV)
      .mul(smoothstep(0.46, 1, section.r2).oneMinus()).mul(opacity)
    return vec4(bead.rgb, min(1, alpha))
  })()

  const spray = new T.Mesh(geometry, mat)
  spray.frustumCulled = false
  return spray
}

function underwaterTint(u) {
  const rayV = varying(vec3(), 'tintRay')
  const uvV = varying(vec2(), 'tintUV')
  const lensScale = uniform(new T.Vector2(1, 1))
  const lensShift = uniform(new T.Vector2())
  const mat = new T.NodeMaterial()
  mat.transparent = true
  mat.depthWrite = false
  mat.depthTest = false

  // Clip space, independent of the finish's world position and scene fog.
  mat.fog = false
  mat.vertexNode = Fn(() => {
    uvV.assign(uv())
    const lens = positionLocal.xy.add(lensShift).div(lensScale)
    rayV.assign(transpose(mat3(cameraViewMatrix)).mul(vec3(lens, -1)))
    return vec4(positionLocal.xy, 0, 1)
  })()

  mat.fragmentNode = Fn(() => {
    const v = normalize(rayV)
    const sun = refract(u.daylight.negate(), vec3(0, 1, 0), 1 / 1.333).negate()
    const origin = cameraPosition.xz.sub(cameraPosition.y.mul(sun.xz).div(sun.y))
    const stepXZ = v.xz.sub(v.y.mul(sun.xz).div(sun.y))
    const driftAmt = u.seconds.mul(vec2(-0.14, 0.21))
    const rays = float(0.57)
      .mul(fb3(origin.add(stepXZ.mul(1.6)).mul(2.7).add(driftAmt)))
      .add(float(0.43).mul(fb3(origin.add(stepXZ.mul(2.1)).mul(2.7).add(driftAmt))))
    const shafts = smoothstep(0.4, 0.87, rays).mul(smoothstep(-0.2, 0.8, dot(v, sun)))
    const vignette = length(uvV.sub(0.5))
    const col = mix(vec3(0.003, 0.135, 0.256), vec3(0.026, 0.45, 0.57), smoothstep(-0.72, 0.65, v.y))
    const submerged = smoothstep(0, 0.24, cameraPosition.y.negate())
    const opacity = float(0.1).add(vignette.mul(0.31)).mul(submerged)
    return vec4(col.add(vec3(0.07, 0.23, 0.25).mul(shafts)), opacity)
  })()

  const tint = new T.Mesh(new T.PlaneGeometry(2, 2), mat)
  tint.name = 'underwaterTint'
  tint.frustumCulled = false
  tint.renderOrder = 100
  tint.onBeforeRender = (renderer, scene, camera) => {
    const e = camera.projectionMatrix.elements
    lensScale.value.set(e[0], e[5])
    lensShift.value.set(e[8], e[9])
  }
  return tint
}

function deepHorizon() {
  const upV = varying(float(), 'deepUp')
  const mat = new T.NodeMaterial()
  mat.side = T.BackSide
  mat.positionNode = Fn(() => {
    upV.assign(positionLocal.y.div(8))
    return select(
      cameraPosition.y.greaterThan(0.16),
      vec3(2, 2, 2),
      cameraPosition.add(positionLocal),
    )
  })()
  mat.fragmentNode = Fn(() =>
    vec4(mix(vec3(0.002, 0.026, 0.068), vec3(0.006, 0.105, 0.137), smoothstep(-0.68, 0.27, upV)), 1),
  )()
  const deep = new T.Mesh(new T.SphereGeometry(8, 24, 16), mat)
  deep.frustumCulled = false
  return deep
}

// The camera can follow a skim well past the ice. Keep the 2π / 4.5
// impact wave sampled at least twice per period across the finish lanes
// and out to 78 units past the pier. Trade columns for rows at the same
// triangle count, stretching to the original boundaries outside the bay.
export function seaGrid(lip, near, coarse = false) {
  const [cols, rows] = !near ? [176, 76] : coarse ? [272, 160] : [374, 224]
  const geo = new T.PlaneGeometry(2, 2, cols, rows)
  const p = geo.attributes.position
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      z = -p.getY(i)
    if (near) p.setXYZ(i, 83 * x + 5009 * x ** 45, 0, -lip - 42 + 48 * z + (z > 0 ? 1110 : 4968) * z ** 43)
    else p.setXYZ(i, 92 * x + 5000 * x ** 35, 0, -lip - 21 + 37 * z + (z > 0 ? 1100 : 5000) * z ** 21)
  }
  return geo
}

export function createWater(scene, course, daylight, tier = 1) {
  let mirror
  let snowfall
  scene.traverse((o) => {
    if (o.name === 'Snowfall') snowfall = o
    if (o.material?.mirrored) mirror = o.material.mirrored
    else if (o.material?.uniforms?.mirrored) mirror = o.material.uniforms.mirrored.value
  })
  const u = makeUniforms(daylight, course, mirror, scene.fog)
  const coarse = matchMedia('(pointer:coarse)').matches

  const farGrid = seaGrid(course.length, false)
  const nearGrid = seaGrid(course.length, true, coarse)
  const sea = new T.Mesh(farGrid, buildSeaMaterial(u))
  sea.renderOrder = 5
  const spray = sprayPool(u)
  const crowns = crownPool(u)
  const tint = underwaterTint(u)
  const deep = deepHorizon()
  const surfaces = [sea, spray, crowns, tint, deep]
  scene.add(...surfaces)

  // Cache named FX so the mirror pass does not re-traverse the scene.
  let sparks
  let wisps
  const fallback = u.nearBank.value
  const base = coarse ? [256, 320, 384][tier] : [320, 480, 640][tier]
  const pass = makePlanarMirrorPass({
    scene,
    getHide() {
      sparks ??= scene.getObjectByName('railSparks')
      wisps ??= scene.getObjectByName('slipstream')
      return [...surfaces, sparks, wisps, snowfall]
    },
    getInterval: () => (tier === 2 ? (coarse ? 0.028 : 0.016) : tier === 1 ? 0.033 : 0.05),
    getLimit: () => base * (0.55 + 0.45 * u.localWeight.value),
    sizeStep: 32,
  })

  function reflectNear(renderer, camera, time) {
    const h = camera?.position.y
    u.localWeight.value = h > 0 ? 1 - T.MathUtils.smoothstep(h, 7, 16) : 0
    pass.update(renderer, camera, time, {
      weight: u.localWeight.value,
      projectionMatrix: u.mirrorMatrix.value,
      textureUniform: u.nearBank,
    })
  }
  return {
    // The shelf is visible in the live water mirror. Share only the
    // precomputed coast and sky estimate, never the active render target.
    reflectBank: (ray, blur, distance) => reflectFjord(ray, blur, u, distance),
    releaseMirrors() {
      u.nearBank.value = fallback
      pass.releaseViews()
    },
    update(riders, time, renderer, camera) {
      tint.visible = camera?.position.y < 0
      sea.geometry = camera?.position.y < 126 ? nearGrid : farGrid
      reflectNear(renderer, camera, time)
      u.seconds.value = time
      let n = 0,
        skimming = 0
      for (const r of riders) {
        const age = time - r.finish / 1000
        if ((r.skim || (r.wake && age >= 0 && age < 1.25)) && skimming < maxRiders) {
          const length = r.wake ?? Math.min(10, r.s - r.skim)
          u.skims[skimming].value.set(r.x, -(r.finishS ?? r.s), Math.tan(r.yaw), length)
          u.washout[skimming++].value = r.skim ? 1 : 1 - age / 1.25
        }
        if (r.finish == null || n === maxRiders) continue
        if (age < 0 || age >= 6) continue

        let lift = 0
        if (age < 2.1) {
          for (const other of riders) {
            if (other === r || other.finish == null) continue
            const lag = r.finish - other.finish
            if (lag < 0 || lag > 850) continue
            const distance = Math.hypot(
              (r.finishX ?? r.x) - (other.finishX ?? other.x),
              (r.finishS ?? r.s) - (other.finishS ?? other.s),
            )
            lift += 0.54 * Math.max(0, 1 - distance / 7) * (1 - lag / 850)
          }
        }
        u.surge[n].value = Math.min(0.62, lift)
        u.travel[n].value = drift(r, age)
        u.impacts[n++].value.set(r.finishX ?? r.x, -(r.finishS ?? r.s), age, strength(r))
      }
      u.skimCount.value = skimming
      u.count.value = n
      spray.geometry.instanceCount = n * drops
      spray.visible = n > 0 && u._impacts.some((hit, i) => i < n && hit.z < 2.35)
      crowns.count = n
      crowns.visible = n > 0 && u._impacts.some((hit, i) => i < n && hit.z < 0.69)
    },
    dispose() {
      nearGrid.dispose()
      farGrid.dispose()
      crowns.dispose()
      u._edge.dispose()
      pass.dispose()
      fallback.dispose()
      for (const mesh of surfaces) {
        scene.remove(mesh)
        mesh.material.dispose()
        if (mesh !== sea) mesh.geometry.dispose()
      }
    },
  }
}
