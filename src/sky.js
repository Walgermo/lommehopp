import { toySky } from './toy-reflection.js'
import * as T from 'three/webgpu'
import {
  Fn,
  Loop,
  If,
  float,
  int,
  vec2,
  vec3,
  vec4,
  uniform,
  uv,
  dot,
  exp,
  sqrt,
  max,
  min,
  mix,
  normalize,
  length,
  abs,
  cos,
  sin,
  pow,
  select,
  step,
  texture,
} from 'three/tsl'
import records from './sky.json'
import { makeShaderQuad } from './gpu/shader-quad.js'

// TSL port of scattering.glsl atmosphereSky (16×8 single-scatter). Used once
// per light setting to bake a hemisphere LUT the dome samples.
function scatterFragment(lightDir) {
  const ATMOSPHERE_GROUND_KM = float(6360)
  const ATMOSPHERE_TOP_KM = float(6460)

  const iSphere = Fn(([ro, rd, c, r]) => {
    const oc = ro.sub(c)
    const b = dot(oc, rd)
    const qc = oc.sub(rd.mul(b))
    const h = r.mul(r).sub(dot(qc, qc))
    const result = vec2(-1).toVar()
    If(h.greaterThanEqual(0), () => {
      const sh = sqrt(h)
      result.assign(vec2(b.negate().sub(sh), b.negate().add(sh)))
    })
    return result
  })

  const atmosphereDensity = Fn(([h]) =>
    vec3(exp(h.negate().div(8)), exp(h.negate().div(1.2)), max(0, float(1).sub(abs(h.sub(25)).div(15)))),
  )

  const atmosphereExtinction = Fn(([density]) => {
    const rayleigh = vec3(5.802e-3, 13.558e-3, 33.1e-3)
    const mie = float(8.396e-3)
    const ozone = vec3(0.65e-3, 1.881e-3, 0.085e-3)
    return rayleigh.mul(density.x).add(mie.mul(density.y)).add(ozone.mul(density.z))
  })

  const phaseRayleigh = Fn(([mu]) => float(3 / (16 * Math.PI)).mul(float(1).add(mu.mul(mu))))

  const phaseCornetteShanks = Fn(([mu, g]) => {
    const g2 = g.mul(g)
    return float(3 / (8 * Math.PI))
      .mul(float(1).sub(g2))
      .mul(float(1).add(mu.mul(mu)))
      .div(float(2).add(g2).mul(pow(max(float(1).add(g2).sub(g.mul(2).mul(mu)), 1e-6), 1.5)))
  })

  return Fn(() => {
    const xy = uv()
    const y = xy.y.mul(xy.y)
    const side = sqrt(max(0, float(1).sub(y.mul(y))))
    const heading = normalize(vec2(lightDir.x, lightDir.z))
    const theta = float(Math.PI).mul(xy.x)
    const xz = side.mul(heading.mul(cos(theta)).add(vec2(heading.y.negate(), heading.x).mul(sin(theta))))
    const rd = vec3(xz.x, y, xz.y)

    const rayleighScatter = vec3(5.802e-3, 13.558e-3, 33.1e-3)
    const mieScatter = float(3.996e-3)
    const viewHeightKm = float(1.12)
    const sunIntensity = float(20)
    const sunDir = lightDir

    const ro = vec3(0, ATMOSPHERE_GROUND_KM.add(max(viewHeightKm, 0.001)), 0)
    const top = iSphere(ro, rd, vec3(0), ATMOSPHERE_TOP_KM)
    const radiance = vec3(0).toVar()
    If(top.y.greaterThan(0), () => {
      const ground = iSphere(ro, rd, vec3(0), ATMOSPHERE_GROUND_KM)
      const tStart = max(top.x, 0)
      const tEnd = select(ground.x.greaterThan(0), ground.x, top.y)
      const mu = dot(rd, sunDir)
      const pR = phaseRayleigh(mu)
      const pM = phaseCornetteShanks(mu, float(0.8))
      const VIEW_STEPS = int(16)
      const LIGHT_STEPS = int(8)
      const dt = tEnd.sub(tStart).div(float(VIEW_STEPS))
      const transmittance = vec3(1).toVar()

      Loop({ start: int(0), end: VIEW_STEPS, type: 'int', condition: '<' }, ({ i }) => {
        const p = ro.add(rd.mul(tStart.add(float(i).add(0.5).mul(dt))))
        const dens = atmosphereDensity(length(p).sub(ATMOSPHERE_GROUND_KM))
        const sunT = vec3(0).toVar()
        If(iSphere(p, sunDir, vec3(0), ATMOSPHERE_GROUND_KM).x.lessThan(0), () => {
          const tl = iSphere(p, sunDir, vec3(0), ATMOSPHERE_TOP_KM).y
          const dl = tl.div(float(LIGHT_STEPS))
          const depth = vec3(0).toVar()
          Loop({ start: int(0), end: LIGHT_STEPS, type: 'int', condition: '<' }, ({ i: j }) => {
            const q = p.add(sunDir.mul(float(j).add(0.5).mul(dl)))
            depth.addAssign(atmosphereExtinction(atmosphereDensity(length(q).sub(ATMOSPHERE_GROUND_KM))).mul(dl))
          })
          sunT.assign(exp(depth.negate()))
        })
        const scatter = sunT
          .mul(rayleighScatter.mul(dens.x).mul(pR).add(mieScatter.mul(dens.y).mul(pM)))
          .mul(sunIntensity)
        const sigmaT = atmosphereExtinction(dens)
        const tau = sigmaT.mul(dt)
        const stepT = exp(tau.negate())
        const x = min(tau, vec3(0.05))
        const thin = float(1).add(x.mul(x.mul(float(1 / 6).sub(x.div(24))).sub(0.5)))
        const weight = mix(thin, float(1).sub(stepT).div(max(tau, vec3(0.05))), step(vec3(0.05), tau))
        radiance.addAssign(transmittance.mul(scatter).mul(dt.mul(weight)))
        transmittance.mulAssign(stepT)
      })
    })

    const tone = sqrt(radiance.div(float(1).add(radiance)))
    return vec4(tone, 1)
  })()
}

