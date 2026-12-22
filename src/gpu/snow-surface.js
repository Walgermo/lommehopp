/**
 * Shared snow / ice surface optics for WebGPU TSL.
 * Ports models from snow.glsl + ice.glsl; GGX glitter via optics.js
 * (shader-skills shading.glsl lineage — see NOTICE.txt).
 */
import {
  Fn,
  If,
  texture,
  float,
  vec2,
  vec3,
  vec4,
  max,
  min,
  abs,
  clamp,
  smoothstep,
  exp,
  exp2,
  dFdx,
  dFdy,
  cameraPosition,
  positionWorld,
  normalWorld,
  log2,
  pow,
  fract,
  floor,
  normalize,
  length,
  dot,
  mix,
  reflect,
} from 'three/tsl'
import { fb3, valueNoise, valueNoiseD, hash12 } from './noise.js'
import { calderaMap } from './caldera.js'
import { SNOW_SLOPE_RANGE, SNOW_TILE } from './snow-tile.js'
import { specularGGX } from './optics.js'
import { SnowLightingModel, useLightingModel } from './surface-lighting.js'

const rotXZ = (p) => vec2(p.x.mul(0.8).add(p.y.mul(0.6)), p.x.mul(-0.6).add(p.y.mul(0.8)))

/** One reading of the baked snow tile: slope in world X and Z, openness, height. */
const tileAt = (p, scale, turn) => {
  const cos = Math.cos(turn),
    sin = Math.sin(turn)
  const q = vec2(p.x.mul(cos).add(p.y.mul(sin)), p.y.mul(cos).sub(p.x.mul(sin)))
  const t = texture(calderaMap('snow'), q.mul(scale / SNOW_TILE))
  const g = t.rg.sub(0.5).mul(SNOW_SLOPE_RANGE)
  return vec4(g.x.mul(cos).sub(g.y.mul(sin)), g.x.mul(sin).add(g.y.mul(cos)), t.b, t.a)
}

/**
 * Grain for faces too steep for the tile laid flat, which would smear down
 * them: the same tile seen from the two sides (biplanar mapping).
 * @param {Node<vec3>} at world position
 * @param {Node<vec3>} normal world normal of the face
 * @param {Node<float>} amount 0 skips the reads
 * @returns {Node<vec4>} xyz = world-space height gradient, w = openness (about 1)
 */
export const snowSideGrain = Fn(([at, normal, amount]) => {
  // Derivatives need uniform control flow, so take them ahead of the branch.
  const dx = dFdx(at).toVar()
  const dy = dFdy(at).toVar()
  const map = calderaMap('snow')
  const read = (uv, du, dv, scale) => {
    const k = scale / SNOW_TILE
    return texture(map, uv.mul(k)).grad(du.mul(k), dv.mul(k))
  }
  const plane = (uv, du, dv) => {
    const grain = read(uv, du, dv, 1)
    const lumps = read(uv.add(1.7), du, dv, 0.31)
    const g = grain.rg.sub(0.5).mul(0.7).add(lumps.rg.sub(0.5).mul(0.34)).mul(SNOW_SLOPE_RANGE)
    return vec3(g, grain.b.sub(0.82).mul(0.6).add(lumps.b.sub(0.82).mul(0.7)).add(1))
  }
  const out = vec4(0, 0, 0, 1).toVar()
  If(amount.greaterThan(0.001), () => {
    const w = normal.xz.mul(normal.xz)
    const alongX = w.y.div(max(w.x.add(w.y), 1e-4)).toVar()
    const a = plane(at.zy, dx.zy, dy.zy).toVar()
    const b = plane(at.xy, dx.xy, dy.xy).toVar()
    out.assign(mix(vec4(0, a.y, a.x, a.z), vec4(b.x, b.y, 0, b.z), alongX))
  })
  return out
})

/**
 * The grain alone, at two scales, for the groomed parks and streets that
 * bring their own drifts and tracks.
 * @returns {Node<vec3>} xy = height gradient along p, z = openness (about 1)
 */
