import * as T from 'three/webgpu'
import {
  Fn, cameraNear, cameraFar, clamp, dot, float, max, mix, positionView, smoothstep,
  uniform, viewZToPerspectiveDepth, viewZToReversedPerspectiveDepth,
} from 'three/tsl'

// Keep the silhouette in front of flying pieces without a stippled cutout.
// Compress only their depth just behind the moving body and board. The
// depth test then resolves the exact edges of the toy, including the
// upturned tip. The zone hugs the toy: where it is wider, the pushed piece
// sinks behind the snow and leaves a round hole. Illumination, shadows and scoring use original positions.
export function sightline(scale = 1) {
  const headRadius = 0.34 * scale
  const rimScale = 1.25
  const margin = 0.55 * scale
  const head = uniform(new T.Vector3())
  const boots = uniform(new T.Vector3())
  const tip = uniform(new T.Vector3())
  const tail = uniform(new T.Vector3())
  const inverse = new T.Quaternion()
  const depth = positionView.z.negate()
  const ray = positionView.xy.div(max(depth, 0.01))

  function clearance(a, b, from, to) {
    const axis = b.xy.sub(a.xy)
    const offset = ray.sub(a.xy)
    const t = clamp(dot(offset, axis).div(max(dot(axis, axis), 0.00001)), 0, 1)
    const distance = mix(a.z, b.z, t)
    const delta = offset.sub(axis.mul(t)).mul(distance)
    const radius = mix(float(from), float(to), t)
    const rim = radius.mul(rimScale)
    const zone = smoothstep(radius.mul(radius), rim.mul(rim), dot(delta, delta)).oneMinus()
    return max(0, distance.add(margin).sub(depth)).mul(zone)
  }
  const depthNode = Fn((_, builder) => {
    const push = max(clearance(boots, head, 0.19 * scale, headRadius), clearance(tail, tip, 0.15 * scale, 0.17 * scale))
    const project = builder.renderer.reversedDepthBuffer
      ? viewZToReversedPerspectiveDepth : viewZToPerspectiveDepth
    // Keep some depth separation between overlapping pieces. In Hytta,
    // 4% of a wide shot would exceed the entire miniature clearance.
    return project(depth.add(push.mul(1 - 0.04 * scale)).negate(), cameraNear, cameraFar)
  })()

  function project(point, local, pivot, camera) {
    point.copy(local).multiplyScalar(scale).applyQuaternion(pivot.quaternion).add(pivot.position)
      .sub(camera.position).applyQuaternion(inverse)
    const z = Math.max(0.01, -point.z)
    point.set(point.x / z, point.y / z, z)
  }
  // Bound both projected capsules in view space. Outside these planes
  // clearance() is zero, so opaque props can use hardware depth testing.
  const view = new T.Matrix4()
  const centre = new T.Vector3()
  let far = Infinity, left = -Infinity, right = Infinity, bottom = -Infinity, top = Infinity
  function intersects(sphere) {
    centre.copy(sphere.center).applyMatrix4(view)
    const z = -centre.z
    const r = sphere.radius + 0.001
    if (z - r > far) return false
    const near = Math.max(0.01, z - r)
    const end = Math.max(0.01, z + r)
    return (
      centre.x + r >= left * (left < 0 ? end : near) &&
      centre.x - r <= right * (right > 0 ? end : near) &&
      centre.y + r >= bottom * (bottom < 0 ? end : near) &&
      centre.y - r <= top * (top > 0 ? end : near)
    )
  }
  return {
    depthNode,
    intersects,
    update(camera, pivot, helmet, binding, contacts) {
      inverse.copy(camera.quaternion).invert()
      project(head.value, helmet, pivot, camera)
      project(boots.value, binding, pivot, camera)
      project(tip.value, contacts[0], pivot, camera)
      project(tail.value, contacts[1], pivot, camera)
      view.copy(camera.matrixWorldInverse)
      const a = head.value, b = boots.value, c = tip.value, d = tail.value
      far = Math.max(a.z, b.z, c.z, d.z) + margin
      const pad = (rimScale * headRadius) / Math.min(a.z, b.z, c.z, d.z)
      left = Math.min(a.x, b.x, c.x, d.x) - pad
      right = Math.max(a.x, b.x, c.x, d.x) + pad
      bottom = Math.min(a.y, b.y, c.y, d.y) - pad
      top = Math.max(a.y, b.y, c.y, d.y) + pad
    },
  }
}
