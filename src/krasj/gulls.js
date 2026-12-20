import * as T from 'three/webgpu'
import { height, SEA_LEVEL } from './layout.js'
import { HZ } from './physics.js'

const { sin, cos, exp, max, atan2 } = Math
const { smoothstep } = T.MathUtils

// One indexed flock. Only the positions change. Local forward is -Z.
// The two joints of each wing have independent phases and the black
// primaries trail the wrist. At rest the tips fold back along the tail.
function plumage() {
  const points = [],
    faces = [],
    colors = []
  const tint = new T.Color()
  function point(x, y, z, color, joint = 0) {
    tint.setHex(color)
    colors.push(tint.r, tint.g, tint.b)
    return points.push({ x, y, z, joint }) - 1
  }
  const white = 0xfffbed,
    shade = 0x8fa7c5,
    black = 0x15253a,
    gold = 0xffa321
  // Vary body section and colour from the bill down to the tail fan.
  let previous
  for (const [z, y, w, h, top] of [
    [-0.46, 0.09, 0.005, 0.01, gold],
    [-0.335, 0.11, 0.029, 0.026, gold],
    [-0.32, 0.11, 0.078, 0.075, white],
    [-0.225, 0.12, 0.1, 0.105, white],
    [-0.15, 0.045, 0.124, 0.135, white],
    [0.01, 0, 0.15, 0.135, shade],
    [0.205, 0.016, 0.11, 0.078, shade],
    [0.39, 0.055, 0.145, 0.016, white],
  ]) {
    const start = points.length
    for (let j = 0; j < 8; j++) {
      const a = (j * Math.PI) / 4
      point(w * sin(a), y + h * cos(a), z, j === 4 && top !== gold ? shade : j < 2 || j > 6 ? top : white)
      if (previous !== undefined) {
        const k = (j + 1) % 8
        faces.push(previous + j, start + j, start + k, start + k, previous + k, previous + j)
      }
    }
    previous = start
  }
  for (const side of [-1, 1]) {
    const eye = point(side * 0.101, 0.149, -0.264, black)
    point(side * 0.101, 0.118, -0.267, black)
    point(side * 0.101, 0.134, -0.226, black)
    faces.push(eye, eye + 1, eye + 2)
    const leg = point(side * 0.06, -0.07, 0.02, gold)
    point(side * 0.08, -0.07, 0.02, gold)
    point(side * 0.07, -0.255, 0, gold, -1)
    point(side * 0.105, -0.255, -0.08, gold, -1)
    faces.push(leg, leg + 1, leg + 2, leg, leg + 2, leg + 3)
    const root = points.length
    for (const [x, front, back, color, joint] of [
      [0.08, -0.112, 0.2, shade, 0],
      [0.36, -0.087, 0.215, 0x7e98b4, 1],
      [0.58, -0.17, 0.089, shade, 2],
      [0.78, -0.081, 0.09, black, 3],
      [1.01, 0.118, 0.146, black, 4],
    ]) {
      const n = point(side * x, 0.062, front, color, joint)
      point(side * x, 0.042, back, joint === 3 ? black : white, joint)
      if (n > root) faces.push(n - 2, n, n + 1, n + 1, n - 1, n - 2)
    }
    for (let j = 0; j < 3; j++) {
      const n = point(side * (0.975 - j * 0.049), 0.045, 0.2 + j * 0.028, black, 4)
      faces.push(root + 6, n, root + 7)
    }
  }
  return { points, faces, colors }
}

