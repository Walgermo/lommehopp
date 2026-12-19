import * as T from 'three/webgpu'
import {
  Fn,
  Loop,
  If,
  Break,
  float,
  int,
  bool,
  vec2,
  vec3,
  vec4,
  mat2,
  mat4,
  uniform,
  texture,
  uv,
  screenCoordinate,
  positionView,
  mix,
  max,
  min,
  abs,
  dot,
  length,
  normalize,
  smoothstep,
  exp,
  pow,
  floor,
  fract,
  sin,
  cos,
  clamp,
  select,
  step,
  all,
  lessThan,
  greaterThan,
} from 'three/tsl'
import { makeEdgeSpray } from './edge-spray.js'
import { makeShaderQuad } from './gpu/shader-quad.js'
import { volumeSunTint } from './gpu/architectural-light.js'
import {
  beginDepthlessSkyCapture,
  endDepthlessSkyCapture,
  hideSkyDomeAtmosphere,
} from './gpu/atmosphere-pass.js'
import { makeViewZPass } from './gpu/view-z.js'
import { primeDepthAttachment } from './gpu/metal-depth-stencil.js'

// Rolling, world-aligned bed. Split 16-bit local elevation into two
// channels for bilinear filtering even on devices without float filtering.
function hollowMap(terrain) {
  const w = 64,
    data = new Uint8Array(w * w * 4)
  const tex = new T.DataTexture(data, w, w)
  tex.magFilter = tex.minFilter = T.LinearFilter
  const origin = new T.Vector3(Infinity, 0, 0)
  function sample(x, s) {
    x = 32 * Math.round(x / 32)
    s = 32 * Math.round(s / 32)
    if (origin.x === x && origin.z === s) return
    const h = terrain.height
    origin.set(x, h(x, s), s)
    for (let j = 0; j < w; j++)
      for (let i = 0; i < w; i++) {
        const a = x + i * 2 - 63,
          b = s + j * 2 - 63
        const y = h(a, b),
          k = (j * w + i) * 4
        const code = T.MathUtils.clamp(Math.round((y - origin.y + 128) * 255), 0, 65535)
        data[k] = code >> 8
        data[k + 1] = code & 255
        const curve = (h(a, b - 7) + h(a, b + 7) + h(a - 7, b) + h(a + 7, b)) * 0.25 - y
        data[k + 2] = Math.round(255 * T.MathUtils.smoothstep(curve, 0.025, 0.72))
        data[k + 3] = Math.round(255 * T.MathUtils.smoothstep(-curve, 0.055, 0.84))
      }
    tex.needsUpdate = true
  }
  return { tex, origin, sample }
}

const hash2 = Fn(([p]) => fract(float(52.982).mul(fract(dot(p, vec2(0.06711056, 0.00583715))))))

const valueNoise = Fn(([p]) => {
  const i = floor(p)
  const f = fract(p)
  const u = f.mul(f).mul(float(3).sub(f.mul(2)))
  const a = hash2(i)
  const b = hash2(i.add(vec2(1, 0)))
  const c = hash2(i.add(vec2(0, 1)))
  const d = hash2(i.add(vec2(1, 1)))
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y)
})

function meterFragment(u) {
  return Fn(() => {
    const l = float(0).toVar()
    Loop({ start: int(0), end: int(5), type: 'int', condition: '<' }, ({ i: j }) => {
      Loop({ start: int(0), end: int(7), type: 'int', condition: '<' }, ({ i }) => {
        const sampleUV = vec2(0.14, 0.14).add(vec2(float(i).mul(0.12), float(j).mul(0.18)))
        l.addAssign(float(0.024).add(dot(u.frame.sample(sampleUV).rgb, vec3(0.2126, 0.7152, 0.0722))).log())
      })
    })
    const gain = clamp(pow(mix(float(0.495), float(0.113), u.night).div(exp(l.div(35))), 0.27), 0.86, 1.22)
    return vec4(mix(u.history.sample(vec2(0.5)).r, gain.mul(0.5), u.adapt), 0, 0, 1)
  })()
}

