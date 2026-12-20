import * as T from 'three/webgpu'
import {
  Fn,
  Loop,
  cameraPosition,
  dot,
  float,
  mix,
  modelWorldMatrixInverse,
  positionGeometry,
  positionWorld,
  smoothstep,
  texture3D,
  uniform,
  uv,
  varying,
  vec3,
  vec4,
} from 'three/tsl'

// One 32 KiB volume feeds both the lightweight slices and the near plume.
// Keep ownership with the scene so multiple particle batches can share it.
const side = 32
export function smokeNoise(random) {
  const noise = new T.Data3DTexture(
    Uint8Array.from({ length: side ** 3 }, () => random() * 256),
    side,
    side,
    side,
  )
  noise.format = T.RedFormat
  noise.minFilter = noise.magFilter = T.LinearFilter
  noise.wrapS = noise.wrapT = noise.wrapR = T.RepeatWrapping
  noise.needsUpdate = true
  return noise
}

// A slice travelling through the volume. The outer eddies roll together,
// the finer billows climb independently through their carrier.
function slice(phase, noise) {
  const field = (p) => texture3D(noise, p.div(side)).r.sub(0.5)
  const p = uv().mul(2).sub(1)
  const a = vec3(p.mul(1.85), phase)
  const roll = field(a)
  const fold = field(a.mul(2.05).add(roll.mul(1.65)))
  const veil = field(a.mul(4.7).add(fold.mul(2.9)))
  const cloud = roll.mul(0.47).add(fold.mul(0.25)).add(veil.mul(0.12))
  const r = dot(p, p)
  const mass = float(0.63).sub(r).add(cloud)
  const alpha = smoothstep(0, 0.62, mass).mul(smoothstep(0.72, 1, r).oneMinus())
  return { alpha, mass, roll, a, field }
}

export function smokeAlpha(phase, noise) {
  return slice(phase, noise).alpha
}

// data = phase, heat, skylight, opacity
export function smokeShader(data, noise, tint = vec3(1)) {
  return Fn(() => {
    const { alpha, mass, roll, a, field } = slice(data.x, noise)
    const rim = field(a.add(vec3(-0.22, 0.34, 0.09))).sub(roll)
    const light = rim.mul(1.7).add(mass.mul(-0.47)).add(0.44).saturate()
    const soot = mix(vec3(0.015, 0.012, 0.013), vec3(0.19, 0.27, 0.42), light.mul(data.z))
    const glow = vec3(1.65, 0.32, 0.033).mul(light.add(0.14)).mul(data.y)
    return vec4(soot.mul(tint).add(glow), alpha.mul(data.w))
  })()
}

// A bounded, upright plume for close shots. The mesh front face gives
// the entry point, so the ray only runs through the actual ellipsoid.
// Scale/position the mesh in world space and keep the camera outside.
export function volumePlume(noise) {
  const phase = uniform(0)
  const heat = uniform(0)
  const opacity = uniform(0)
  const subject = uniform(new T.Vector3())
  const clearance = uniform(0)
  const material = new T.NodeMaterial()
  material.transparent = true
  material.depthWrite = false
  const surface = varying(positionGeometry)
  const taps = 10
  const field = (p) => texture3D(noise, p.div(side)).level(0).r.sub(0.5)
  material.fragmentNode = Fn(() => {
    const eye = modelWorldMatrixInverse.mul(vec4(cameraPosition, 1)).xyz
    const ray = surface.sub(eye).normalize().toVar()
    const step = dot(surface, ray)
      .negate()
      .max(0)
      .mul(2 / taps)
      .toVar()
    const stride = ray.mul(step).toVar()
    const p = surface.add(stride.mul(0.5)).toVar()
    const transmission = float(1).toVar()
    const scattered = vec3(0).toVar()
    Loop(taps, () => {
      // Buoyant gas mushrooms outward. Advect each octave at a different
      // velocity so that the cap curls back into the rising column.
      const height = p.y.mul(0.5).add(0.5)
      const radial = dot(p.xz, p.xz)
      const flow = vec3(phase.mul(-0.41), radial.mul(1.3).sub(phase.mul(2.8)), phase.mul(0.31))
      const q = p.mul(vec3(2.3, 3.2, 2.3)).add(flow)
      const roll = field(q).toVar()
      const curl = field(q.mul(2.54).add(roll.mul(2.3)).add(phase)).toVar()
      const taper = height.mul(1.2).add(0.35).min(1)
      const core = float(1).sub(p.y.mul(p.y)).mul(taper).sub(radial)
      const mass = smoothstep(0.12, 0.85, core.add(roll.mul(1.05)).add(curl.mul(0.63)))
      const edge = smoothstep(0.64, 0.98, dot(p, p)).oneMinus()
      const depth = step.mul(mass).mul(edge).mul(opacity)
      const absorb = depth.negate().exp().oneMinus().toVar()
      // Approximate a short shadow ray towards the skylight. The dense
      // core receives little ambient light, but glows from the source.
      const shadow = field(q.add(vec3(-0.48, 0.66, 0.24))).sub(roll)
      const sky = height.mul(0.66).add(0.27).sub(mass.mul(0.34)).sub(shadow.mul(0.87)).saturate()
      const cold = mix(vec3(0.012, 0.014, 0.02), vec3(0.31, 0.48, 0.73), sky)
      const hot = heat.mul(height.oneMinus()).mul(float(1).sub(radial).max(0)).mul(curl.add(0.86))
      const glow = vec3(3.8, 0.74, 0.09).mul(hot)
      scattered.addAssign(cold.add(glow).mul(absorb).mul(transmission))
      transmission.mulAssign(absorb.oneMinus())
      p.addAssign(stride)
    })
    const alpha = transmission.oneMinus()
    // Preserve the subject through the puff as it crosses the camera ray.
    // Clearance is a world-space radius at the subject's depth.
    const direction = positionWorld.sub(cameraPosition).normalize()
    const toSubject = subject.sub(cameraPosition)
    const offset = toSubject.sub(direction.mul(dot(direction, toSubject).max(0)))
    const visible = smoothstep(clearance, clearance.mul(2).add(0.001), offset.length())
    return vec4(scattered.div(alpha.max(0.0001)), alpha.mul(visible))
  })()
  const mesh = new T.Mesh(new T.SphereGeometry(1, 28, 18), material)
  mesh.visible = false
  return { mesh, phase, heat, opacity, subject, clearance }
}
