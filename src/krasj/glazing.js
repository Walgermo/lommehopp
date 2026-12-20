import { cameraWorldMatrix, dot, float, mix, normalView, positionViewDirection, smoothstep, texture, vec3 } from 'three/tsl'
import { ETA_AIR, fresnelDielectric } from '../gpu/optics.js'
import { skyReflectionUV } from '../toy-reflection.js'

// The pane and its loose shards sample the same captured weather and room
// light. No extra scene capture is needed when the shopfront blows out.
export function glazing(sky, evening, light) {
  const ray = positionViewDirection.negate().reflect(normalView).transformDirection(cameraWorldMatrix)
  const skyLight = sky ? texture(sky.toySky.value).sample(skyReflectionUV(ray)).level(1).rgb : vec3(1)
  const sill = (evening ? vec3(0.09, 0.13, 0.21) : vec3(0.54, 0.65, 0.71)).add(light?.glow ?? vec3(0))
  const reflection = mix(sill, skyLight, smoothstep(-0.22, 0.12, ray.y))
  const fresnel = fresnelDielectric(dot(positionViewDirection, normalView), ETA_AIR, 1.52)
  const flash = sky ? smoothstep(0.96, 0.999, dot(ray, sky.daylight)).mul(sky.weather.x.mul(-0.8).add(1)) : float(0)
  return { reflection, fresnel, flash }
}