function shaftsFragment(u) {
  return Fn(() => {
    const tex = uv()
    // Packed linear view-Z (colour R) — never a DepthTexture (Metal LOM-29).
    const viewZ = u.viewZ.sample(tex).x
    const deviceZ = select(
      viewZ.lessThan(0.001),
      float(1),
      float(1)
        .sub(float(0.08).div(max(viewZ, float(0.08))))
        .div(float(1).sub(float(0.08).div(5700))),
    )
    const hit = u.inverseVP.mul(vec4(tex.mul(2).sub(1), deviceZ.mul(2).sub(1), 1))
    const ray = hit.xyz.div(hit.w).sub(u.origin).toVar()
    const farD = min(length(ray), select(u.night.greaterThan(0.5), float(21), float(38)))
    ray.assign(normalize(ray))
    const jitter = fract(float(52.982).mul(fract(dot(screenCoordinate.xy, vec2(0.06711056, 0.00583715)))))
    const count = select(u.quality.greaterThan(1.5), int(18), int(9))
    const stride = farD.div(float(count))
    const fog = vec3(0).toVar()
    const tr = float(1).toVar()
    const scatter = float(0.0024).add(u.weather.x.mul(0.002))
    const g = float(0.71)
    const g2 = g.mul(g)
    const muAxis = dot(ray, u.axis)
    const xPhase = max(0.001, float(1).add(g2).sub(g.mul(2).mul(muAxis)))
    const alignment = float(1).sub(g2).div(xPhase.sqrt().mul(float(12.56637).mul(xPhase)))

    Loop({ start: int(0), end: int(18), type: 'int', condition: '<' }, ({ i }) => {
      If(i.equal(count), () => {
        Break()
      })
      const p = u.origin.add(ray.mul(float(i).add(jitter).mul(stride)))
      // No shadow DepthTexture compare — sampling it left depthStencil.format undefined on Metal.
      const lit = select(u.night.greaterThan(0.5), float(0), float(0.68))
      const extinction = float(0).toVar()
      extinction.assign(scatter)
      const light = vec3(0).toVar()
      light.assign(u.sunTint.mul(float(0.32).add(alignment.mul(3.7))).mul(lit))
      If(u.night.greaterThan(0.5), () => {
        const beamRay = p.sub(u.source).toVar()
        const d2 = max(0.055, dot(beamRay, beamRay))
        beamRay.mulAssign(d2.inverseSqrt())
        const cone = smoothstep(0.834, 0.988, dot(beamRay, u.axis))
        const mu = dot(ray, beamRay).negate()
        const hgNeg = float(1)
          .sub(float(0.1936))
          .div(max(0.001, float(1).add(0.1936).add(mu.mul(0.88))).pow(1.5).mul(12.56637))
        const hgPos = float(1)
          .sub(float(0.4356))
          .div(max(0.001, float(1).add(0.4356).sub(mu.mul(1.32))).pow(1.5).mul(12.56637))
        const hg = mix(hgNeg, hgPos, 0.73)
        light.assign(vec3(1, 0.902, 0.716).mul(min(8, lit.mul(cone).mul(100).mul(hg).div(d2))))
        extinction.assign(0.014)
      })
      const bed = u.hollows.sample(vec2(p.x, p.z.negate()).sub(u.bedCentre.xz).div(128).add(0.5))
      const gap = max(0, p.y.sub(u.bedCentre.y.add(dot(bed.rg, vec2(256, 1)).sub(128))))
      const adv = p.xz.add(u.windTime.mul(vec2(2.6, -0.77)))
      const bank = valueNoise(adv.mul(0.064).add(gap.mul(0.01)))
      const gust = float(0.5).add(float(0.5).mul(sin(u.windTime.mul(0.82).add(dot(p.xz, vec2(0.036, -0.013))))))
      const wisps = valueNoise(adv.mul(0.21).add(vec2(u.windTime.mul(0.32), gap.mul(0.34))))
      const density = smoothstep(0.37, 0.76, bank.mul(0.71).add(wisps.mul(0.29)))
      const pool = float(0)
        .add(float(0.12).add(bed.b.mul(0.88)).mul(exp(gap.mul(-0.46))).mul(float(0.016).add(u.weather.x.mul(0.037))).mul(density))
        .add(bed.a.mul(exp(gap.mul(-1.4))).mul(gust).mul(wisps).mul(0.023))
        .add(density.mul(0.003).mul(u.weather.x))
        .toVar()
      const fill = mix(vec3(0.51, 0.68, 0.91), vec3(0.038, 0.08, 0.17), max(u.night, u.weather.y.negate().mul(0.63)))
      light.assign(light.mul(extinction).add(pool.mul(fill).mul(float(0.74).add(lit.mul(0.36)))).div(extinction.add(pool)))
      extinction.addAssign(pool)
      const stepT = exp(stride.mul(extinction).negate())
      fog.addAssign(tr.mul(float(1).sub(stepT)).mul(light))
      tr.mulAssign(stepT)
    })

    const bloom = vec3(0).toVar()
    const a = vec2(1, 0).toVar()
    const spin = mat2(-0.737, 0.676, -0.676, -0.737)
    Loop({ start: int(0), end: int(10), type: 'int', condition: '<' }, ({ i }) => {
      a.assign(spin.mul(a))
      const v = u.frame.sample(tex.add(a.mul(float(1.8).add(float(i).mul(1.37))).div(u.resolution))).rgb
      bloom.addAssign(min(vec3(2), max(v.sub(0.81), vec3(0))).mul(0.018))
    })
    return vec4(fog.add(bloom), tr)
  })()
}

