import { MeshBasicMaterial, MeshStandardNodeMaterial } from 'three/webgpu'
import { positionWorld, vec3 } from 'three/tsl'
import { calderaFinish } from '../../gpu/caldera.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

// Fixed wall fittings only. The stove, sink, worktop and cabinet remain
// physical targets and can all come away from the tiled splashback.
export async function kitchenWall() {
  const { scene: wall } = await new GLTFLoader().loadAsync('/hytta/kitchenwall.glb')
  return (scene, stock) => {
    const finishes = {
      ceramics: new MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.29 }),
      bulbs: new MeshBasicMaterial({ color: 0xffd098, vertexColors: true }),
    }
    // The imported splashback unwrap is in three-metre sheets. Resolve
    // several cells of crazing per tile, without painting in the lamp light.
    calderaFinish(finishes.ceramics, 'celadon', {
      repeat: [8, 8],
      strength: 1.55,
      contrast: 0.5,
      roughness: 0.36,
    })
    finishes.bulbs.color.multiplyScalar(3.4)
    // Keep the warm spill on the glazed backsplash. All three practical
    // lights share one draw and need no extra shadow or light passes.
    const { y, z } = positionWorld
    const falloff = (center, width, height) =>
      z.add(center).div(width).abs().pow(2).add(y.sub(height).mul(2.46).abs().pow(2)).negate().exp()
    const glow = falloff(25.48, 0.58, 1.91)
      .add(falloff(26.42, 0.32, 1.76))
      .add(falloff(27.3, 0.32, 1.76))
    finishes.ceramics.emissiveNode = vec3(0.13, 0.079, 0.024).mul(glow)
    for (const mesh of [...wall.children]) {
      mesh.material = finishes[mesh.name] || stock[mesh.name]
      mesh.receiveShadow = mesh.name !== 'bulbs'
      mesh.name = 'Hytta · ' + mesh.name
      scene.add(mesh)
    }
  }
}
