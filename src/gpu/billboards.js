import { InstancedBufferGeometry, PlaneGeometry } from 'three/webgpu'
import {
  attribute,
  cameraProjectionMatrix,
  dot,
  float,
  max,
  modelViewMatrix,
  positionGeometry,
  uv,
  vec2,
  vec4,
  viewportSize,
} from 'three/tsl'

// Points primitives only cover a single pixel in r187. Use one shared quad
// per batch and advance the simulation attributes once per instance.
export function billboardGeometry(attributes) {
  const geometry = new InstancedBufferGeometry().copy(new PlaneGeometry(1, 1))
  for (const [name, data] of Object.entries(attributes)) geometry.setAttribute(name, data)
  geometry.instanceCount = attributes.particleCenter.count
  return geometry
}

export const particleCenter = attribute('particleCenter', 'vec3')

// Expand only in clip XY so the centre depth is unchanged. pixelSize is
// already projected by the caller, in physical pixels of the active viewport.
export function billboardVertex(center, pixelSize) {
  const clip = cameraProjectionMatrix.mul(modelViewMatrix.mul(vec4(center, 1)))
  const offset = positionGeometry.xy.mul(pixelSize).mul(2).div(viewportSize)
  return vec4(clip.xy.add(offset.mul(clip.w)), clip.zw)
}

// Match gl_PointCoord, which has its origin at the upper left.
export function particleUV() {
  return vec2(uv().x, float(1).sub(uv().y))
}

export function softDisc() {
  const q = uv().mul(2).sub(1)
  const a = max(0, float(1).sub(dot(q, q)))
  return a.mul(a)
}