function lensPowder(u, tex, clip, ratio, col) {
  // Snow adheres to the outside of the lens. Keep the centre clean,
  // then let the larger clumps slip down as the finer spray melts.
  const snow = select(tex.x.lessThan(0.5), u.powder.x, u.powder.y)
  If(snow.greaterThan(0.006).and(abs(clip.x).greaterThan(0.49)), () => {
    const edge = smoothstep(0.49, 1.05, abs(clip.x))
    const drift = u.powder.z.mul(u.powder.z).mul(0.052)
    const at = tex.sub(vec2(0, drift)).mul(ratio)
    const dust = hash2(floor(at.mul(480)))
    const flakes = hash2(floor(at.mul(125)))
    const ice = mix(vec3(0.96, 0.985, 1), vec3(0.36, 0.46, 0.64), u.night)
    const cover = float(0).toVar()
    for (const size of [13, 43]) {
      const grid = at.mul(size)
      const cell = floor(grid)
      const seed = hash2(cell.mul(vec2(3.7, 17.1)))
      const centre = vec2(hash2(cell), hash2(cell.yx.add(4.7))).mul(0.56).add(0.22)
      const q = fract(grid).sub(centre)
      const radius = length(q.mul(vec2(1.23, 0.87))).add(dust.mul(0.1)).add(flakes.mul(0.105))
      const clump = float(1).sub(smoothstep(0.068, 0.39, radius)).mul(dust.mul(0.58).add(0.66))
      cover.addAssign(clump.mul(smoothstep(0.55, 0.84, seed)))
    }
    const haze = dust.mul(0.13).mul(edge)
    const weight = min(0.88, cover.mul(2.4).add(haze).mul(edge).mul(snow).mul(tex.y.add(0.52)))
    const shade = vec3(0.28, 0.4, 0.59).mul(float(1).sub(u.night.mul(0.66)))
    col.assign(mix(col, mix(shade, ice, smoothstep(0.12, 0.72, cover)), weight))
  })
}

