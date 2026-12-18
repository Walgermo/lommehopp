import { NodeMaterial, QuadMesh } from 'three/webgpu'

/**
 * Full-screen pass helper for WebGPURenderer (QuadMesh + NodeMaterial).
 * Prefer fragmentNode for post effects; colorNode works for simple blits.
 *
 * @param {object} options
 * @param {import('three/tsl').Node} [options.fragmentNode]
 * @param {import('three/tsl').Node} [options.colorNode]
 * @param {import('three/tsl').Node} [options.vertexNode] Optional override; QuadMesh supplies a default.
 * @param {boolean} [options.depthTest=false]
 * @param {boolean} [options.depthWrite=false]
 * @param {boolean} [options.transparent=false]
 * @returns {{ material: NodeMaterial, mesh: QuadMesh, render: (renderer) => void, dispose: () => void }}
 */
export function makeShaderQuad({
  fragmentNode = null,
  colorNode = null,
  vertexNode = null,
  depthTest = false,
  depthWrite = false,
  transparent = false,
} = {}) {
  const material = new NodeMaterial()
  // Full-screen / LUT quads are not scene geometry; NodeMaterial defaults fog=true.
  material.fog = false
  material.depthTest = depthTest
  material.depthWrite = depthWrite
  material.transparent = transparent
  if (fragmentNode) material.fragmentNode = fragmentNode
  else if (colorNode) material.colorNode = colorNode
  if (vertexNode) material.vertexNode = vertexNode

  const mesh = new QuadMesh(material)

  return {
    material,
    mesh,
    render(renderer) {
      mesh.render(renderer)
    },
    dispose() {
      material.dispose()
    },
  }
}
