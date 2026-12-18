/**
 * Shared snow / ice surface optics for WebGPU TSL.
 * Ports models from snow.glsl + ice.glsl; GGX glitter via optics.js
 * (shader-skills shading.glsl lineage — see NOTICE.txt).
 */
import {
  Fn,
  float,
  vec2,
  vec3,
  max,
  min,
  abs,
  clamp,
  smoothstep,
  exp,
  pow,
  sin,
  fract,
  floor,
  normalize,
  length,
  dot,
  mix,
  select,
  reflect,
} from 'three/tsl'
import { fb3, valueNoise, valueNoiseD, hash12 } from './noise.js'
import { specularGGX } from './optics.js'

const rotXZ = (p) => vec2(p.x.mul(0.8).add(p.y.mul(0.6)), p.x.mul(-0.6).add(p.y.mul(0.8)))

/**
 * Wind-ridge / grain slope in XZ plus dust modulation.
 * @returns {Node<vec3>} xy = gradient, z = dust scale
 */
export const snowWindGradient = Fn(([p, glass, fluff, footprint]) => {
  const wind = fb3(p.mul(vec2(1.4, 3.8)).add(vec2(0.25, 0.6).mul(valueNoise(p.mul(0.7)))))
  const drift = fb3(p.mul(vec2(1.3, 3.7)).add(wind.mul(0.81)))
  const detail = float(1).sub(smoothstep(0.01, 0.085, footprint))
  const fine = float(1).sub(smoothstep(0.006, 0.024, footprint))
  const warped = p.mul(vec2(0.79, 1.72)).add(wind.mul(0.14))
  const ripples = valueNoiseD(warped.mul(vec2(1.6, 5.3)))
  const lumps = valueNoiseD(rotXZ(p.mul(16)).add(wind))
  const grain = valueNoiseD(rotXZ(p.mul(50)))
  const blades = fb3(p.mul(vec2(5, 0.38)))
  const rough = float(1).sub(glass.mul(0.76))
  // Amplitudes tuned for WebGPU Lambert + emissive path (reference wind ridges).
  let gradient = ripples.yz
    .mul(0.048)
    .add(lumps.yz.mul(0.078).mul(detail))
    .add(grain.yz.mul(0.095).mul(fine))
    .mul(rough)
  // Sastrugi: packed windward face + steeper lee lip (near field).
  const q = vec2(p.x.mul(0.38), p.y.mul(1.7)).add(vec2(0.1, 0.82).mul(wind)).add(vec2(0, blades.mul(0.29)))
  const wave = valueNoiseD(q)
  const edge = smoothstep(0.51, 0.95, wave.x)
  const swept = smoothstep(0.28, 0.81, glass.add(float(0.46).sub(drift).mul(0.47)))
  const nearMask = float(1)
    .sub(smoothstep(0.038, 0.16, footprint))
    .mul(float(1).sub(swept))
    .mul(float(1).sub(smoothstep(0.5, 1.1, fluff)))
  const tilt = wave.yz.mul(vec2(0.038, 0.082)).mul(float(0.43).add(edge.mul(1.62)))
  gradient = gradient.add(tilt.mul(nearMask))
  // Frost granules / crust chips.
  const id = rotXZ(p.mul(24))
  const chip = fract(id).sub(0.5)
  const depth = hash12(id)
  const r2 = dot(chip, chip)
  const crust = smoothstep(
    0.28,
    0.71,
    blades.mul(0.45).add(wind.mul(0.37)).add(glass.mul(0.45)).sub(fluff.mul(0.15)),
  )
  const pearl = fine.mul(smoothstep(0.41, 0.93, depth)).mul(float(1).sub(smoothstep(0.015, 0.205, r2)))
  gradient = gradient.add(chip.mul(pearl).mul(float(1.15).add(crust.mul(0.9))))
  // Soft albedo dust — keep subtle so wind ridges don't read as a hatch grid.
  const dust = float(1)
    .add(nearMask.mul(float(0.07).mul(edge.sub(0.36)).sub(wave.z.mul(0.03))))
    .add(pearl.mul(float(0.12).sub(r2.mul(0.4))))
  return vec3(gradient.x, gradient.y, dust)
})