function shutterFragment(u, freeride) {
  return Fn(() => {
    const tex = uv()
    const clip = tex.mul(2).sub(1)
    const ratio = vec2(u.aspect, 1)
    // Scene colour (*Atmosphere omitted from the depth RT) + depthless atmosphere.
    const sceneCol = u.frame.sample(tex).rgb
    // Packed linear view-Z colour (0 = sky/background). Never sample DepthTexture.
    const viewZ = u.viewZ.sample(tex).x
    const col = select(viewZ.lessThan(0.001), u.skyFrame.sample(tex).rgb, sceneCol).toVar()
    const d = select(viewZ.lessThan(0.001), float(5700), viewZ)
    const deviceZ = select(
      viewZ.lessThan(0.001),
      float(1),
      float(1)
        .sub(float(0.08).div(max(viewZ, float(0.08))))
        .div(float(1).sub(float(0.08).div(5700))),
    )
    const seed = hash2(screenCoordinate.xy)
    const angle = float(6.28318).mul(seed)
    const disk = vec2(cos(angle), sin(angle)).toVar()
    const spin = mat2(-0.737369, 0.67549, -0.67549, -0.737369)
    const then = u.backProject.mul(vec4(clip, deviceZ.mul(2).sub(1), 1))
    const travel = then.xy.div(max(then.w, 0.001)).sub(clip).mul(0.5)
    const dist = tex.sub(u.subject).mul(ratio)
    const mask = float(1)
      .sub(smoothstep(0.052, 0.153, length(dist.mul(vec2(1.44, 0.61)))))
      .mul(float(1).sub(smoothstep(0.57, 1.76, abs(d.sub(u.focusDepth)))))
    const feather = smoothstep(0.07, 1, length(clip))
    const path = mix(travel.mul(feather), u.movement.mul(0.57), mask).mul(u.resolution).mul(u.exposure).toVar()
    const edge = u.tunnel.mul(smoothstep(0.58, 1.12, length(clip))).mul(float(1).sub(mask)).mul(float(1).sub(smoothstep(10, 48, d)))
    const stretch = edge.mul(min(4, u.resolution.y.mul(0.0037)))
    path.subAssign(clip.mul(ratio).mul(stretch.div(max(0.5, length(clip.mul(ratio))))))
    const pixels = length(path)
    const coc = min(float(0.009).mul(u.resolution.y), u.aperture.mul(u.focal).mul(u.resolution.y).mul(abs(float(1).div(d).sub(float(1).div(u.focusDepth)))))
      .mul(float(1).sub(mask))
      .toVar()

    If(pixels.greaterThan(0.46).or(coc.greaterThan(0.47)), () => {
      const count = select(u.quality.greaterThan(1.5), int(14), select(u.aperture.greaterThan(0), int(8), int(4)))
      const motion = path.mul(min(1, float(15).min(u.resolution.y.mul(0.016)).add(stretch).div(max(0.01, pixels))))
      const total = float(1).toVar()
      Loop({ start: int(1), end: int(15), type: 'int', condition: '<' }, ({ i }) => {
        If(i.greaterThan(count), () => {
          Break()
        })
        const t = float(i).div(float(count))
        disk.assign(spin.mul(disk))
        const sign = select(float(i).mod(2).equal(0), float(-0.82), float(1))
        const p = tex.add(disk.mul(t.sqrt().mul(coc)).add(motion.mul(sign).mul(t)).div(u.resolution))
        const sampleView = u.viewZ.sample(p).x
        const sampleD = select(sampleView.lessThan(0.001), float(5700), sampleView)
        const reject = mix(abs(d.sub(sampleD)), max(0, d.sub(sampleD)), smoothstep(0.5, 1.5, coc))
        const w = float(1)
          .sub(t.mul(0.29))
          .mul(float(1).sub(smoothstep(0.04, 0.28, reject.div(d))))
          .toVar()
        // Main pass hides the depthless sky, so frame sky texels are the clear
        // colour. Motion/DOF that tap those texels painted countdown sky charcoal.
        const tap = select(sampleView.lessThan(0.001), u.skyFrame.sample(p).rgb, u.frame.sample(p).rgb)
        w.mulAssign(float(1).add(float(0.75).mul(smoothstep(0.76, 1, tap.g)).mul(smoothstep(1, 4, coc))))
        col.addAssign(tap.mul(w))
        total.addAssign(w)
      })
      col.divAssign(total)
    })

    If(u.quality.greaterThan(0.5), () => {
      // Simplified AO + mist composite (full shutter.glsl AO loop reduced).
      If(d.lessThan(36), () => {
        const ao = float(0).toVar()
        const n = select(u.quality.greaterThan(1.5), int(6), int(3))
        Loop({ start: int(0), end: int(6), type: 'int', condition: '<' }, ({ i }) => {
          If(i.greaterThanEqual(n), () => {
            Break()
          })
          const radius = float(0.047).add(float(0.37).mul(float(i).add(seed)).div(float(n)))
          disk.assign(spin.mul(disk))
          const delta = disk.mul(radius).mul(u.focal).div(ratio).div(d)
          const aView = u.viewZ.sample(tex.add(delta)).x
          const bView = u.viewZ.sample(tex.sub(delta)).x
          const h = d.sub(
            vec2(select(aView.lessThan(0.001), float(5700), aView), select(bView.lessThan(0.001), float(5700), bView)),
          )
          const w = float(1).sub(smoothstep(radius.mul(0.72), radius.mul(2.2), abs(h)))
          const curvature = dot(w, h).sub(radius.mul(0.08))
          ao.addAssign(smoothstep(0, radius.mul(0.67), curvature))
        })
        col.mulAssign(float(1).sub(vec3(0.31, 0.285, 0.23).mul(ao.div(float(n))).mul(float(1).sub(smoothstep(17, 36, d)))))
      })
      // mistSize is vec2 — reciprocal is already texel size in UV.
      const e = float(1).div(u.mistSize)
      const air = u.mist.sample(tex).mul(0.4).toVar()
      air.addAssign(
        u.mist
          .sample(tex.add(e))
          .add(u.mist.sample(tex.sub(e)))
          .add(u.mist.sample(tex.add(vec2(e.x.negate(), e.y))))
          .add(u.mist.sample(tex.add(vec2(e.x, e.y.negate()))))
          .mul(0.15),
      )
      col.assign(col.mul(air.a).add(air.rgb))
      If(
        u.night
          .lessThan(0.5)
          .and(u.sunUV.z.greaterThan(0.5))
          .and(all(lessThan(abs(u.sunUV.xy.sub(0.5)), vec2(0.5)))),
        () => {
          // Packed view-Z: 0 = sky. Soft corona only when the sun sits on background.
          const sun = select(u.viewZ.sample(u.sunUV.xy).x.lessThan(0.001), float(1), float(0)).mul(
            float(1).sub(smoothstep(float(0.42), float(0.72), u.weather.x)),
          )
          const xy = tex.sub(u.sunUV.xy).mul(ratio)
          const ghost = tex.sub(0.5).add(u.sunUV.xy.sub(0.5).mul(0.64)).mul(ratio)
          // Ghost is a camera flare opposite the disc. Keep it off snow/props
          // (Mac baseline cyan blob on fri mid-run snow).
          const skyPx = select(u.viewZ.sample(tex).x.lessThan(0.001), float(1), float(0))
          col.addAssign(
            sun.mul(
              vec3(0.33, 0.213, 0.09)
                .mul(exp(length(xy).mul(-19)))
                .mul(skyPx)
                .add(vec3(0.014, 0.052, 0.042).mul(exp(dot(ghost, ghost).mul(-310))).mul(skyPx)),
            ),
          )
        },
      )
      col.mulAssign(u.gain.sample(vec2(0.5)).r.mul(2))
      // Edge spray + splash (structure ported; grain detail slightly reduced).
      const spray = select(tex.x.lessThan(0.5), u.edgeSpray.x, u.edgeSpray.y)
      If(spray.greaterThan(0.005).and(abs(clip.x).greaterThan(0.6)).and(tex.y.lessThan(0.62)), () => {
        const t = u.edgeSpray.z
        const lift = t.mul(float(0.75).sub(t.mul(0.47)))
        const fan = smoothstep(0.6, 0.97, abs(clip.x)).mul(float(1).sub(smoothstep(float(0.04).add(lift), float(0.32).add(lift), tex.y)))
        const grains = hash2(tex.mul(41).add(u.edgeSpray.w))
        const ice = mix(vec3(0.94, 0.98, 1), vec3(0.34, 0.46, 0.63), u.night)
        col.assign(mix(col, ice, spray.mul(fan).mul(min(1, grains))))
      })
      if (freeride) lensPowder(u, tex, clip, ratio, col)
      If(u.splash.greaterThan(0.005).and(length(clip).greaterThan(0.68)), () => {
        const beadUV = tex.mul(ratio).mul(13)
        const id = floor(beadUV)
        const rand = hash2(id)
        const q = fract(beadUV).sub(0.5).toVar()
        q.y.addAssign(float(0.07).mul(sin(u.clock.mul(1.2).add(rand.mul(36)))))
        const bead = float(1).sub(smoothstep(0.024, 0.165, length(q).mul(float(0.89).add(sin(q.x.mul(24)).mul(0.16)))))
        const alpha = smoothstep(0.82, 0.998, rand).mul(bead).mul(u.splash).mul(smoothstep(0.68, 1.18, length(clip)))
        col.assign(mix(col, u.frame.sample(tex.sub(q.mul(0.044))).rgb.add(float(0.27).mul(float(1).sub(q.y.mul(4)))), alpha))
      })
      col.assign(min(col, 0.84).add(float(0.16).mul(float(1).sub(exp(max(vec3(0), col.sub(0.84)).mul(-6.25))))))
    })

    const k = float(5.4).div(float(5.4).add(dot(clip, clip)))
    col.mulAssign(mix(float(1), k.mul(k), 0.21))
    If(u.fjordFilm, () => {
      const light = dot(col, vec3(0.2126, 0.7152, 0.0722))
      col.mulAssign(float(1).sub(float(0.13).mul(smoothstep(0.58, 1, tex.y)).mul(smoothstep(0.22, 0.86, light))))
      col.mulAssign(float(1).add(float(0.33).mul(light.sub(0.42)).mul(float(1).sub(light))))
      col.addAssign(vec3(0.002, 0.004, 0.007).mul(float(1).sub(smoothstep(0, 0.3, light))))
      col.mulAssign(mix(vec3(0.964, 1, 1.025), vec3(1.009, 0.998, 0.978), smoothstep(0.15, 0.84, light)))
    })
    // Readable core LAST — after gain/tonemap/vignette so clear-day wash cannot erase it.
    // Only on sky: an ungated sticker painted the gondola roof and ignored occlusion.
    // No dark iris: the surround stays brighter and warmer than the nearby sky.
    If(
      u.night
        .lessThan(0.5)
        .and(u.sunUV.z.greaterThan(0.5))
        .and(all(greaterThan(u.sunUV.xy, vec2(0.02))))
        .and(all(lessThan(u.sunUV.xy, vec2(0.98))))
        .and(u.viewZ.sample(u.sunUV.xy).x.lessThan(0.001))
        .and(u.viewZ.sample(tex).x.lessThan(0.001)),
      () => {
        const discClear = float(1).sub(smoothstep(float(0.42), float(0.72), u.weather.x))
        const dSun = length(tex.sub(u.sunUV.xy).mul(vec2(u.aspect, 1)))
        const core = float(1).sub(smoothstep(float(0.01), float(0.017), dSun))
        const halo = exp(dSun.mul(-48)).mul(float(1).sub(core))
        // Ski film drops a core mixed above 1, so the readable cream stays in display range.
        col.assign(mix(col, vec3(0.99, 0.90, 0.68), core.mul(discClear)))
        col.addAssign(vec3(0.18, 0.10, 0.03).mul(halo).mul(discClear))
      },
    )
    return vec4(col, 1)
  })()
}

