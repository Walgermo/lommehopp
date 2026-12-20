import { MeshStandardNodeMaterial } from 'three/webgpu'
import { materialColor, mix, normalMap, positionWorld, texture, vec2 } from 'three/tsl'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

// Each stone's UV island stays within a single split face in the scan.
// Sample the fine relief again in metres to avoid stretching the grain
// across the deeper hearth slabs and the tall wedges above the fire.
function masonry({ map, normalMap: relief, roughnessMap }) {
  const slate = new MeshStandardNodeMaterial({ map, vertexColors: true, roughnessMap })
  const st = positionWorld.xy.add(positionWorld.z.mul(vec2(0.58, 0.41))).mul(0.56)
  const grain = texture(relief, st)
  slate.normalNode = normalMap(mix(texture(relief).xyz, grain.xyz, 0.5), vec2(0.93))
  slate.colorNode = materialColor.rgb.mul(grain.g.mul(0.84).add(0.64))
  return slate
}

// Three baked batches use the cabin's existing surface maps and indirect
// lighting. Keep the animated flame slices and embers in lighting.js.
export async function fireplace() {
  const { scene: hearth } = await new GLTFLoader().loadAsync('/hytta/fireplace.glb')
  return (scene, stock) => {
    for (const mesh of [...hearth.children]) {
      mesh.material = mesh.name === 'slate' ? masonry(stock.slate) : stock[mesh.name]
      mesh.name = 'Hytta · ' + mesh.name
      mesh.position.z = -50
      mesh.receiveShadow = true
      scene.add(mesh)
    }
  }
}