/** Sastrugi bank light amount (blue track-wall cue). */
export const snowBankLight = Fn(([p, glass, fluff, footprint]) => {
  const wind = fb3(p.mul(vec2(1.4, 3.8)).add(vec2(0.25, 0.6).mul(valueNoise(p.mul(0.7)))))
  const drift = fb3(p.mul(vec2(1.3, 3.7)).add(wind.mul(0.81)))
  const blades = fb3(p.mul(vec2(5, 0.38)))
  const swept = smoothstep(0.28, 0.81, glass.add(float(0.46).sub(drift).mul(0.47)))
  const nearMask = float(1)
    .sub(smoothstep(0.038, 0.16, footprint))
    .mul(float(1).sub(swept))
    .mul(float(1).sub(smoothstep(0.5, 1.1, fluff)))
  const q = vec2(p.x.mul(0.38), p.y.mul(1.7)).add(vec2(0.1, 0.82).mul(wind)).add(vec2(0, blades.mul(0.29)))
  const wave = valueNoiseD(q)
  const edge = smoothstep(0.51, 0.95, wave.x)
  const tilt = wave.yz.mul(vec2(0.023, 0.056)).mul(float(0.43).add(edge.mul(1.62)))
  return nearMask.mul(length(tilt))
})

/** Facet glitter — fixed crystals that flash with view (ice.glsl). */
export const snowGlitter = Fn(([p, V, sunlit, night, fine, quality]) => {
  const cell = rotXZ(p.mul(54))
  const facet = hash12(cell)
  const spot = fract(cell).sub(0.5)
  let glitter = smoothstep(0.934, 0.999, facet).mul(max(0, float(1).sub(dot(spot, spot).mul(5))))
  glitter = glitter.mul(smoothstep(0.4, 1, sin(facet.mul(1023).add(dot(V, vec3(29, 73, 46))))))
  const base = vec3(1, 0.97, 0.87)
    .mul(glitter)
    .mul(float(0.45).add(sunlit.mul(1.35)))
    .mul(float(1).sub(night.mul(0.59)))
    .mul(fine)
  // Secondary fleck layer on kvalitet/ultra (quality > 1.5).
  const c = rotXZ(p.mul(19)).add(vec2(0.3, 0.8))
  const fleck = hash12(c)
  const q = fract(c).sub(0.5)
  let spark = smoothstep(0.94, 0.997, fleck).mul(exp(dot(q, q).mul(-24)))
  spark = spark.mul(pow(abs(sin(fleck.mul(138).add(dot(V, vec3(12, 23, 17))))), 12))
  const hi = vec3(0.9, 0.97, 1)
    .mul(spark)
    .mul(fine)
    .mul(float(0.45).add(sunlit.mul(2.1)))
    .mul(float(1).sub(night.mul(0.48)))
  // Keep a lighter fleck pass on ytelse so sparkle is never an opt-in.
  const lo = vec3(0.9, 0.97, 1).mul(spark).mul(fine).mul(float(0.22).add(sunlit.mul(0.9))).mul(float(1).sub(night.mul(0.48)))
  return base.add(select(quality.greaterThan(1.5), hi, lo))
})

/**
 * Soft SSS / wrap + Fresnel rim + glaze GGX for snow beds.
 * Compact/rim/wall come from ski-bed imprint (0 when inactive).
 */
