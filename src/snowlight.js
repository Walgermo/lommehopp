import * as T from 'three/webgpu'

// Quadrature over the illuminated snow. The centre and four off-axis rays
// represent the hot spot and its skirt, even when the centre misses a lip.
const rays = [
  [0, 0],
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
]
export function snowLight(lamp, terrain) {
  const beam = new T.Vector4()
  const axis = new T.Vector3(),
    side = new T.Vector3(),
    up = new T.Vector3()
  const ray = new T.Vector3(),
    point = new T.Vector3()
  const patches = rays.map(() => new T.Vector4(0, 0, 0, 0))
  const normals = rays.map(() => new T.Vector3())
  const uniforms = {
    beam: { value: beam },
    axis: { value: axis },
    source: { value: lamp.position },
    tint: { value: lamp.color },
    projector: { value: lamp.shadow.matrix },
    beamDepth: { value: null },
    patchLight: { value: patches },
    patchNormal: { value: normals },
  }
  // The renderer creates the depth texture during its first shadow pass.
  function bind() {
    uniforms.beamDepth.value = lamp.shadow.map?.depthTexture ?? null
  }
  function gap(t) {
    point.copy(lamp.position).addScaledVector(ray, t)
    return point.y - terrain.height(point.x, -point.z)
  }
  function aim() {
    axis.subVectors(lamp.target.position, lamp.position).normalize()
    side.set(-axis.z, 0, axis.x).normalize()
    up.crossVectors(side, axis)
    beam.set(
      Math.cos(lamp.angle),
      Math.cos(lamp.angle * (1 - lamp.penumbra)),
      1 / lamp.distance,
      lamp.intensity,
    )
    const width = Math.tan(lamp.angle * 0.51)
    for (let i = 0; i < rays.length; i++) {
      const [x, y] = rays[i]
      ray
        .copy(axis)
        .addScaledVector(side, x * width)
        .addScaledVector(up, y * width)
        .normalize()
      const patch = patches[i]
      patch.w = 0
      let lo = 0,
        hi = 0.15
      while (hi < 18 && gap(hi) > 0) {
        lo = hi
        hi = hi * 1.26 + 0.22
      }
      if (hi >= 18) continue
      for (let j = 0; j < 8; j++) {
        const mid = (lo + hi) * 0.5
        if (gap(mid) > 0) lo = mid
        else hi = mid
      }
      gap(lo)
      const [sx, ss] = terrain.slope(point.x, -point.z)
      const normal = normals[i].set(-sx, 1, ss).normalize()
      const incidence = Math.max(0, -normal.dot(ray))
      // Flux from one angular sample times snow albedo / pi. Limit
      // grazing patches as they spread over a much larger footprint.
      const flux = (lamp.intensity * (i === 0 ? 0.144 : 0.083) * 0.86) / Math.PI
      patch.set(point.x, point.y + 0.028, point.z, flux * Math.min(1, incidence * 4))
    }
  }
  return { uniforms, bind, aim }
}
