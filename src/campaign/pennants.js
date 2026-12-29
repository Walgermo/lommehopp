import * as T from 'three/webgpu'
import { flutter } from '../cloth.js'
import { raceFabric } from '../gpu/race-fabric.js'

// One design, mirrored about the opening. Printed chevrons follow the
// moving fabric and always point toward the scored gap.
export function pennants(scene, pairs, coverage = null) {
  const map = raceFabric((ctx) => {
    ctx.fillStyle = '#e21d20'
    ctx.fillRect(0, 0, 440, 320)
    ctx.lineWidth = 48
    ctx.strokeStyle = '#fff8d8'
    ctx.beginPath()
    ctx.moveTo(302, 55)
    ctx.lineTo(145, 160)
    ctx.lineTo(302, 265)
    ctx.stroke()
  })
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const flags = Array.from({ length: pairs * 2 }, () => {
    const root = new T.Group()
    scene.add(root)
    const wave = flutter(root, 0, 0, 0, 2.15, 1.46, { map, wind: { along: 0, cross: -1 } })
    if (coverage) {
      const cloth = root.children[0].material
      cloth.transparent = true
      cloth.forceSinglePass = true
      cloth.opacityNode = coverage
    }
    return { root, wave }
  })
  let count = 0
  return {
    place(x, y, z, side, time) {
      const { root, wave } = flags[count++]
      root.visible = true
      root.position.set(x, y, z)
      root.scale.x = -side
      if (!reduced.matches) wave(time * 0.41 + z * 0.03)
    },
    finish() {
      for (let i = count; i < flags.length; i++) flags[i].root.visible = false
      count = 0
    },
  }
}
