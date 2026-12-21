import * as T from 'three/webgpu'
import { abs, cameraPosition, dot, normalWorld, positionWorld, smoothstep, uv } from 'three/tsl'
import { valueNoise } from '../../gpu/noise.js'
import { OBJECTS, SILL, LINTEL } from './layout.js'
import { HZ } from './physics.js'
import { facesEntry } from './exterior.js'
import { OWN_FOCUS, transparentFocus } from '../../gpu/transparent-focus.js'

// Three bays. The centre pair has been opened by different amounts.
// The side lights stay latched unless hit by the skier.
export function casements({ scene, camera, reduced, silhouette }) {
  const { sin, cos, exp } = Math
  const { smoothstep: ease } = T.MathUtils
  const height = LINTEL - SILL
  const center = (LINTEL + SILL) / 2
  const row = height / 3
  const oak = new T.MeshStandardNodeMaterial({ roughness: 0.43 })
  oak.depthNode = silhouette.depthNode
  const glass = new T.MeshStandardNodeMaterial({
    color: 0xabcce0,
    roughness: 0.16,
    metalness: 0.25,
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    forceSinglePass: true,
  })
  // The panes take their own distance for the focus, weighted by opacity.
  transparentFocus(glass, OWN_FOCUS)
  const ray = cameraPosition.sub(positionWorld).normalize()
  const bevel = uv().sub(0.5).abs()
  const mist = smoothstep(0.408, 0.504, bevel.x.max(bevel.y).add(valueNoise(uv().mul(37)).mul(0.026)))
  glass.opacityNode = abs(dot(normalWorld, ray)).oneMinus().pow(3).mul(0.44).add(mist.mul(0.46)).add(0.28)
  const wood = new T.InstancedMesh(new T.BoxGeometry(), oak, 128)
  const panes = new T.InstancedMesh(new T.PlaneGeometry(), glass, 8)
  for (const m of [wood, panes]) {
    m.frustumCulled = false
    m.instanceMatrix.setUsage(T.DynamicDrawUsage)
    scene.add(m)
  }
  const frame = new T.Object3D()
  const parts = []
  const leaves = []
  for (const o of OBJECTS.filter((o) => o.kind === 'window')) {
    const side = Math.sign(o.x)
    for (const fixed of [true, false]) {
      const w = fixed ? 3.2 : 1.6
      const dir = fixed ? side : -side
      const leaf = { o, dir, side, fixed, w, hinge: side * 1.6 }
      leaves.push(leaf)
      function bar(u, y, z, width, height, depth, color) {
        wood.setColorAt(parts.length, new T.Color(color))
        parts.push({ leaf, u, y, z, width, height, depth, seed: parts.length * 4.275 })
      }
      for (const u of [0.055, w - 0.055]) {
        for (let j = 0; j < 3; j++) bar(u, SILL + (j + 0.5) * row, 0, 0.11, row, 0.15, 0x194d41)
        bar(u, center, 0.079, 0.053, height - 0.01, 0.012, 0x487763)
        bar(u + (u < w / 2 ? 0.066 : -0.066), center, 0.02, 0.022, height - 0.03, 0.042, 0xd8b381)
      }
      for (const y of [SILL + 0.08, LINTEL - 0.08]) {
        bar(w / 2, y, 0, w - 0.22, 0.16, 0.15, 0x194d41)
        bar(w / 2, y + 0.05, 0.078, w - 0.22, 0.025, 0.022, 0x487763)
      }
      for (const y of [SILL + row, LINTEL - row]) bar(w / 2, y, 0, w - 0.2, 0.058, 0.082, 0x98754d)
      if (fixed) bar(w / 2, center, 0, 0.062, height - 0.28, 0.082, 0x98754d)
      else {
        bar(w - 0.06, center - 0.44, 0.096, 0.074, 0.21, 0.065, 0xad773f)
        bar(w - 0.14, center - 0.42, 0.158, 0.24, 0.061, 0.062, 0xd9a25a)
      }
    }
  }
  return (r, time) => {
    wood.visible = panes.visible = camera.position.z > -23 || facesEntry(camera)
    if (!wood.visible) return
    panes.count = 0
    for (const leaf of leaves) {
      const { side, dir, hinge, fixed, w, o } = leaf
      const hit = r.broken[o.id] && r.events.find((e) => e.id === o.id)
      const age = hit ? (r.tick - hit.tick) / HZ : -1
      const open = side < 0 ? 0.24 : 0.68
      const push = ease(r.s, 16.14, 17.68)
      // A slight draught first, then the ski pushes the inner leaves
      // back against their stops. Settling is tied to the replay clock.
      const drift = reduced ? 0 : 0.032 * sin(time * 2.7 + side)
      const angle = fixed ? 0 : dir * (open + drift + (Math.PI / 2 - open - drift) * push)
      leaf.angle = angle
      leaf.age = age
      if (hit || (!fixed && r.s > 20 && Math.abs(camera.position.x - hinge) < 0.62)) continue
      frame.position.set(hinge + dir * w * 0.5 * cos(angle), center, -17.78 - dir * w * 0.5 * sin(angle))
      frame.rotation.set(0, angle, 0)
      frame.scale.set(w - 0.22, height - 0.31, 1)
      frame.updateMatrix()
      panes.setMatrixAt(panes.count++, frame.matrix)
    }
    for (let i = 0; i < parts.length; i++) {
      const { leaf, u, y, z, width, height, depth, seed } = parts[i]
      const { hinge, side, dir, angle, age, fixed } = leaf
      const ageS = Math.max(0, age)
      const loose = age >= 0
      const speed = reduced ? 0 : 1
      const turn = speed * ageS * sin(seed)
      const kick = speed * (1 - exp(-ageS * 2.5))
      const shrink = 1 - ease(ageS, 0.51, 1)
      frame.position.set(
        hinge + dir * u * cos(angle) + sin(angle) * z + kick * (side * 1.65 + 2.2 * sin(seed)),
        Math.max(0.12, y + ageS * (1 + cos(seed) * 3 - 8 * ageS)),
        -17.78 - dir * u * sin(angle) + cos(angle) * z - kick * (3.2 + 2.5 * cos(seed)),
      )
      frame.rotation.set(turn * 4, angle + turn * 3, turn * 5)
      const fade = !fixed && !loose && r.s > 20 ? ease(Math.abs(camera.position.x - hinge), 0.16, 0.62) : 1
      frame.scale.set(width, height, depth).multiplyScalar(shrink * fade)
      frame.updateMatrix()
      wood.setMatrixAt(i, frame.matrix)
    }
    wood.count = parts.length
    wood.instanceMatrix.needsUpdate = panes.instanceMatrix.needsUpdate = true
  }
}
