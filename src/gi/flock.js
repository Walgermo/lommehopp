import * as T from 'three/webgpu'

const { sin, cos, max, atan2, abs } = Math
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

export function flockRig(scene, count, evening, name) {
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
  flock.name = name
  flock.frustumCulled = false
  scene.add(flock)
  const lift = new Float32Array(5)
  function pose(i, x, y, s, heading, roll, open, phase, strength, scale = 1) {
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
      position.setXYZ(
        n++,
        x + scale * (c * across - d * z),
        y + scale * (a * h + b * u),
        -s + scale * (d * across + c * z),
      )
    }
  }
  function dispose() {
    scene.remove(flock)
    geometry.dispose()
    material.dispose()
  }
  return { flock, pose, position, dispose }
}

// A course anchor is in metres, with +s travelling down the course (-Z).
// The flight phase is a pure function of the course and replay clock. Give
// the flock a shallow oval patrol, then bank away as the skier approaches.
export function courseFlock(root, { x, s, y, spread = 16, count = 5 }, reduced, evening) {
  const { flock, pose, position, dispose } = flockRig(root, count, evening, 'Coastal flock')
  const radius = max(3, spread)
  const seed = s * 0.19 + x * 0.63
  const side = x < 0 ? -1 : 1
  const speed = 7.8 / radius
  const depth = radius * 0.45
  const far = 110 + radius
  let lastTime,
    lastSize,
    lastApproach,
    lastDusk = evening
  flock.visible = false

  function update(time, skierS, dusk = evening) {
    const distance = skierS - s
    // Ease the last few pixels away in the far haze without introducing
    // another transparent draw or changing the depth of nearby birds.
    const size = 1 - smoothstep(abs(distance), far - 35, far)
    flock.visible = size > 0
    if (!flock.visible) return
    if (lastDusk !== dusk) {
      flock.material.color.setHex(dusk ? 0x9aaaca : 0xffffff)
      lastDusk = dusk
    }
    const still = reduced.matches
    const t = still ? 0 : time
    const approach = still ? 0 : smoothstep(distance, -42, 8)
    if (lastTime === t && lastSize === size && lastApproach === approach) return
    lastTime = t
    lastSize = size
    lastApproach = approach

    for (let i = 0; i < count; i++) {
      const offset = i - (count - 1) * 0.5
      const phase = t * speed + seed - (offset * 3.15) / radius
      const wind = t * 0.91 - i * 1.67
      const arc = radius + 1.7 * sin(i * 2.17)
      const pulse = smoothstep(sin(wind * 1.73 + seed), -0.18, 0.64)
      const bank = 0.33 * cos(phase) + 0.07 * sin(wind)
      pose(
        i,
        x + arc * sin(phase) + side * approach * radius * 0.24,
        y + sin(wind) * 0.53 + 0.52 * cos(phase * 2) + 0.35 * offset + approach * 2.7,
        s + depth * cos(phase) + 1.38 * cos(i * 2.51) + approach * depth,
        atan2(arc * cos(phase), -depth * sin(phase)),
        bank,
        1,
        t * (14 + 0.7 * sin(i)) + i * 2.29,
        0.12 + pulse * 0.63,
        size * (0.83 + 0.08 * sin(i * 9.18)),
      )
    }
    position.needsUpdate = true
  }
  return { update, dispose }
}