export function makeLens(renderer, mobile, terrain, freeride = false) {
  const spray = makeEdgeSpray()
  const size = new T.Vector2()
  // Internal depth (auto DepthTexture). samples=0 — MSAA depth broke Metal.
  // Do NOT attach an explicit Float DepthTexture here: that washed vannsklie to
  // fog-void (Mac e9fe582). *Atmosphere mats never draw into this RT.
  const target = new T.RenderTarget(1, 1, {
    colorSpace: T.SRGBColorSpace,
    depthBuffer: true,
    stencilBuffer: false,
    samples: 0,
  })
  // Depthless atmosphere capture — *Atmosphere pipelines omit depthStencil (LOM-29).
  const skyTarget = new T.RenderTarget(1, 1, {
    colorSpace: T.SRGBColorSpace,
    depthBuffer: false,
    stencilBuffer: false,
  })
  skyTarget.texture.name = 'lensAtmosphere'
  // Colour pack of linear view-Z. The pass still needs a depth buffer so the
  // nearest surface wins; without it later draws overwrite the jumper and the
  // crash-camera focal plane misses the body. Sample the colour target only —
  // never a DepthTexture (Metal LOM-29).
  const viewZTarget = new T.RenderTarget(1, 1, {
    type: T.FloatType,
    format: T.RGBAFormat,
    colorSpace: T.NoColorSpace,
    depthBuffer: true,
    stencilBuffer: false,
    samples: 0,
  })
  viewZTarget.texture.name = 'lensViewZ'
  viewZTarget.texture.minFilter = T.NearestFilter
  viewZTarget.texture.magFilter = T.NearestFilter
  const viewZMaterial = new T.NodeMaterial()
  viewZMaterial.name = 'lensViewZPack'
  viewZMaterial.fog = false
  viewZMaterial.transparent = false
  viewZMaterial.blending = T.NoBlending
  viewZMaterial.depthTest = true
  viewZMaterial.depthWrite = true
  // overrideMaterial drops each mesh's side. Summit ridges are DoubleSide, and
  // the chase camera sees their back faces; FrontSide pack leaves viewZ=0 there
  // and the sky composite paints over the horizon skyline.
  viewZMaterial.side = T.DoubleSide
  viewZMaterial.toneMapped = false
  viewZMaterial.fragmentNode = Fn(() => vec4(positionView.z.negate(), 0, 0, 1))()

  const viewZPass = makeViewZPass(viewZMaterial)
  const fog = new T.RenderTarget(1, 1, { depthBuffer: false })
  const meters = [0, 1].map(() => new T.RenderTarget(1, 1, { depthBuffer: false }))
  const view = new T.Matrix4(),
    prev = new T.Matrix4(),
    focus = new T.Vector3(),
    sunWorld = new T.Vector3(),
    camFwd = new T.Vector3()
  const bed = hollowMap(terrain)
  const clearScratch = new T.Color()

  // Cleared view-Z stand-in (0 = background) so warmCompile never samples a live map.
  const viewZPlaceholder = new T.DataTexture(new Float32Array([0]), 1, 1, T.RedFormat, T.FloatType)
  viewZPlaceholder.needsUpdate = true
  viewZPlaceholder.name = 'lensViewZPlaceholder'

  const u = {
    hollows: texture(bed.tex),
    bedCentre: uniform(bed.origin),
    windTime: uniform(0),
    fjordFilm: uniform(false, 'bool'),
    frame: texture(target.texture),
    skyFrame: texture(skyTarget.texture),
    viewZ: texture(viewZPlaceholder),
    resolution: uniform(size),
    subject: uniform(new T.Vector2()),
    backProject: uniform(new T.Matrix4()),
    exposure: uniform(0),
    tunnel: uniform(0),
    aspect: uniform(1),
    inverseVP: uniform(new T.Matrix4()),
    shadowVP: uniform(new T.Matrix4()),
    origin: uniform(new T.Vector3()),
    source: uniform(new T.Vector3()),
    axis: uniform(new T.Vector3()),
    weather: uniform(new T.Vector3()),
    night: uniform(0),
    quality: uniform(0),
    sunTint: uniform(new T.Vector3()),
    mist: texture(fog.texture),
    mistSize: uniform(new T.Vector2(1, 1)),
    history: texture(meters[0].texture),
    adapt: uniform(1),
    gain: texture(meters[0].texture),
    focal: uniform(1),
    aperture: uniform(0),
    focusDepth: uniform(1),
    sunUV: uniform(new T.Vector3()),
    movement: uniform(new T.Vector2()),
    splash: uniform(0),
    edgeSpray: uniform(new T.Vector4()),
    powder: uniform(new T.Vector3()),
    clock: uniform(0),
  }

  const film = makeShaderQuad({ fragmentNode: shutterFragment(u, freeride) })
  film.material.name = 'lensFilm'
  const air = makeShaderQuad({ fragmentNode: shaftsFragment(u) })
  air.material.name = 'lensShafts'
  const adaptPass = makeShaderQuad({ fragmentNode: meterFragment(u) })
  adaptPass.material.name = 'lensAdapt'

  let last = -1,
    quality = -1,
    light,
    flip = 0
  let viewZPacked = false
  if (renderer.info) renderer.info.autoReset = false

  function packViewZ(scene, camera) {
    if (viewZTarget.width !== size.x || viewZTarget.height !== size.y) {
      viewZTarget.setSize(size.x, size.y)
      viewZTarget.texture.minFilter = T.NearestFilter
      viewZTarget.texture.magFilter = T.NearestFilter
    }
    // Allocate depth format before lensViewZPack compiles (Metal NodeMaterial_359).
    if (typeof renderer.initRenderTarget === 'function') {
      renderer.initRenderTarget(viewZTarget)
    }
    primeDepthAttachment(renderer, viewZTarget)
    const prevAutoClear = renderer.autoClear
    const hadClearColor = typeof renderer.getClearColor === 'function'
    const prevAlpha = hadClearColor && typeof renderer.getClearAlpha === 'function' ? renderer.getClearAlpha() : 1
    if (hadClearColor) renderer.getClearColor(clearScratch)
    try {
      if (typeof renderer.setClearColor === 'function') renderer.setClearColor(0x000000, 1)
      renderer.autoClear = true
      renderer.setRenderTarget(viewZTarget)
      viewZPass.render(renderer, scene, camera)
      viewZPacked = true
      u.viewZ.value = viewZTarget.texture
    } finally {
      renderer.autoClear = prevAutoClear
      if (hadClearColor && typeof renderer.setClearColor === 'function') {
        renderer.setClearColor(clearScratch, prevAlpha)
      }
    }
  }

  function updateSunUV(camera, sky) {
    // sunUV.z = visibility flag. QuadMesh default UVs have y=0 at the TOP of the
    // film (flipY=false) — NDC y=+1 (top) maps to uv.y≈0. Forcing uv.y=0.8 put the
    // hard disc on downhill snow (Mac 2178089).
    if (sky.night.value > 0.5 || sky.weather.value.x > 0.72) {
      u.sunUV.value.set(0.5, 0.18, 0)
      return
    }
    // lookAt / rotateZ leave matrixWorld stale until the next render.
    camera.updateMatrixWorld()
    camera.getWorldDirection(camFwd)
    const facing = sky.solar.value.dot(camFwd) > 0.02
    sunWorld.copy(camera.position).addScaledVector(sky.solar.value, 3000).project(camera)
    // NDC → QuadMesh UV (y flipped vs typical bottom-origin screen space).
    const sx = sunWorld.x * 0.5 + 0.5
    const sy = 0.5 - sunWorld.y * 0.5
    const inNdc = Math.abs(sunWorld.x) < 1.02 && Math.abs(sunWorld.y) < 1.02 && sunWorld.z > -1 && sunWorld.z < 1
    if (!facing || !inNdc || sx < 0.02 || sx > 0.98 || sy < 0.02 || sy > 0.98) {
      u.sunUV.value.set(sx, sy, 0)
      return
    }
    u.sunUV.value.set(sx, sy, 1)
  }

  return (scene, camera, subject, now, intensity, options) => {
    const { tier, lamp, sun, sky, macro, splash, clock } = options
    const snow = options.snowHit
    if (snow) u.powder.value.set(snow.left, snow.right, snow.age)
    else u.powder.value.set(0, 0, 0)
    const sprayVal = spray(tier && !options.paused ? options.sprayRider : null, clock, options.firstPerson)
    u.edgeSpray.value.set(sprayVal[0], sprayVal[1], sprayVal[2], sprayVal[3])

    renderer.info?.reset?.()
    const dt = now - last
    if (tier === 0 && intensity === 0 && !options.paused) {
      last = -1
      // The direct path has no sky composite. Draw the depthless dome first
      // in the current viewport (including each half of a Rush split), then
      // let the course cover it. Keep it out of later depth / mirror passes.
      primeDepthAttachment(renderer)
      const dome = scene.getObjectByName('skyDomeAtmosphereMesh')
      if (dome) dome.visible = true
      try {
        renderer.render(scene, camera)
      } finally {
        if (dome) dome.visible = false
      }
      return
    }
    if (tier !== quality) {
      quality = tier
      viewZPacked = false
      u.viewZ.value = viewZPlaceholder
      // Keep samples at 0 (MSAA depth = Metal NodeMaterial_359). Do not dispose() the RT.
      target.samples = 0
      last = -1
    }
    renderer.getDrawingBufferSize(size)
    u.resolution.value.copy(size)
    if (target.width !== size.x || target.height !== size.y) {
      viewZPacked = false
      u.viewZ.value = viewZPlaceholder
      target.setSize(size.x, size.y)
      skyTarget.setSize(size.x, size.y)
    }
    if (typeof renderer.initRenderTarget === 'function') {
      renderer.initRenderTarget(target)
      renderer.initRenderTarget(skyTarget)
      renderer.initRenderTarget(viewZTarget)
    }
    primeDepthAttachment(renderer, target)
    // Depthless sky only — ridges stay in the main depth pass (bright day sky).
    const skyCapture = beginDepthlessSkyCapture(scene)
    try {
      renderer.setRenderTarget(skyTarget)
      renderer.render(scene, camera)
      u.skyFrame.value = skyTarget.texture
    } finally {
      endDepthlessSkyCapture(skyCapture)
    }
    hideSkyDomeAtmosphere(scene)
    renderer.setRenderTarget(target)
    renderer.render(scene, camera)
    u.frame.value = target.texture
    packViewZ(scene, camera)
    camera.updateMatrixWorld()
    view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    focus.copy(subject)
    focus.y += 0.58
    focus.applyMatrix4(camera.matrixWorldInverse)
    u.focusDepth.value = Math.max(camera.near, -focus.z)
    focus.applyMatrix4(camera.projectionMatrix)
    u.movement.value.copy(u.subject.value)
    // QuadMesh flipY=false: NDC y=+1 (top) maps to uv.y≈0, same as sunUV.
    u.subject.value.set(focus.x * 0.5 + 0.5, 0.5 - focus.y * 0.5)
    u.movement.value.sub(u.subject.value)
    u.aspect.value = camera.aspect
    u.focal.value = camera.projectionMatrix.elements[5] * 0.5
    u.aperture.value = tier || options.paused ? macro : 0
    u.quality.value = tier
    u.fjordFilm.value = !!options.fjordFilm
    u.splash.value = splash
    u.clock.value = clock
    u.exposure.value = last >= 0 && dt > 0 && dt < 0.09 ? intensity * Math.min(0.76, 0.009 / dt) : 0
    u.tunnel.value = u.exposure.value > 0 ? intensity * T.MathUtils.smoothstep(options.tunnelSpeed ?? 0, 13, 25) : 0
    u.inverseVP.value.copy(view).invert()
    u.backProject.value.copy(u.inverseVP.value).premultiply(prev)
    prev.copy(view)
    u.weather.value.copy(sky.weather.value)
    u.night.value = sky.night.value
    updateSunUV(camera, sky)
    if (tier) {
      bed.sample(camera.position.x, -camera.position.z)
      u.windTime.value = options.windTime
      const key = lamp.visible ? lamp : sun
      u.shadowVP.value.copy(key.shadow.matrix)
      u.origin.value.copy(camera.position)
      u.source.value.copy(key.position)
      if (lamp.visible) u.axis.value.subVectors(lamp.target.position, lamp.position).normalize()
      else u.axis.value.copy(sky.daylight.value)
      volumeSunTint(u.sunTint.value, sun)
      const ratio = tier === 2 ? 3 : 5
      fog.setSize(Math.ceil(size.x / ratio), Math.ceil(size.y / ratio))
      u.mist.value = fog.texture
      u.mistSize.value.set(fog.width, fog.height)
      renderer.setRenderTarget(fog)
      air.render(renderer)
      u.adapt.value = last < 0 || light !== key || dt <= 0 ? 1 : 1 - Math.exp(-Math.min(dt, 0.1) * 3.4)
      light = key
      u.history.value = meters[flip].texture
      flip = 1 - flip
      renderer.setRenderTarget(meters[flip])
      adaptPass.render(renderer)
      u.gain.value = meters[flip].texture
    }
    last = options.paused ? -1 : now
    renderer.setRenderTarget(null)
    film.render(renderer)
  }
}