export const snowGrain = Fn(([p]) => {
  const grain = tileAt(p, 1, 0.35)
  const lumps = tileAt(p, 0.29, 1.9)
  const open = grain.z.sub(0.82).mul(0.6).add(lumps.z.sub(0.82).mul(0.7)).add(1)
  return vec3(grain.xy.mul(0.65).add(lumps.xy.mul(0.34)), open)
})

/** The snow tile as loose lumps, for the crumbs along a ski track. */
export const snowClumps = (p) => tileAt(p, 1, 0.9)

/**
 * Surface relief of settled snow: wind ridges, then the baked grain at three
 * unrelated scales and angles so that no repeat shows. The tile's mip chain
 * averages the grain out with distance, which procedural noise cannot do.
 * @returns {Node<vec3>} xy = gradient, z = openness of the cavities (about 1)
 */
export const snowWindGradient = Fn(([p, glass, fluff, footprint]) => {
  const wind = fb3(p.mul(vec2(1.4, 3.8)).add(vec2(0.25, 0.6).mul(valueNoise(p.mul(0.7)))))
  const drift = fb3(p.mul(vec2(1.3, 3.7)).add(wind.mul(0.81)))
  const swept = smoothstep(0.28, 0.81, glass.add(float(0.46).sub(drift).mul(0.47)))
  const loose = float(1).sub(swept.mul(0.72))
  const grain = tileAt(p, 1, 0.35)
  const lumps = tileAt(p, 0.29, 1.9)
  const swell = tileAt(p, 0.061, 2.6)
  // The grain lies in patches: sifted in the lee, scoured on the crests.
  const patch = smoothstep(0.3, 0.72, wind)
  const ripples = valueNoiseD(p.mul(vec2(0.79, 1.72)).add(wind.mul(0.14)).mul(vec2(1.6, 5.3)))
  let gradient = grain.xy
    .mul(mix(float(0.5), float(0.85), patch))
    .add(lumps.xy.mul(mix(float(0.42), float(0.24), patch)))
    .add(swell.xy.mul(0.2))
    .add(ripples.yz.mul(0.016))
    .mul(loose)
  // Sastrugi: packed windward face + steeper lee lip (near field).
  const blades = fb3(p.mul(vec2(5, 0.38)))
  const q = vec2(p.x.mul(0.38), p.y.mul(1.7)).add(vec2(0.1, 0.82).mul(wind)).add(vec2(0, blades.mul(0.29)))
  const wave = valueNoiseD(q)
  const edge = smoothstep(0.51, 0.95, wave.x)
  const nearMask = float(1)
    .sub(smoothstep(0.038, 0.16, footprint))
    .mul(float(1).sub(swept))
    .mul(float(1).sub(smoothstep(0.5, 1.1, fluff)))
  gradient = gradient.add(wave.yz.mul(vec2(0.03, 0.066)).mul(float(0.43).add(edge.mul(1.62))).mul(nearMask))
  const open = grain.z.sub(0.82).mul(0.6).add(lumps.z.sub(0.82).mul(0.7)).mul(loose).add(1)
  return vec3(gradient.x, gradient.y, open)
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

// Integer-valued cells only, so the hash stays exact down the whole course
// (sin() hashes fall apart in float32 a few hundred cells out).
const cellHash = Fn(([cell]) => {
  const q = fract(cell.mod(4096).xyx.mul(vec3(0.1031, 0.103, 0.0973))).toVar()
  q.addAssign(dot(q, q.yzx.add(33.33)))
  return fract(q.xxy.add(q.yzz).mul(q.zyx))
})

// One layer of crystals: each cell holds one mirror facet, tilted at random.
// It flashes only while it throws the sun at the eye.
const crystals = Fn(([p, N, R, L, density]) => {
  const at = p.mul(density)
  const h = cellHash(floor(at))
  const d = fract(at).sub(0.5).sub(h.xy.sub(0.5).mul(0.6))
  const tilt = vec3(h.x.sub(0.5), h.z.sub(0.5), h.y.sub(0.5)).mul(1.5)
  const flash = smoothstep(0.972, 0.998, dot(normalize(R.add(tilt)), L))
  return flash.mul(smoothstep(0.02, 0.1, dot(d, d)).oneMinus()).mul(h.z.mul(h.z).mul(1.6).add(0.25))
})

/**
 * Sun glitter of single snow crystals. The crystals get coarser with distance
 * in octaves so that each stays about two pixels wide: they neither shimmer
 * nor vanish, and always look like points of light (Bowles & Wang 2015).
 * @returns {Node<vec3>} light per unit of sun radiance
 */
export const snowGlitter = Fn(([p, N, V, L, footprint, night, quality]) => {
  // Size the cells by the mean of both screen axes, or grazing glints smear.
  const narrow = min(length(dFdx(p)), length(dFdy(p)))
  const pixel = max(narrow.mul(footprint).sqrt(), 1e-5)
  const sunlit = smoothstep(0.015, 0.27, max(0, dot(N, L)))
  const R = reflect(V.negate(), N)
  // Between 500 and 6 cells per unit; blend the two nearest octaves. Fewer
  // cells up close would swell the glints into pale discs in the macro views.
  const level = clamp(log2(float(0.29).div(pixel)), 2.6, 8.99).toVar()
  const octave = floor(level)
  const blend = fract(level)
  const q = rotXZ(p)
  const glint = crystals(q, N, R, L, exp2(octave)).toVar()
  If(quality.greaterThan(0.5), () => {
    const finer = crystals(q.add(7.3), N, R, L, exp2(octave.add(1)))
    glint.assign(mix(glint, finer, blend))
  }).Else(() => {
    // One octave on ytelse: fade it out before the cells change size.
    glint.mulAssign(float(1).sub(abs(blend.mul(2).sub(1))))
  })
  const fade = smoothstep(0.03, 0.09, footprint).oneMinus()
  return vec3(1, 0.985, 0.95).mul(glint).mul(sunlit).mul(fade).mul(float(1).sub(night.mul(0.5)))
})

/**
 * Add sun glitter to a Phong snow material. It takes the light's shadowed
 * colour, so it goes out in the shade. The low tier keeps the plain material.
 * @param {number} tier 0 = ytelse
 * @param {Node<float>} loose share of loose crystals, 0 where the snow is packed or painted
 */
export function snowSparkle(material, tier, loose) {
  if (!tier) return material
  return useLightingModel(material, function snowSparkleLight() {
    const p = positionWorld.xz
    const footprint = max(length(dFdx(p)), length(dFdy(p)))
    const V = normalize(cameraPosition.sub(positionWorld))
    return new SnowLightingModel({
      gloss: true,
      sun: (L) => snowGlitter(p, normalWorld, V, L, footprint, float(0), float(tier)).mul(loose).mul(0.73),
    })
  })
}

/** Soft HDR ceiling for sparse glints: linear to ~1, never above `peak`. */
const glintCeiling = (x, peak = 4) => x.div(x.div(peak).add(1))

/**
 * View-dependent sun terms of a snow bed for one light (world direction L),
 * per unit of the light's radiance: specular glint lobes, wet glaze, ice GGX
 * and the forward scatter of loose powder lit from behind. Evaluated by
 * SnowLightingModel with the light's shadowed colour, so these vanish in
 * shadow and scale with the weather (the old emissive versions did neither).
 * Compact/rim/wall come from the ski-bed imprint (0 when inactive).
 */
export const snowSunLight = Fn(([N, V, L, night, glass, fluff, rut, swept, compact, rim, wall]) => {
  const sunlit = smoothstep(0.015, 0.27, max(0, dot(N, L)))
  const viewRefl = reflect(V.negate(), N)
  const glint = max(0, dot(normalize(viewRefl), L))
  const grazing = pow(float(1).sub(clamp(dot(N, V), 0, 1)), 3)
  const burnished = compact.mul(smoothstep(0.01, 0.22, abs(wall))).mul(float(1).sub(swept))
  const powder = clamp(fluff.add(rim), 0, 1).mul(float(1).sub(compact)).mul(float(1).sub(swept))
  // Forward scatter: light through the loose top layer towards the viewer.
  const backlight = clamp(float(0.5).sub(dot(V, L).mul(0.5)), 0, 1)
  let light = vec3(0.11, 0.12, 0.14).mul(powder).mul(backlight).mul(backlight).mul(float(1).sub(night.mul(0.85)))
  light = light.add(
    vec3(1, 0.91, 0.748)
      .mul(float(0.08).add(swept.mul(0.48)).add(burnished.mul(0.18)))
      .mul(pow(glint, float(26).add(swept.mul(63)).add(burnished.mul(50)).sub(powder.mul(14)))),
  )
  // Wet glaze + ice GGX — narrow lobes only.
  const wet = smoothstep(0.46, 0.86, swept.mul(0.63).add(glass.mul(0.39)).add(rut.mul(0.74)))
  light = light.add(wet.mul(vec3(0.73, 0.86, 1)).mul(float(0.22).mul(pow(glint, 113)).add(grazing.mul(0.05))))
  const iceRough = mix(float(0.22), float(0.05), swept.mul(0.65).add(compact.mul(0.35)))
  const ggx = specularGGX(N, V, L, iceRough, float(0.035))
  light = light.add(vec3(0.95, 0.97, 1).mul(ggx).mul(float(0.28).add(swept.mul(0.45))).mul(float(1).sub(night.mul(0.5))))
  return glintCeiling(light).mul(sunlit)
})

/**
 * Sky-lit terms of a snow bed (radiance): grazing blue on swept crust, the
 * blue bank / track-wall tint, a Fresnel sky rim and the ski-bed bounce.
 * Indirect light: SnowLightingModel multiplies it by the ambient occlusion.
 * The old "sky fill in shade" is gone: the hemisphere light already lights
 * the diffuse (it was counted twice).
 */
export const snowSkyLight = Fn(([N, V, night, swept, rut, bounceTint, compact, bankLight, faces]) => {
  const grazing = pow(float(1).sub(clamp(dot(N, V), 0, 1)), 3)
  let light = vec3(0.13, 0.237, 0.31)
    .mul(swept)
    .mul(grazing.add(faces.mul(0.06)))
    .mul(float(1).sub(night.mul(0.72)))
  light = light.add(
    vec3(0.042, 0.125, 0.22)
      .mul(bankLight.add(grazing.mul(0.18)).add(rut.mul(0.06)))
      .mul(float(1).sub(night.mul(0.8)))
      .mul(float(1).sub(swept)),
  )
  const rimF = pow(float(1).sub(clamp(dot(N, V), 0, 1)), 2.6)
  light = light.add(vec3(0.55, 0.72, 0.92).mul(rimF).mul(float(0.12).add(swept.mul(0.08))).mul(float(1).sub(night.mul(0.55))))
  return light.add(bounceTint.mul(float(0.015).add(compact.mul(0.03))))
})

/** Horizon frost sparkle + warm/cool face contrast for summit/coast snow. */
export const horizonSnowAccent = Fn(([col, nrm, view, daylight, night, snowAmt, grit]) => {
  const V = normalize(view.negate())
  const NoV = clamp(dot(nrm, V), 0, 1)
  const fresnel = pow(float(1).sub(NoV), 2.6)
  const sunlit = smoothstep(-0.08, 0.42, dot(nrm, daylight))
  // Cool blue in shade, warm cream in sun — applied as a soft multiply on snow only.
  // Cool shade only — sun side stays at base energy to avoid horizon white-out.
  const tone = mix(vec3(0.82, 0.9, 1.04), vec3(1), sunlit)
  let out = mix(col, col.mul(tone), snowAmt.mul(0.4))
  out = out.add(
    vec3(0.55, 0.72, 0.92)
      .mul(fresnel)
      .mul(snowAmt)
      .mul(float(0.08).add(sunlit.mul(0.04)))
      .mul(float(1).sub(night.mul(0.5))),
  )
  const cell = floor(nrm.xy.mul(180).add(grit.mul(40)))
  const fleck = hash12(cell)
  const spark = smoothstep(0.97, 0.998, fleck).mul(sunlit).mul(snowAmt).mul(float(1).sub(night))
  out = out.add(vec3(1, 0.97, 0.9).mul(spark).mul(0.28))
  out = out.add(
    vec3(1, 0.88, 0.72).mul(max(0, dot(normalize(view), daylight))).mul(snowAmt).mul(0.03).mul(float(1).sub(night)),
  )
  return out
})
