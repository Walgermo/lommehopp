import { detailEnabled } from '../gpu/detail-policy.js'
import { useLightingModel } from '../gpu/surface-lighting.js'
import { BRDF_Lambert, diffuseColor, normalView } from 'three/tsl'
import * as T from 'three/webgpu'
import {
  Fn,
  If,
  float,
  vec2,
  vec3,
  mat2,
  attribute,
  varying,
  property,
  vec4,
  positionLocal,
  cameraPosition,
  mix,
  max,
  min,
  abs,
  exp,
  length,
  smoothstep,
  clamp,
  dFdx,
  dFdy,
  fract,
  floor,
  transpose,
  normalize,
  normalWorld,
  pow,
  dot,
  sin,
} from 'three/tsl'
import { fb3, valueNoise, valueNoiseD, hash12 } from '../gpu/noise.js'
import { ETA_AIR, ETA_ICE, fresnelDielectric, specularGGX } from '../gpu/optics.js'
import { terrainNormalView } from '../gpu/terrain-normal.js'

const R = mat2(0.8, 0.6, -0.6, 0.8)

/** Ice shelf MeshLambertNodeMaterial — ports frost shading from ice.js onBeforeCompile. */
export function makeIceMaterial(reflectBank) {
  const reflection = property('vec4')
  const mat = new T.MeshLambertNodeMaterial({ side: T.DoubleSide })
  const shelf = varying(vec3(), 'iceShelf')
  const toRim = varying(float(), 'iceRim')
  const rimAttr = attribute('rim', 'float')

  if (detailEnabled('transmission'))
    useLightingModel(mat, function shelfLight() {
      return new (class extends T.PhongLightingModel {
        direct({ lightDirection, lightColor, reflectedLight }) {
          const nl = normalView.dot(lightDirection)
          const clear = exp(toRim.abs().mul(-2.2)).mul(0.24)
          const light = nl.saturate().mul(clear.oneMinus()).add(nl.negate().saturate().mul(clear))
          reflectedLight.directDiffuse.addAssign(
            lightColor.mul(light).mul(BRDF_Lambert({ diffuseColor: diffuseColor.rgb })),
          )
        }
      })(false)
    })
  mat.positionNode = Fn(() => {
    shelf.assign(positionLocal)
    toRim.assign(rimAttr)
    return positionLocal
  })()

  mat.colorNode = Fn(() => {
    const q = shelf.xz
    const px = max(length(dFdx(q)), length(dFdy(q)))
    const nearIce = float(1).sub(smoothstep(0.04, 0.17, px))
    const d = max(0, toRim)
    const drift = fb3(R.mul(q).mul(vec2(0.23, 0.74)))
    const glass = valueNoise(q.mul(3.4))
    const rind = exp(d.mul(-2.2)).mul(float(0.47).add(float(0.53).mul(glass)))
    const shear = float(0.39).mul(drift.sub(0.5)).add(float(0.053).mul(glass.sub(0.5)))
    const cut = float(0).toVar()
    // Two crack directions
    for (const [j, period] of [
      [0, 7.21],
      [1, 3.86],
    ]) {
      const a = j === 0 ? R.mul(q) : transpose(R).mul(q)
      const slope = abs(fract(float(0.22).mul(a.y)).sub(0.5))
      const line = a.x.add(float(0.27).mul(a.y)).add(float(1.61).mul(slope)).add(shear).add(float(1.13).mul(valueNoise(a.mul(0.18))))
      const gap = abs(fract(line.div(period)).sub(0.5)).mul(period)
      const width = float(0.012).add(min(0.06, px.mul(0.49)))
      const crack = float(0.93).mul(exp(gap.negate().div(width))).add(float(0.26).mul(exp(gap.negate().div(0.091))))
      const echo = float(0.34).mul(exp(abs(gap.sub(float(0.094).mul(glass)).sub(0.03)).negate().div(width)))
      cut.addAssign(
        crack.add(echo).mul(smoothstep(0.16, 0.61, drift.add(float(0.25).mul(glass)).sub(float(0.21).mul(j)))),
      )
    }
    const bubbles = float(0).toVar()
    If(nearIce.greaterThan(0), () => {
      const cell = R.mul(q).add(float(0.021).mul(glass)).mul(10)
      const id = floor(cell)
      const jitter = vec2(hash12(id), hash12(id.add(7)))
      const r = length(fract(cell).sub(float(0.24).add(float(0.52).mul(jitter))).mul(vec2(0.95, 1.17)))
      const radius = float(0.04).add(float(0.19).mul(hash12(id.sub(13))))
      const aa = max(0.014, px.mul(6))
      const raft = smoothstep(0.51, 0.69, glass.mul(0.4).add(float(0.6).mul(drift)).add(float(0.18).mul(cut)))
      bubbles.assign(raft.mul(nearIce).mul(min(1, radius.div(aa))).mul(float(1).sub(smoothstep(radius.sub(aa), radius.add(aa), r))))
    })
    const airborne = mix(float(0.5), valueNoise(R.mul(q).mul(vec2(4, 24)).add(shear)), nearIce)
    const rime = smoothstep(
      0.54,
      0.78,
      float(0.68).mul(drift).add(float(0.18).mul(glass)).add(float(0.14).mul(airborne)).add(float(0.14).mul(rind)),
    )
    const layer = mix(vec3(0.023, 0.13, 0.2), vec3(0.15, 0.42, 0.55), drift)
      .add(vec3(0.14, 0.21, 0.21).mul(airborne).mul(0.22))
      .toVar()
    layer.assign(
      mix(
        layer,
        vec3(0.46, 0.81, 0.88),
        clamp(float(0.81).mul(cut).add(float(0.74).mul(rind)).add(float(0.56).mul(bubbles)), 0, 1),
      ),
    )
    const albedo = mix(layer, vec3(0.71, 0.84, 0.91), rime.mul(0.89)).toVar()
    If(toRim.lessThan(0), () => {
      const chips = valueNoise(q.mul(19).add(shelf.y.mul(6)))
      const wet = smoothstep(-0.06, 0.14, shelf.y.add(float(0.046).mul(chips)))
      const milk = smoothstep(0.32, 0.89, float(0.69).mul(glass).add(float(0.31).mul(chips))).add(float(0.41).mul(cut))
      albedo.assign(mix(vec3(0.012, 0.07, 0.11), vec3(0.55, 0.72, 0.8), milk).mul(float(0.55).add(float(0.45).mul(wet))))
    })
    if (reflectBank) {
      // Exchange diffuse return for the same distant landscape as the
      // fjord. Keep the broken edge and the underside out of the film.
      reflection.assign(vec4(0))
      If(toRim.greaterThanEqual(0).and(cameraPosition.y.greaterThan(shelf.y)), () => {
        const eye = cameraPosition.sub(shelf)
        const V = normalize(eye)
        // Broad relief from the original shelf. Subpixel scratches only
        // widen the reflection, so they cannot jump across the skyline.
        const N = normalize(vec3(glass.sub(0.5).mul(0.018), 1, drift.sub(0.5).mul(0.035)))
        const clear = rime.mul(0.9).oneMinus().mul(rind.mul(0.5).oneMinus())
        const fraction = fresnelDielectric(dot(N, V), ETA_AIR, ETA_ICE).mul(clear)
        const blur = float(0.022).add(rime.mul(0.06)).add(min(1, cut).mul(0.03))
        const ray = V.negate().reflect(N)
        reflection.assign(vec4(reflectBank(ray, blur, length(eye)).mul(fraction), clear))
        albedo.mulAssign(fraction.oneMinus())
      })
    }
    return albedo
  })()

  // Scratch / striation normals + near-zero roughness GGX glaze.
  mat.normalNode = Fn(() => {
    const q = shelf.xz
    const scratch = valueNoiseD(q.mul(vec2(42, 4.1)))
    const glaze = valueNoiseD(q.mul(vec2(9.5, 18)))
    return terrainNormalView(
      scratch.y.mul(0.035).add(glaze.y.mul(0.012)),
      scratch.z.mul(0.02).add(glaze.z.mul(0.018)),
    )
  })()

  mat.emissiveNode = Fn(() => {
    const q = shelf.xz
    const V = normalize(cameraPosition.sub(shelf))
    const N = normalWorld
    const sunDir = normalize(vec3(-0.84, 0.48, -0.62))
    const sunlit = smoothstep(0.02, 0.35, max(0, dot(N, sunDir)))
    const glass = valueNoise(q.mul(3.4))
    const rough = mix(float(0.06), float(0.035), glass)
    const glaze = specularGGX(N, V, sunDir, rough, float(0.05)).mul(vec3(0.9, 0.96, 1)).mul(sunlit)
    const grazing = pow(float(1).sub(clamp(dot(N, V), 0, 1)), 2.8)
    const rim = vec3(0.45, 0.7, 0.88).mul(grazing).mul(0.16)
    const cell = floor(q.mul(48))
    const fleck = hash12(cell)
    const spark = smoothstep(0.96, 0.999, fleck)
      .mul(pow(abs(sin(fleck.mul(211).add(dot(V, vec3(17, 29, 11))))), 14))
      .mul(sunlit)
    const glints = glaze.add(vec3(1, 0.97, 0.9).mul(spark).mul(0.28)).mul(0.28)
    const edge = rim.mul(detailEnabled('transmission') ? 0.15 : 0.28)
    return glints.add(reflectBank ? reflection.rgb.add(edge.mul(reflection.a.oneMinus())) : edge)
  })()

  return mat
}
