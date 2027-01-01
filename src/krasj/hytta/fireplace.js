import { reliefUV } from '../../gpu/parallax.js'
import { MeshStandardNodeMaterial } from 'three/webgpu'
import { uv, mix, normalMap, positionWorld, smoothstep, texture, vec2, vec3 } from 'three/tsl'
import { calderaMap } from '../../gpu/caldera.js'
import { assets } from '../../core/assets.js'

// Each stone's UV island stays within a single split face in the scan.
// Sample the fine relief again in metres to avoid stretching the grain
// across the deeper hearth slabs and the tall wedges above the fire.
function masonry({ map, normalMap: relief, roughnessMap, userData }) {
  const slate = new MeshStandardNodeMaterial({ map, vertexColors: true, roughnessMap })
  const st = positionWorld.xy.add(positionWorld.z.mul(vec2(0.58, 0.41))).mul(0.56)
  const grain = texture(calderaMap('basalt'), st)
  const coords = userData.relief ? reliefUV(roughnessMap, 0.006, 8) : uv()
  const scan = texture(relief, coords)
  const flecks = grain.rg.sub(0.5).mul(0.43)
  slate.normalNode = normalMap(vec3(scan.rg.add(flecks), scan.b), vec2(0.8))
  // Dust settles in the grain along the inside of the lintel. Leave the
  // exposed lip slightly burnished to catch the shifting grate light.
  const p = positionWorld
  const opening = smoothstep(1.33, 1.89, p.x.abs().add(grain.a.mul(0.19))).oneMinus()
  const soot = opening.mul(smoothstep(1.83, 2.48, p.y)).mul(smoothstep(2.5, 2.95, p.y).oneMinus())
  const lip = smoothstep(-49, -48.38, p.z).mul(smoothstep(0.3, 0.34, p.y).oneMinus())
  slate.colorNode = texture(map, coords).rgb.mul(grain.a.mul(0.93).add(0.535)).mul(soot.mul(-0.59).add(1))
  slate.roughnessNode = mix(texture(roughnessMap, coords).g, grain.b, 0.31)
    .add(soot.mul(0.28))
    .sub(lip.mul(0.19))
    .clamp(0.34, 1)
  return slate
}

// Three baked batches use the cabin's existing surface maps and indirect
// lighting. Keep the animated flame slices and embers in lighting.js.
export async function fireplace() {
  const { scene: hearth } = await assets.model('/hytta/fireplace.glb', { priority: 'high' })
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
