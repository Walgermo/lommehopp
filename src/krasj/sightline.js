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
    const rim = radius.mul(1.25)
    const zone = smoothstep(radius.mul(radius), rim.mul(rim), dot(delta, delta)).oneMinus()
    return max(0, distance.add(0.55 * scale).sub(depth)).mul(zone)
  }
  const depthNode = Fn((_, builder) => {
    const push = max(clearance(boots, head, 0.19 * scale, 0.34 * scale), clearance(tail, tip, 0.15 * scale, 0.17 * scale))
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
  return {
    depthNode,
    update(camera, pivot, helmet, binding, contacts) {
      inverse.copy(camera.quaternion).invert()
      project(head.value, helmet, pivot, camera)
      project(boots.value, binding, pivot, camera)
      project(tip.value, contacts[0], pivot, camera)
      project(tail.value, contacts[1], pivot, camera)
    },
  }
}