export const snowScatterLight = Fn(
  ([
    N,
    V,
    daylight,
    night,
    glass,
    fluff,
    rut,
    swept,
    wind,
    bounceTint,
    compact,
    rim,
    wall,
    bankLight,
    sunlit,
    faces,
  ]) => {
    const viewRefl = reflect(V.negate(), N)
    const glint = max(0, dot(normalize(viewRefl), daylight))
    const grazing = pow(float(1).sub(clamp(dot(N, V), 0, 1)), 3)
    let light = vec3(0.13, 0.237, 0.31)
      .mul(swept)
      .mul(grazing.add(faces.mul(0.16)))
      .mul(float(1).sub(night.mul(0.72)))
    const burnished = compact.mul(smoothstep(0.01, 0.22, abs(wall))).mul(float(1).sub(swept))
    const powder = clamp(fluff.add(rim), 0, 1).mul(float(1).sub(compact)).mul(float(1).sub(swept))
    const backlight = clamp(float(0.5).sub(dot(V, daylight).mul(0.5)), 0, 1)
    light = light.add(
      vec3(0.11, 0.12, 0.14)
        .mul(powder)
        .mul(backlight)
        .mul(backlight)
        .mul(sunlit)
        .mul(float(1).sub(night.mul(0.85))),
    )
    light = light.add(
      vec3(1, 0.91, 0.748)
        .mul(sunlit)
        .mul(float(0.08).add(swept.mul(0.48)).add(burnished.mul(0.18)))
        .mul(pow(glint, float(26).add(swept.mul(63)).add(burnished.mul(50)).sub(powder.mul(14)))),
    )
    // Sky-tinted fill in shade.
    light = light.add(
      vec3(0.038, 0.06, 0.112)
        .mul(float(1).sub(sunlit))
        .mul(float(0.53).add(wind.mul(0.52)))
        .mul(float(1).sub(night)),
    )
    // Blue bank / track-wall tint.
    light = light.add(
      vec3(0.042, 0.125, 0.22)
        .mul(bankLight.add(grazing.mul(0.25)).add(rut.mul(0.09)))
        .mul(float(1).sub(night.mul(0.8)))
        .mul(float(1).sub(swept)),
    )
    // Wet glaze tight lobe.
    const wet = smoothstep(0.46, 0.86, swept.mul(0.63).add(glass.mul(0.39)).add(rut.mul(0.74)))
    light = light.add(
      wet.mul(sunlit).mul(vec3(0.73, 0.86, 1)).mul(float(0.31).mul(pow(glint, 113)).add(grazing.mul(0.08))),
    )
    // Ice patches: near-zero roughness GGX (shader-skills / optics.js).
    const iceRough = mix(float(0.2), float(0.04), swept.mul(0.65).add(compact.mul(0.35)))
    const ggx = specularGGX(N, V, daylight, iceRough, float(0.04))
    light = light.add(
      vec3(0.95, 0.97, 1)
        .mul(ggx)
        .mul(sunlit)
        .mul(float(0.5).add(swept.mul(0.95)))
        .mul(float(1).sub(night.mul(0.5))),
    )
    // Strong Fresnel rim (reference pushes this).
    const rimF = pow(float(1).sub(clamp(dot(N, V), 0, 1)), 2.2)
    light = light.add(
      vec3(0.62, 0.78, 0.98)
        .mul(rimF)
        .mul(float(0.22).add(swept.mul(0.14)))
        .mul(float(1).sub(night.mul(0.55))),
    )
    light = light.add(bounceTint.mul(float(0.04).add(compact.mul(0.06))))
    // Soft highlight rolloff (ice.glsl) — slightly higher ceiling for sparkle headroom.
    const high = max(light.sub(0.78), vec3(0))
    return min(light, vec3(0.78)).add(float(1).sub(exp(high.div(-0.34))).mul(0.32))
  },
)

/** Horizon frost sparkle + warm/cool face contrast for summit/coast snow. */
export const horizonSnowAccent = Fn(([col, nrm, view, daylight, night, snowAmt, grit]) => {
  const V = normalize(view.negate())
  const NoV = clamp(dot(nrm, V), 0, 1)
  const fresnel = pow(float(1).sub(NoV), 2.6)
  const sunlit = smoothstep(-0.08, 0.42, dot(nrm, daylight))
  // Cool blue in shade, warm cream in sun — applied as a soft multiply on snow only.
  const tone = mix(vec3(0.72, 0.84, 1.08), vec3(1.08, 1.02, 0.92), sunlit)
  let out = mix(col, col.mul(tone), snowAmt.mul(0.72))
  out = out.add(
    vec3(0.62, 0.78, 0.98)
      .mul(fresnel)
      .mul(snowAmt)
      .mul(float(0.18).add(sunlit.mul(0.1)))
      .mul(float(1).sub(night.mul(0.5))),
  )
  const cell = floor(nrm.xy.mul(180).add(grit.mul(40)))
  const fleck = hash12(cell)
  const spark = smoothstep(0.955, 0.996, fleck).mul(sunlit).mul(snowAmt).mul(float(1).sub(night))
  out = out.add(vec3(1, 0.97, 0.9).mul(spark).mul(0.55))
  // Warm directional in-scatter toward sun on snow faces.
  out = out.add(
    vec3(1, 0.86, 0.68).mul(max(0, dot(normalize(view), daylight))).mul(snowAmt).mul(0.07).mul(float(1).sub(night)),
  )
  return out
})