export function gulls(scene, { evening, reduced, mobile, tier }) {
  const compact = mobile || tier === 0
  const deck = height(344, -10)
  // Post tops, timber edge and snow beyond the bell. Leave the playing
  // surface before the skier arrives, even if the first target is missed.
  const roost = [
    [16.4, 348, deck + 1.09, 0.3],
    [7.45, 342, height(342, 11) + 0.03, -0.73],
    [-14, 356, height(356, -14), -0.69],
    [-5.2, 359, height(359, -5.2), 0.52],
    [16.4, 357.5, deck + 1.09, 0.81],
    [15.3, 354, height(354, 11) + 0.03, -0.32],
  ]
  const count = roost.length + (compact ? 3 : 6)
  const { points, faces, colors } = plumage()
  const position = new T.BufferAttribute(new Float32Array(count * points.length * 3), 3).setUsage(
    T.DynamicDrawUsage,
  )
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', position)
  geometry.setAttribute('color', new T.Float32BufferAttribute(Array(count).fill(colors).flat(), 3))
  geometry.setIndex(Array.from({ length: count }, (_, i) => faces.map((n) => n + i * points.length)).flat())
  const material = new T.MeshBasicNodeMaterial({
    side: T.DoubleSide,
    vertexColors: true,
    color: evening ? 0x9aaaca : 0xffffff,
  })
  const flock = new T.Mesh(geometry, material)
  flock.name = 'Brygga • gulls'
  flock.frustumCulled = false
  scene.add(flock)
  const lift = new Float32Array(5)
  function pose(i, x, y, s, heading, roll, open, phase, strength) {
    const flap = sin(phase) * strength
    lift[1] = 0.09 + flap * 0.21
    lift[2] = lift[1] + sin(phase - 0.55) * 0.17 * strength
    lift[3] = lift[2] + sin(phase - 0.98) * 0.14 * strength - 0.04
    lift[4] = lift[3] + sin(phase - 1.3) * 0.145 * strength - 0.07
    const c = cos(heading),
      d = sin(heading),
      a = cos(roll),
      b = sin(roll)
    let n = points.length * i
    for (const v of points) {
      let { x: u, y: h, z, joint } = v
      if (joint > 0) {
        const span = Math.abs(u)
        const fold = 1 - open
        z += fold * (span * 0.42 - z * 0.55)
        u += (Math.sign(u) * (0.154 - 0.025 * span) - u) * fold
        h += lift[joint] * open - 0.065 * fold
        u *= 1 - open * lift[joint] ** 2 * 0.72
      } else if (joint < 0) {
        h += 0.18 * open
        z += 0.17 * open
      }
      const across = a * u - b * h
      position.setXYZ(n++, x + c * across - d * z, y + a * h + b * u, -s + d * across + c * z)
    }
  }
  const alarm = (e) => e.kind === 'bell' || (e.zone === 'pier' && (e.kind === 'fish' || e.kind === 'sled'))
  return (r, time) => {
    flock.visible = r.s >= 226
    if (!flock.visible) return
    const hit = r.events.find(alarm)
    const age = hit ? time - hit.tick / HZ : 0
    const extra = r.done ? max(0, time - r.tick / HZ) : 0
    const still = reduced.matches
    const t = still ? 0 : time
    for (let i = 0; i < count; i++) {
      if (i < roost.length) {
        const [x, s, base, bearing] = roost[i]
        // Distance drives the flush on a clean pass. Noise from the first
        // crash startles even the birds on the opposite side of the bay.
        // Derive both from the replay frame so a backwards seek restores
        // the perches without retaining any render-time state.
        const proximity = (r.s - s + 9) / 26 + extra
        const noise = still ? 0 : max(0, age - 0.035 * i)
        const dt = still ? 0 : max(0, proximity, noise)
        const burst = smoothstep(noise, 0, 0.22)
        const open = smoothstep(dt, 0, 0.135)
        const distance = dt * (8 + i * 0.53) * smoothstep(dt, 0, 0.28)
        const rise = (3.8 + i * 0.35) * (1 - exp(-1.44 * dt)) + 0.66 * burst
        const phase = 17 * dt + 0.9 * i + burst * 1.2
        pose(
          i,
          x + distance * sin(bearing),
          base + 0.255 + rise - open * 0.085 * cos(phase),
          s + distance * cos(bearing),
          bearing + (1 - open) * (i % 2 ? 1.16 : -1.35),
          0.21 * open * sin(dt * 2 + i),
          open,
          phase,
          1,
        )
      } else {
        const j = i - roost.length
        const a = t * 0.39 - j * 0.19 + 1.42
        const x = 24 * sin(a) + sin(j * 3.3) * 3.7
        const s = 379 + 10 * cos(a) + (j % 2) * 5
        pose(
          i,
          x,
          SEA_LEVEL + 3.7 + j * 0.47 + 1.55 * sin(a * 2 - j),
          s,
          atan2(24 * cos(a), -10 * sin(a)),
          0.32 * cos(a),
          1,
          t * 14 + j * 1.9,
          0.1 + 0.67 * smoothstep(sin(t * 2.1 + i), -0.3, 0.5),
        )
      }
    }
    position.needsUpdate = true
  }
}