export function makeSky(renderer, initial) {
  const uniforms = {
    night: uniform(0),
    weather: uniform(new T.Vector3()),
    quality: uniform(1),
    bounceTint: uniform(new T.Color()),
    daylight: uniform(new T.Vector3()),
    solar: uniform(new T.Vector3()),
    lunar: uniform(new T.Vector3()),
    radii: uniform(new T.Vector2()),
    scatterMap: texture(
      (() => {
        const t = new T.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1)
        t.needsUpdate = true
        return t
      })(),
    ),
  }
  uniforms.toySky = toySky(renderer, uniforms)
  // The LUT is azimuth-relative. Its only variable input is the elevation
  // of the active light. Clouds and twilight are graded after sampling.
  const maps = new Map()
  function setLighting({ night = false, preset = {}, direction, yaw = 0 } = {}) {
    const { index = +night, cloud = 0, dusk = 0, snow = 0 } = preset
    const { sun, moon } = records[index]
    uniforms.solar.value.fromArray(sun.dir)
    uniforms.lunar.value.fromArray(moon.dir)
    uniforms.radii.value.set(sun.radius, moon.radius)
    uniforms.weather.value.set(cloud, dusk, snow)
    uniforms.night.value = +night
    // Supplement the dimmest light rigs. A sky-only change (no preset)
    // must leave the rider's light level in the hands of the caller.
    uniforms.toySky.shadowFill.value = 1 - T.MathUtils.smoothstep(preset.fill ?? 1.6, 0.64, 1.6)
    const active = night ? uniforms.lunar.value : uniforms.solar.value
    if (direction) active.copy(direction).normalize()
    if (yaw) {
      const up = new T.Vector3(0, 1, 0)
      uniforms.solar.value.applyAxisAngle(up, yaw)
      uniforms.lunar.value.applyAxisAngle(up, yaw)
    }
    uniforms.daylight.value.copy(active)
    let target = maps.get(active.y)
    if (!target) {
      target = new T.RenderTarget(192, 96, { depthBuffer: false })
      const quad = makeShaderQuad({ fragmentNode: scatterFragment(uniform(active.clone())) })
      const old = renderer.getRenderTarget()
      try {
        renderer.setRenderTarget(target)
        quad.render(renderer)
        maps.set(active.y, target)
      } catch (error) {
        target.dispose()
        throw error
      } finally {
        renderer.setRenderTarget(old)
        quad.dispose()
      }
    }
    uniforms.scatterMap.value = target.texture
  }
  function dispose() {
    for (const target of maps.values()) target.dispose()
    maps.clear()
    uniforms.toySky.dispose()
  }
  setLighting(initial)
  return { uniforms, setLighting, dispose }
}
