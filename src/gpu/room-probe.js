import {
  Fn,
  cubeTexture,
  float,
  getParallaxCorrectNormal,
  mix,
  normalWorld,
  pmremTexture,
  positionWorld,
  smoothstep,
  vec3,
} from 'three/tsl'

// Project a single prefiltered capture onto the walls of a room. The
// capture can be off centre, e.g. just above a dining table. Keep the
// original lookup direction for fragments thrown out of the room.
export function roomProbe(texture, origin, bounds, diffuse = texture) {
  const size = bounds.getSize(origin.clone())
  const centre = bounds.getCenter(origin.clone())
  const offset = vec3(centre.clone().sub(origin))
  const radius = positionWorld.sub(vec3(centre)).abs().div(vec3(size))
  const inside = smoothstep(0.5, 0.54, radius.x.max(radius.y).max(radius.z)).oneMinus()
  function project(ray) {
    const hit = getParallaxCorrectNormal(ray, vec3(size), vec3(centre))
    return hit.add(offset).normalize()
  }

  // EnvironmentNode supplies the diffuse and specular lobes separately.
  // Leave irradiance alone. Replace only the direction of the existing
  // specular lookup, fading out the correction for broad rough lobes.
  function environment(gain) {
    return Fn(({ context }) => {
      const ray = context.getUV()
      const level = context.getTextureLevel()
      if (ray === normalWorld) return pmremTexture(diffuse, ray, level)
      const gloss = smoothstep(0.2, 0.68, level).oneMinus()
      const direction = mix(ray, project(ray), gloss.mul(inside))
      // The offline cube contains six explicitly prefiltered levels.
      const specular =
        diffuse === texture
          ? pmremTexture(texture, direction, level)
          : cubeTexture(texture, direction).level(level.mul(float(2).sub(level)).mul(5)).rgb
      return specular.mul(gloss.mul(gain - 1).add(1))
    })()
  }

  return { environment, sample: (ray, level) => pmremTexture(texture, project(ray), level) }
}
