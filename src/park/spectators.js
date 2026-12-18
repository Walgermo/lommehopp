import * as T from 'three/webgpu'
import { rng } from '../alpine.js'
import { fans, clapCount, intensity, stands } from './crowd.js'

const coats = [0xbc2931, 0x19688a, 0x14335c, 0xee9732, 0x317972, 0xecdbbd, 0x6d4384]
const faces = [0xf6b592, 0xbf7752, 0xe59a76, 0x94553a]
const navy = 0x102343,
  cream = 0xfff5dc
const { sin, cos, min, max } = Math

// Each stand is a single draw call. Keep the figures on the far side
// of the fence, outside the jumper's silhouette and collision strip.
export function spectators(scene, mobile, snowLevel) {
  const random = rng(183)
  const sphere = new T.SphereGeometry(1, mobile ? 6 : 8, mobile ? 4 : 6)
  const paint = new T.MeshLambertMaterial()
  const part = new T.Object3D()
  const up = new T.Vector3(0, 1, 0)
  const axis = new T.Vector3()
  const pick = (list) => list[Math.floor(random() * list.length)]
  const sections = stands.map((start) => {
    const people = fans.map((fan) => {
      const x = -5.1 - random() * 0.52,
        s = start + fan.offset + random() * 0.14
      return {
        fan,
        s,
        x,
        y: snowLevel(x, s),
        size: 0.89 + random() * 0.21,
        coat: pick(coats),
        hat: pick(coats),
        face: pick(faces),
        scarf: random() < 0.5 ? cream : navy,
      }
    })
    const mesh = new T.InstancedMesh(sphere, paint, people.length * 14)
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    mesh.receiveShadow = true
    mesh.frustumCulled = false
    scene.add(mesh)

    function pose(s, level, age, init = false) {
      let slot = 0
      for (const { fan, s: pos, x, y, size, coat, hat, face, scarf } of people) {
        const count = clapCount(fan, level)
        const t = (age - fan.delay) / fan.period
        const reach = count ? max(0, min(1, (t + 0.55) * 2, (count - 0.42 - t) * 2)) : 0
        const open = 0.5 - 0.5 * cos(2 * Math.PI * t)
        const lift = reach * (0.24 + level * 0.065 + 0.051 * (1 - open))
        const bob = reach * 0.065 * level * open
        const angle = Math.atan((s - pos) * 0.085) * 0.68
        const a = cos(angle),
          b = sin(angle)
        function ball(color, dx, dy, dz, w, h, d, arm = false) {
          part.position.set(x + size * (a * dx + b * dz), y + size * dy, -pos + size * (a * dz - b * dx))
          part.scale.set(w * size, h * size, d * size)
          if (arm) part.quaternion.setFromUnitVectors(up, axis.normalize())
          else part.rotation.set(0, angle, 0)
          part.updateMatrix()
          mesh.setMatrixAt(slot, part.matrix)
          if (init) mesh.setColorAt(slot, new T.Color(color))
          slot++
        }
        for (const side of [-1, 1]) ball(navy, 0, 0.36, 0.125 * side, 0.14, 0.47, 0.132)
        ball(coat, 0, 1 + bob, 0, 0.26, 0.47, 0.31)
        ball(face, 0, 1.57 + bob, 0, 0.227, 0.248, 0.231)
        ball(scarf, 0, 1.39 + bob, 0, 0.266, 0.107, 0.275)
        ball(navy, 0.173, 1.59 + bob, 0, 0.093, 0.082, 0.215)
        ball(0x9fcce4, 0.258, 1.62 + bob, 0.04, 0.015, 0.016, 0.067)
        ball(hat, 0, 1.76 + bob, 0, 0.251, 0.189, 0.256)
        ball(scarf, 0, 1.69 + bob, 0, 0.26, 0.066, 0.265)
        ball(hat, 0, 1.965 + bob, 0, 0.081, 0.081, 0.081)
        for (const side of [-1, 1]) {
          const dx = 0.31 + 0.11 * reach,
            dy = lift - 0.19,
            dz = side * (0.07 + reach * (0.22 * open - 0.25))
          axis.set(a * dx + b * dz, dy, a * dz - b * dx)
          ball(
            coat,
            dx * 0.5,
            1.22 + bob + dy * 0.5,
            0.265 * side + dz * 0.5,
            0.113,
            axis.length() * 0.5 + 0.09,
            0.113,
            true,
          )
          ball(navy, dx, 1.22 + bob + dy, 0.265 * side + dz, 0.124, 0.135, 0.112)
        }
      }
      mesh.instanceMatrix.needsUpdate = true
    }
    pose(start, 0, 0, true)
    return { start, mesh, pose }
  })
  return (r, age, reduced) => {
    for (const [i, stand] of sections.entries()) {
      const visible = r.s > stand.start - 33 && r.s < stand.start + 63
      stand.mesh.visible = visible
      if (visible)
        stand.pose(
          reduced ? stand.start : r.s,
          reduced || r.results.length !== i + 1 ? 0 : intensity(r.results[i]),
          age,
        )
    }
  }
}
