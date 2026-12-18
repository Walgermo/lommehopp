import {
  Fn,
  float,
  vec2,
  vec3,
  mix,
  fract,
  floor,
  abs,
  sin,
  max,
  min,
  pow,
  clamp,
  acos,
  exp,
  smoothstep,
  dot,
  sqrt,
  length,
} from 'three/tsl'

/** Compact value-noise shared by alpine, finish, forest and FX TSL ports. */

export const hash12 = Fn(([p]) => {
  const q = floor(p)
  const n = q.x.add(q.y.mul(57)).mul(12.9898)
  return fract(sin(n).mul(43758.5453))
})

const quinticFade = Fn(([f]) => f.mul(f).mul(f).mul(f.mul(f.mul(6).sub(15)).add(10)))

const quinticFadeDeriv = Fn(([f]) => float(30).mul(f).mul(f).mul(f.mul(f.sub(2)).add(1)))

/** @returns {Node<vec3>} x = value, yz = analytic derivatives */
export const valueNoiseD = Fn(([p]) => {
  const i = floor(p)
  const f = fract(p)
  const u = quinticFade(f)
  const du = quinticFadeDeriv(f)
  const a = hash12(i)
  const b = hash12(i.add(vec2(1, 0)))
  const c = hash12(i.add(vec2(0, 1)))
  const d = hash12(i.add(vec2(1, 1)))
  const k1 = b.sub(a)
  const k2 = c.sub(a)
  const k3 = a.sub(b).sub(c).add(d)
  const value = a.add(k1.mul(u.x)).add(k2.mul(u.y)).add(k3.mul(u.x).mul(u.y))
  return vec3(value, du.mul(vec2(k1.add(k3.mul(u.y)), k2.add(k3.mul(u.x)))))
})

export const valueNoise = Fn(([p]) => valueNoiseD(p).x)

const rot = (v) => vec2(v.x.mul(0.8).add(v.y.mul(0.6)), v.x.mul(-0.6).add(v.y.mul(0.8)))

export const fb = Fn(([p]) =>
  valueNoise(p)
    .mul(0.54)
    .add(valueNoise(rot(p.mul(2.03)).add(17)).mul(0.27))
    .add(valueNoise(p.mul(4.19).sub(8)).mul(0.13))
    .add(valueNoise(rot(p.mul(8.37))).mul(0.06)),
)

export const fb3 = Fn(([p]) =>
  valueNoise(p)
    .mul(0.58)
    .add(valueNoise(rot(p.mul(2.05)).add(13)).mul(0.28))
    .add(valueNoise(p.mul(4.13).sub(7)).mul(0.14)),
)

export const ridge = Fn(([p]) => float(1).sub(abs(fb(p).mul(2).sub(1))))

export const phaseHG = Fn(([mu, g]) => {
  const g2 = g.mul(g)
  return float(1)
    .sub(g2)
    .div(float(12.5663706).mul(pow(max(float(1).add(g2).sub(g.mul(2).mul(mu)), 1e-6), 1.5)))
})

export const sunDisk = Fn(([rd, sunDir, angularRadius, pixelAngle]) => {
  const ang = acos(clamp(dot(rd, sunDir), -1, 1))
  const edge = float(1).sub(smoothstep(angularRadius.sub(pixelAngle), angularRadius.add(pixelAngle), ang))
  const r = clamp(ang.div(angularRadius), 0, 1)
  const muLimb = sqrt(max(float(1).sub(r.mul(r)), 0))
  return edge.mul(pow(vec3(muLimb), vec3(0.397, 0.503, 0.652)))
})

export const heightFog = Fn(([rd, t, a, b]) => {
  const rise = t.mul(rd.y).mul(b)
  const x = abs(rise)
  const small = float(1).sub(x.mul(float(0.5).sub(x.div(6))))
  const large = float(1).sub(exp(x.negate())).div(max(x, 1e-6))
  const mean = mix(large, small, float(1).sub(smoothstep(0.008, 0.012, x)))
  return float(1).sub(exp(a.negate().mul(exp(min(rise, 0).negate())).mul(t).mul(mean)))
})

export const airColor = Fn(([rd, daylight, night]) => {
  const mu = dot(rd, daylight)
  const day = vec3(0.7, 0.829, 0.97).add(
    vec3(0.34, 0.181, 0.046).mul(min(1.5, float(1.62).mul(phaseHG(mu, float(0.61))))),
  )
  const dark = vec3(0.166, 0.269, 0.452).add(vec3(0.062, 0.113, 0.157).mul(min(1, phaseHG(mu, float(0.72)))))
  return mix(day, dark, night)
})

export const skyGrade = Fn(([c, d, cloud, weather]) => {
  const edge = exp(max(d.y, 0).mul(-5))
  const pink = mix(vec3(0.23, 0.37, 0.74), vec3(1, 0.47, 0.28), edge)
  const blue = mix(vec3(0.026, 0.053, 0.214), vec3(0.66, 0.3, 0.32), edge.mul(edge))
  const grey = mix(vec3(0.31, 0.388, 0.492), vec3(0.737, 0.801, 0.86), edge.mul(0.58).add(cloud.mul(0.54)))
  const base = mix(mix(c, pink, float(0.6).mul(max(weather.y, 0))), grey, weather.x)
  return mix(base, blue.mul(float(0.85).add(cloud.mul(0.35))), max(weather.y.negate(), 0))
})

export const valleyMist = Fn(([color, p, time, weather, night]) => {
  // Height-bounded inversion; skip when above the mist lid.
  const below = float(1).sub(smoothstep(-120, -118, p.y))
  const t = min(1, float(-211).div(min(p.y, -1e-3)))
  const point = p.xz.mul(t)
  const q0 = point.add(vec2(-1.3, 0.25).mul(time))
  const shear = valueNoise(q0.mul(0.004))
  const q = vec2(q0.x, q0.y.add(float(144).mul(shear.sub(0.5))).add(q0.x.mul(0.18)))
  const bank = fb3(q.mul(vec2(0.0048, 0.0026)))
  const ripple = fb3(q.mul(vec2(0.024, 0.015)))
  const lid = float(-209).add(float(100).mul(bank.sub(0.5))).add(float(32).mul(ripple.sub(0.5)))
  const contact = smoothstep(-33, 54, lid.sub(p.y))
  const pooling = smoothstep(490, 1480, length(point))
  const coverage = smoothstep(0.38, 0.86, bank.add(float(0.21).mul(ripple.sub(0.5))).add(weather.x.mul(0.12)))
  const alpha = contact.mul(coverage).mul(pooling).mul(float(0.42).add(weather.x.mul(0.31))).mul(below)
  const light = mix(vec3(0.76, 0.85, 0.96), vec3(0.15, 0.22, 0.36), night).add(
    vec3(0.19, 0.058, -0.03).mul(max(weather.y, 0)),
  )
  return mix(color, light.mul(float(0.92).add(ripple.mul(0.16))), alpha)
})
