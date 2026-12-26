import * as T from 'three/webgpu'
import { rng } from '../alpine.js'
import { fans, clapCount, intensity, stands, reactionDelay } from './crowd.js'

import figurines from './figurines.json' with { type: 'json' }

const coats = [0xbc2931, 0x19688a, 0x14335c, 0xee9732, 0x317972, 0xecdbbd, 0x6d4384]
const faces = [0xf6b592, 0xbf7752, 0xe59a76, 0x94553a]
const navy = 0x102343,
  cream = 0xfff5dc
const { sin, cos, min, max } = Math

// Each stand is a single draw call. Keep the figures on the far side
// of the fence, outside the jumper's silhouette and collision strip.
export function spectators(scene, mobile, snowLevel) {
  const random = rng(183)
  const sphere = new T.SphereGeometry(1, mobile ? 5 : 8, mobile ? 4 : 5)
  // Enamelled wooden figures, each on a turned foot.
  const paint = new T.MeshPhongMaterial({ shininess: 62, specular: 0x343434 })
  const part = new T.Object3D()
  const up = new T.Vector3(0, 1, 0)
  const axis = new T.Vector3()
  const pick = (list) => list[Math.floor(random() * list.length)]
  const sections = stands.map((start) => {
    let slots = 0
    const people = fans.map((fan, i) => {
      const model = pick(figurines)
      slots += model.body.length + model.head.length + 7
      const x = -5.08 - random() * 0.38 - (i % 4 === 1 ? 0.78 : 0),
        s = start + fan.offset + random() * 0.14
      return {
        fan,
        s,
        x,
        y: snowLevel(x, s),
        size: (i % 4 === 2 ? 0.72 : 0.91) + random() * 0.16,
        model,
        navy,
        lens: 0x9fcce4,
        coat: pick(coats),
        hat: pick(coats),
        face: pick(faces),
        scarf: random() < 0.5 ? cream : navy,
      }
    })
    const mesh = new T.InstancedMesh(sphere, paint, slots)
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    mesh.castShadow = mesh.receiveShadow = true
    mesh.frustumCulled = false
    scene.add(mesh)

    function pose(s, level, age, impact, crash, init = false) {
      let slot = 0
      for (const person of people) {
        const { fan, s: pos, x, y, size, coat, model } = person
        const count = clapCount(fan, level)
        const elapsed = age - reactionDelay(fan, impact)
        const t = elapsed / fan.period
        const recoil =
          crash && elapsed > 0 && elapsed < 0.6 ? sin((Math.PI * elapsed) / 0.6) ** 2 : 0
        const reach = count ? max(0, min(1, (t + 0.55) * 2, (count - 0.42 - t) * 2)) : 0
        const open = 0.5 - 0.5 * cos(2 * Math.PI * t)
        const lift = 0.48 * recoil + reach * (0.24 + level * 0.065 + 0.051 * (1 - open))
        const bob = -0.12 * recoil + reach * 0.065 * level * open
        const angle = Math.atan((s - pos) * 0.085) * 0.68
        const a = cos(angle),
          b = sin(angle)
        function ball(color, dx, dy, dz, w, h, d, arm = false, roll = 0) {
          part.position.set(
            x + size * (a * dx + b * dz),
            y + size * dy,
            -pos + size * (a * dz - b * dx),
          )
          part.scale.set(w * size, h * size, d * size)
          if (arm) part.quaternion.setFromUnitVectors(up, axis.normalize())
          else part.rotation.set(0, angle, roll)
          part.updateMatrix()
          mesh.setMatrixAt(slot, part.matrix)
          if (init) mesh.setColorAt(slot, new T.Color(color))
          slot++
        }
        ball(0xd2a064, 0, 0.045, 0, 0.35, 0.062, 0.35)
        for (const side of [-1, 1]) ball(navy, 0, 0.36, 0.125 * side, 0.14, 0.47, 0.132)
        // The baked beads use the same instanced sphere as the six moving limb parts.
        for (const [key, u, v, z, w, h, d] of model.body) ball(person[key], u, v + bob, z, w, h, d)
        const nod = 0.12 * reach * (open - 0.5) + 0.32 * recoil
        const c = cos(nod),
          n = sin(nod)
        for (const [key, u, v, z, w, h, d] of model.head)
          ball(
            person[key],
            u * c - (v - 1.4) * n,
            1.4 + (v - 1.4) * c + u * n + bob,
            z,
            w,
            h,
            d,
            false,
            nod,
          )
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
    pose(start, 0, 0, 0, false, true)
    return { start, mesh, pose, atRest: true }
  })
  return (r, age, reduced) => {
    for (const [i, stand] of sections.entries()) {
      const visible = r.s > stand.start - 33 && r.s < stand.start + 63
      stand.mesh.visible = visible
      if (!visible || (reduced && stand.atRest)) continue
      const result = !reduced && r.results.length === i + 1 ? r.results[i] : null
      stand.pose(
        reduced ? stand.start : r.s,
        intensity(result),
        age,
        result ? r.landings[i].s - stand.start : 0,
        result?.crash,
      )
      stand.atRest = reduced
    }
  }
}
