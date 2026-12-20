import { DynamicDrawUsage, InstancedBufferAttribute, Mesh } from 'three/webgpu'

// Dynamic instance streams share a reset/flush cycle so a replay can seek
// directly to a frame. Empty batches stay out of the render queue.
export function buffer(n, size = 4) {
  return new InstancedBufferAttribute(new Float32Array(n * size), size).setUsage(DynamicDrawUsage)
}

export function batch(scene, name, geometry, material, attributes) {
  geometry.instanceCount = 0
  const mesh = new Mesh(geometry, material)
  mesh.name = name
  mesh.frustumCulled = mesh.visible = false
  scene.add(mesh)
  return {
    material,
    reset() {
      geometry.instanceCount = 0
    },
    flush() {
      mesh.visible = geometry.instanceCount > 0
      if (mesh.visible) for (const attr of attributes) attr.needsUpdate = true
    },
  }
}
