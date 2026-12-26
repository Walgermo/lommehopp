/**
 * Shared water / dielectric optics in TSL.
 * Exact Fresnel after gokayfem/shader-skills `glsl/water.glsl` (MIT — NOTICE.txt).
 * GGX helpers follow shader-skills `glsl/shading.glsl` (Filament-style artist units).
 */
import {
  Fn,
  float,
  vec3,
  max,
  abs,
  clamp,
  sqrt,
  select,
  normalize,
  dot,
  exp,
} from 'three/tsl'

/** Refractive indices for air, ice at 550 nm (Warren & Brandt 2008) and water. */
export const ETA_AIR = 1
export const ETA_ICE = 1.311
export const ETA_WATER = 1.333

/**
 * Exact unpolarized dielectric Fresnel.
 * @param {import('three/tsl').Node} cosIncident  N·V (or N·L); absolute value taken
 * @param {number|import('three/tsl').Node} etaIncident
 * @param {number|import('three/tsl').Node} etaTransmitted
 */
export const fresnelDielectric = Fn(([cosIncident, etaIncident, etaTransmitted]) => {
  const ci = clamp(abs(cosIncident), 0, 1)
  const ei = max(etaIncident, 1e-6)
  const et = max(etaTransmitted, 1e-6)
  const sinT2 = ei.mul(ei).div(et.mul(et)).mul(max(0, float(1).sub(ci.mul(ci))))
  const tir = sinT2.greaterThanEqual(1)
  const ct = sqrt(max(0, float(1).sub(sinT2)))
  const rs = ei.mul(ci).sub(et.mul(ct)).div(max(ei.mul(ci).add(et.mul(ct)), 1e-6))
  const rp = et.mul(ci).sub(ei.mul(ct)).div(max(et.mul(ci).add(ei.mul(ct)), 1e-6))
  const f = clamp(float(0.5).mul(rs.mul(rs).add(rp.mul(rp))), 0, 1)
  return select(abs(ei.sub(et)).lessThan(1e-7), float(0), select(tir, float(1), f))
})

/**
 * Microfacet GGX specular for one light (pi folded / artist units).
 * roughness is perceptual [0,1]; returns scalar intensity to multiply by light colour.
 */
export const specularGGX = Fn(([n, v, l, roughness, f0]) => {
  const h = normalize(v.add(l))
  const NoL = clamp(dot(n, l), 0, 1)
  const NoV = max(dot(n, v), 1e-4)
  const NoH = clamp(dot(n, h), 0, 1)
  const VoH = clamp(dot(v, h), 0, 1)
  const alpha = max(roughness, 0.045)
  const a2 = alpha.mul(alpha)
  const d = NoH.mul(NoH).mul(a2.sub(1)).add(1)
  const D = a2.div(float(Math.PI).mul(d).mul(d))
  const gv = NoL.mul(sqrt(NoV.mul(NoV).mul(float(1).sub(a2)).add(a2)))
  const gl = NoV.mul(sqrt(NoL.mul(NoL).mul(float(1).sub(a2)).add(a2)))
  const V = float(0.5).div(max(gv.add(gl), 1e-6))
  const m = clamp(float(1).sub(VoH), 0, 1)
  const m2 = m.mul(m)
  const F = f0.add(float(1).sub(f0).mul(m2.mul(m2).mul(m)))
  return float(Math.PI).mul(D).mul(V).mul(F).mul(NoL)
})

/** Beer–Lambert RGB transmittance. */
export const beerTransmittance = Fn(([extinction, pathLength]) => {
  return exp(max(extinction, vec3(0)).negate().mul(max(pathLength, 0)))
})
