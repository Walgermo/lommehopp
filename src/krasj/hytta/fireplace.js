import { MeshStandardNodeMaterial } from 'three/webgpu'
import { materialColor, mix, normalMap, positionWorld, smoothstep, texture, vec2 } from 'three/tsl'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

// Each stone's UV island stays within a single split face in the scan.
// Sample the fine relief again in metres to avoid stretching the grain
// across the deeper hearth slabs and the tall wedges above the fire.
function masonry({ map, normalMap: relief, roughnessMap }) {
  const slate = new MeshStandardNodeMaterial({ map, vertexColors: true, roughnessMap })
  const st = positionWorld.xy.add(positionWorld.z.mul(vec2(0.58, 0.41))).mul(0.56)
  const grain = texture(relief, st)
  slate.normalNode = normalMap(mix(texture(relief).xyz, grain.xyz, 0.5), vec2(0.93))
  // Dust settles in the grain along the inside of the lintel. Leave the
  // exposed lip slightly burnished to catch the shifting grate light.
  const p = positionWorld
  const opening = smoothstep(1.33, 1.89, p.x.abs().add(grain.r.mul(0.19))).oneMinus()
  const soot = opening.mul(smoothstep(1.83, 2.48, p.y)).mul(smoothstep(2.5, 2.95, p.y).oneMinus())
  const lip = smoothstep(-49, -48.38, p.z).mul(smoothstep(0.3, 0.34, p.y).oneMinus())
  slate.colorNode = materialColor.rgb.mul(grain.g.mul(0.84).add(0.64)).mul(soot.mul(-0.59).add(1))
  slate.roughnessNode = texture(roughnessMap).g.add(soot.mul(0.28)).sub(lip.mul(0.19)).clamp(0.34, 1)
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
